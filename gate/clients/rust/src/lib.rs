use std::future::Future;
use std::net::IpAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use bytes::Bytes;
use http::{header, HeaderMap, HeaderName, HeaderValue, Method, Request, Response, StatusCode};
use http_body::Body;
use http_body_util::{combinators::UnsyncBoxBody, BodyExt, Full, LengthLimitError, Limited};
use tower_layer::Layer;
use tower_service::Service;

const MAX_BODY: usize = 65_536;

pub type BoxError = Box<dyn std::error::Error + Send + Sync>;
pub type GateBody = UnsyncBoxBody<Bytes, BoxError>;

#[derive(Clone, Debug)]
pub struct Options {
    pub gate_url: String,
    pub prefix: String,
    pub timeout: Duration,
    pub fail_open: bool,
    pub skip: Vec<String>,
    pub trusted_proxies: Vec<String>,
}

impl Default for Options {
    fn default() -> Self {
        let gate_url = std::env::var("CAP_GATE_URL")
            .ok()
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "http://127.0.0.1:8923".into());
        let prefix = std::env::var("CAP_GATE_PREFIX")
            .ok()
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "/.cap/".into());
        Self {
            gate_url,
            prefix,
            timeout: Duration::from_secs(3),
            fail_open: true,
            skip: Vec::new(),
            trusted_proxies: Vec::new(),
        }
    }
}

struct Inner {
    gate_url: String,
    prefix: String,
    timeout: Duration,
    fail_open: bool,
    skip: Vec<String>,
    trusted_proxies: Vec<(IpAddr, u8)>,
    http: reqwest::Client,
}

fn unmap(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(ip, IpAddr::V4),
        v4 => v4,
    }
}

fn parse_cidr(s: &str) -> Option<(IpAddr, u8)> {
    let (addr, bits) = match s.trim().split_once('/') {
        Some((a, b)) => (a.parse::<IpAddr>().ok()?, Some(b.parse::<u8>().ok()?)),
        None => (s.trim().parse::<IpAddr>().ok()?, None),
    };
    let addr = unmap(addr);
    let max = if addr.is_ipv4() { 32 } else { 128 };
    let bits = bits.unwrap_or(max);
    (bits <= max).then_some((addr, bits))
}

fn in_cidr(ip: IpAddr, (net, bits): (IpAddr, u8)) -> bool {
    match (unmap(ip), net) {
        (IpAddr::V4(a), IpAddr::V4(n)) => {
            bits == 0 || (u32::from(a) ^ u32::from(n)) >> (32 - u32::from(bits)) == 0
        }
        (IpAddr::V6(a), IpAddr::V6(n)) => {
            bits == 0 || (u128::from(a) ^ u128::from(n)) >> (128 - u32::from(bits)) == 0
        }
        _ => false,
    }
}

impl Inner {
    fn trusted(&self, ip: IpAddr) -> bool {
        self.trusted_proxies.iter().any(|&c| in_cidr(ip, c))
    }

    fn client_ip<B>(&self, req: &Request<B>) -> Option<String> {
        let peer = unmap(peer_ip(req)?);
        if !self.trusted(peer) {
            return Some(peer.to_string());
        }
        let mut ip = peer;
        let hops: Vec<&str> = req
            .headers()
            .get_all("x-forwarded-for")
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(','))
            .collect();
        for hop in hops.iter().rev() {
            let Ok(hop) = hop.trim().parse::<IpAddr>() else {
                break;
            };
            ip = unmap(hop);
            if !self.trusted(ip) {
                break;
            }
        }
        Some(ip.to_string())
    }
}

#[derive(Clone)]
pub struct CapGateLayer {
    inner: Arc<Inner>,
}

impl CapGateLayer {
    pub fn new(options: Options) -> Self {
        let mut prefix = options.prefix;
        if !prefix.starts_with('/') {
            prefix.insert(0, '/');
        }
        if !prefix.ends_with('/') {
            prefix.push('/');
        }
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .build()
            .expect("reqwest client");
        Self {
            inner: Arc::new(Inner {
                gate_url: options.gate_url.trim_end_matches('/').to_string(),
                prefix,
                timeout: options.timeout,
                fail_open: options.fail_open,
                skip: options.skip,
                trusted_proxies: options
                    .trusted_proxies
                    .iter()
                    .map(|c| parse_cidr(c).unwrap_or_else(|| panic!("invalid trusted proxy {c}")))
                    .collect(),
                http,
            }),
        }
    }

    pub fn from_env() -> Self {
        Self::new(Options::default())
    }
}

impl<S> Layer<S> for CapGateLayer {
    type Service = CapGate<S>;

    fn layer(&self, service: S) -> Self::Service {
        CapGate {
            inner: self.inner.clone(),
            service,
        }
    }
}

#[derive(Clone)]
pub struct CapGate<S> {
    inner: Arc<Inner>,
    service: S,
}

fn forwardable(name: &str, keep_ray: bool) -> bool {
    let hop = matches!(
        name,
        "connection" | "keep-alive" | "transfer-encoding" | "upgrade" | "te" | "trailer"
    ) || name.starts_with("proxy-");
    let spoofable = matches!(name, "forwarded" | "x-real-ip")
        || name.starts_with("x-forwarded-")
        || name.starts_with("x-original-")
        || (name.starts_with("x-cap-") && !(keep_ray && name == "x-cap-ray"));
    !hop && !spoofable
}

fn valid_host(host: &str) -> bool {
    let (name_ok, port) = match host.strip_prefix('[') {
        Some(rest) => match rest.split_once(']') {
            Some((ip, port)) => (
                !ip.is_empty()
                    && ip
                        .chars()
                        .all(|c| c.is_ascii_hexdigit() || c == ':' || c == '.'),
                port,
            ),
            None => return false,
        },
        None => {
            let (name, port) = host.find(':').map_or((host, ""), |i| host.split_at(i));
            (
                !name.is_empty()
                    && name
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-'),
                port,
            )
        }
    };
    name_ok
        && (port.is_empty()
            || port
                .strip_prefix(':')
                .is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit())))
}

fn connect_failed(e: &reqwest::Error) -> bool {
    if e.is_timeout() {
        return false;
    }
    if e.is_connect() {
        return true;
    }
    let mut source = std::error::Error::source(e);
    while let Some(err) = source {
        if let Some(io) = err.downcast_ref::<std::io::Error>() {
            return matches!(
                io.kind(),
                std::io::ErrorKind::ConnectionRefused | std::io::ErrorKind::ConnectionReset
            );
        }
        source = err.source();
    }
    false
}

fn path_and_query<B>(req: &Request<B>) -> String {
    req.uri()
        .path_and_query()
        .map(|p| p.as_str().to_string())
        .unwrap_or_else(|| "/".into())
}

fn host<B>(req: &Request<B>) -> String {
    req.headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
        .or_else(|| req.uri().authority().map(|a| a.to_string()))
        .unwrap_or_default()
}

fn proto<B>(req: &Request<B>) -> &'static str {
    if req.uri().scheme_str() == Some("https") {
        "https"
    } else {
        "http"
    }
}

fn peer_ip<B>(req: &Request<B>) -> Option<IpAddr> {
    if let Some(info) = req.extensions().get::<ClientIp>() {
        return Some(info.0);
    }
    #[cfg(feature = "axum")]
    if let Some(info) = req
        .extensions()
        .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
    {
        return Some(info.0.ip());
    }
    req.extensions()
        .get::<std::net::SocketAddr>()
        .map(|a| a.ip())
}

#[derive(Clone, Copy, Debug)]
pub struct ClientIp(pub std::net::IpAddr);

fn ambiguous(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    ["%2f", "%5c", "%2e", "%3b", "\\", ";", "//"]
        .iter()
        .any(|s| path.contains(s))
        || path.split('/').any(|s| s == "." || s == "..")
}

fn text(status: StatusCode, body: &'static str) -> Response<GateBody> {
    let mut res = Response::new(
        Full::new(Bytes::from_static(body.as_bytes()))
            .map_err(|e| match e {})
            .boxed_unsync(),
    );
    *res.status_mut() = status;
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/plain; charset=utf-8"),
    );
    res
}

async fn relay(res: reqwest::Response) -> Response<GateBody> {
    let status = res
        .headers()
        .get("x-cap-gate-status")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|n| (100..=599).contains(n))
        .and_then(|n| StatusCode::from_u16(n).ok())
        .unwrap_or(res.status());
    let mut headers = HeaderMap::new();
    for (k, v) in res.headers() {
        if matches!(
            k.as_str(),
            "connection" | "keep-alive" | "transfer-encoding" | "x-cap-gate-status"
        ) {
            continue;
        }
        headers.append(k.clone(), v.clone());
    }
    let body = match res.bytes().await {
        Ok(b) => b,
        Err(_) => return text(StatusCode::BAD_GATEWAY, "bad gateway"),
    };
    let mut out = Response::new(Full::new(body).map_err(|e| match e {}).boxed_unsync());
    *out.status_mut() = status;
    *out.headers_mut() = headers;
    out
}

fn copy_headers(
    from: &HeaderMap,
    keep_ray: bool,
    proto: &'static str,
    host: &str,
    ip: Option<&str>,
) -> HeaderMap {
    let mut headers = HeaderMap::new();
    for (k, v) in from {
        if forwardable(k.as_str(), keep_ray) {
            headers.append(k.clone(), v.clone());
        }
    }
    headers.insert(
        HeaderName::from_static("x-forwarded-proto"),
        HeaderValue::from_static(proto),
    );
    if let Ok(v) = HeaderValue::from_str(host) {
        headers.insert(HeaderName::from_static("x-forwarded-host"), v);
    }
    if let Some(v) = ip.and_then(|ip| HeaderValue::from_str(ip).ok()) {
        headers.insert(HeaderName::from_static("x-real-ip"), v);
    }
    headers
}

impl<S, ReqBody, ResBody> Service<Request<ReqBody>> for CapGate<S>
where
    S: Service<Request<ReqBody>, Response = Response<ResBody>> + Clone + Send + 'static,
    S::Future: Send + 'static,
    ReqBody: Body + Send + 'static,
    ReqBody::Data: Send,
    ReqBody::Error: Into<BoxError>,
    ResBody: Body<Data = Bytes> + Send + 'static,
    ResBody::Error: Into<BoxError>,
{
    type Response = Response<GateBody>;
    type Error = S::Error;
    type Future = Pin<Box<dyn Future<Output = Result<Self::Response, Self::Error>> + Send>>;

    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.service.poll_ready(cx)
    }

    fn call(&mut self, req: Request<ReqBody>) -> Self::Future {
        let clone = self.service.clone();
        let mut service = std::mem::replace(&mut self.service, clone);
        let inner = self.inner.clone();
        Box::pin(async move {
            let path = req.uri().path().to_string();
            if inner.skip.iter().any(|s| path.starts_with(s.as_str())) && !ambiguous(&path) {
                return service.call(req).await.map(boxed);
            }
            let uri = path_and_query(&req);
            let host = host(&req);
            let proto = proto(&req);
            let ip = inner.client_ip(&req);
            if !host.is_empty() && !valid_host(&host) {
                return Ok(text(StatusCode::BAD_REQUEST, "bad request"));
            }

            if path.starts_with(&inner.prefix) {
                let method = req.method().clone();
                let headers = copy_headers(req.headers(), true, proto, &host, ip.as_deref());
                let body = match Limited::new(req.into_body(), MAX_BODY).collect().await {
                    Ok(c) => c.to_bytes(),
                    Err(e) if e.is::<LengthLimitError>() => {
                        return Ok(text(StatusCode::PAYLOAD_TOO_LARGE, "too large"))
                    }
                    Err(_) => return Ok(text(StatusCode::BAD_REQUEST, "bad request")),
                };
                let builder = inner
                    .http
                    .request(method, format!("{}{}", inner.gate_url, uri))
                    .headers(headers)
                    .timeout(inner.timeout)
                    .body(body);
                return Ok(match builder.send().await {
                    Ok(res) => relay(res).await,
                    Err(e) => {
                        tracing::warn!("cap gate unreachable: {e}");
                        text(StatusCode::SERVICE_UNAVAILABLE, "service unavailable")
                    }
                });
            }

            let mut headers = copy_headers(req.headers(), false, proto, &host, ip.as_deref());
            headers.remove(header::CONTENT_LENGTH);
            headers.remove(header::CONTENT_TYPE);
            headers.insert(
                HeaderName::from_static("x-cap-inline"),
                HeaderValue::from_static("1"),
            );
            if let Ok(v) = HeaderValue::from_str(req.method().as_str()) {
                headers.insert(HeaderName::from_static("x-forwarded-method"), v);
            }
            if let Ok(v) = HeaderValue::from_str(&uri) {
                headers.insert(HeaderName::from_static("x-forwarded-uri"), v);
            }
            let builder = inner
                .http
                .request(
                    Method::GET,
                    format!("{}{}check", inner.gate_url, inner.prefix),
                )
                .headers(headers)
                .timeout(inner.timeout);
            match builder.send().await {
                Ok(res) => {
                    let allow = res
                        .headers()
                        .get("x-cap-gate-action")
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|v| v.eq_ignore_ascii_case("ALLOW"));
                    if allow {
                        service.call(req).await.map(boxed)
                    } else {
                        Ok(relay(res).await)
                    }
                }
                Err(e) if inner.fail_open && connect_failed(&e) => {
                    tracing::warn!("cap gate unreachable, failing open: {e}");
                    service.call(req).await.map(boxed)
                }
                Err(e) => {
                    if e.is_timeout() {
                        tracing::warn!("cap gate timed out, answering 503: {e}");
                    } else {
                        tracing::warn!("cap gate unreachable, answering 503: {e}");
                    }
                    Ok(text(StatusCode::SERVICE_UNAVAILABLE, "service unavailable"))
                }
            }
        })
    }
}

fn boxed<B>(res: Response<B>) -> Response<GateBody>
where
    B: Body<Data = Bytes> + Send + 'static,
    B::Error: Into<BoxError>,
{
    res.map(|b| b.map_err(Into::into).boxed_unsync())
}
