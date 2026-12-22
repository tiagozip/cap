use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::{http::HeaderMap, routing::any, Router};
use cap_gate::{CapGateLayer, Options};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::Command;

const GATE_PORT: u16 = 18911;
const DEAD_PORT: u16 = 18912;
const BROWSER: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async fn app(gate_port: u16, fail_open: bool) -> String {
    serve(Options {
        gate_url: format!("http://127.0.0.1:{gate_port}"),
        prefix: "/.cap/".into(),
        fail_open,
        ..Options::default()
    })
    .await
}

async fn serve(options: Options) -> String {
    let layer = CapGateLayer::new(options);
    let router = Router::new()
        .route("/", any(|| async { "app ok" }))
        .route("/{*rest}", any(|| async { "app ok" }))
        .layer(layer);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .unwrap();
    });
    format!("http://{addr}")
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()
        .unwrap()
}

async fn checks() {
    let http = client();
    let base = app(GATE_PORT, true).await;

    let res = http
        .get(&base)
        .header("user-agent", "curl/8")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    assert_eq!(res.text().await.unwrap(), "app ok");

    let res = http
        .post(format!("{base}/.cap/api/redeem"))
        .header("user-agent", BROWSER)
        .body("a".repeat(70_000))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 413);

    let res = http
        .get(format!("{base}/page?x=1"))
        .header("user-agent", BROWSER)
        .header("accept", "text/html")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    assert_eq!(res.headers()["x-cap-gate-action"], "CHALLENGE");
    assert!(res.headers().get("x-cap-gate-status").is_none());
    assert!(res.text().await.unwrap().contains("<cap-widget"));

    let res = http
        .get(&base)
        .header("user-agent", "Mozilla/5.0 HeadlessChrome/131.0")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 403);

    let res = http
        .get(format!("{base}/.cap/cap.min.js"))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    let body = res.text().await.unwrap();
    assert!(!body.is_empty() && body != "app ok");

    let res = http
        .post(format!("{base}/.cap/api/challenge"))
        .header("content-type", "application/json")
        .body("{}")
        .send()
        .await
        .unwrap();
    assert!(res.headers()["content-type"]
        .to_str()
        .unwrap()
        .contains("json"));
    assert!(res.text().await.unwrap().trim_start().starts_with('{'));

    let open = app(DEAD_PORT, true).await;
    let res = http
        .get(&open)
        .header("user-agent", "Mozilla/5.0 HeadlessChrome/131.0")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    assert_eq!(res.text().await.unwrap(), "app ok");

    let closed = app(DEAD_PORT, false).await;
    let res = http
        .get(&closed)
        .header("user-agent", "curl/8")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 503);
}

#[tokio::test(flavor = "multi_thread")]
async fn against_real_gate() {
    let cli = concat!(env!("CARGO_MANIFEST_DIR"), "/../../src/cli.js");
    let mut gate = Command::new("bun")
        .arg(cli)
        .env("CAP_GATE_SECRET", "test-secret-0123456789abcdef0123456789")
        .env("CAP_POLICY", concat!(env!("CARGO_MANIFEST_DIR"), "/../test-policy.yaml"))
        .env("BIND", format!("127.0.0.1:{GATE_PORT}"))
        .env("TARGET", "http://127.0.0.1:9")
        .kill_on_drop(true)
        .spawn()
        .expect("start gate");

    let mut ready = false;
    for _ in 0..100 {
        if TcpStream::connect(("127.0.0.1", GATE_PORT)).await.is_ok() {
            ready = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }

    let outcome = if ready {
        tokio::spawn(checks()).await
    } else {
        Ok(())
    };
    gate.kill().await.ok();
    assert!(ready, "gate did not start");
    if let Err(e) = outcome {
        std::panic::resume_unwind(e.into_panic());
    }
}

#[test]
fn env_defaults() {
    std::env::set_var("CAP_GATE_URL", "http://gate.internal:1");
    std::env::set_var("CAP_GATE_PREFIX", "/gate/");
    let o = Options::default();
    std::env::remove_var("CAP_GATE_URL");
    std::env::remove_var("CAP_GATE_PREFIX");
    assert_eq!(o.gate_url, "http://gate.internal:1");
    assert_eq!(o.prefix, "/gate/");
    assert_eq!(o.timeout, Duration::from_secs(3));
    assert!(o.fail_open);
}

async fn recorder() -> (String, Arc<Mutex<Vec<HeaderMap>>>) {
    let seen = Arc::new(Mutex::new(Vec::new()));
    let store = seen.clone();
    let router = Router::new().fallback(any(move |headers: HeaderMap| {
        let store = store.clone();
        async move {
            store.lock().unwrap().push(headers);
            ([("x-cap-gate-action", "ALLOW")], "")
        }
    }));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (format!("http://{addr}"), seen)
}

fn one(headers: &HeaderMap, name: &str) -> Vec<String> {
    headers
        .get_all(name)
        .iter()
        .map(|v| v.to_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn forwarded_headers_replace_visitor_copies() {
    let (gate, seen) = recorder().await;
    let base = serve(Options {
        gate_url: gate,
        ..Options::default()
    })
    .await;
    let res = client()
        .get(format!("{base}/real?a=1"))
        .header("user-agent", "curl/8")
        .header("x-forwarded-uri", "/.well-known/x")
        .header("x-forwarded-method", "OPTIONS")
        .header("x-forwarded-host", "evil.test")
        .header("x-forwarded-proto", "https")
        .header("x-forwarded-for", "198.51.100.1")
        .header("x-real-ip", "198.51.100.1")
        .header("x-original-uri", "/.well-known/x")
        .header("x-cap-inline", "0")
        .header("x-cap-other", "1")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    let h = seen.lock().unwrap().pop().unwrap();
    let host = base.trim_start_matches("http://").to_string();
    assert_eq!(one(&h, "x-forwarded-uri"), ["/real?a=1"]);
    assert_eq!(one(&h, "x-forwarded-method"), ["GET"]);
    assert_eq!(one(&h, "x-forwarded-host"), [host]);
    assert_eq!(one(&h, "x-forwarded-proto"), ["http"]);
    assert_eq!(one(&h, "x-real-ip"), ["127.0.0.1"]);
    assert_eq!(one(&h, "x-cap-inline"), ["1"]);
    for name in ["x-forwarded-for", "x-original-uri", "x-cap-other"] {
        assert!(h.get(name).is_none(), "{name} forwarded");
    }
}

#[tokio::test]
async fn trusted_proxies_use_rightmost_untrusted_hop() {
    let (gate, seen) = recorder().await;
    let base = serve(Options {
        gate_url: gate,
        trusted_proxies: vec!["127.0.0.0/8".into(), "10.0.0.0/8".into()],
        ..Options::default()
    })
    .await;
    client()
        .get(&base)
        .header("x-forwarded-for", "1.1.1.1, 203.0.113.9, 10.0.0.2")
        .send()
        .await
        .unwrap();
    let h = seen.lock().unwrap().pop().unwrap();
    assert_eq!(one(&h, "x-real-ip"), ["203.0.113.9"]);
}

#[tokio::test]
async fn bad_host_rejected() {
    let base = app(DEAD_PORT, true).await;
    for host in ["a@b", "evil.test/x", "evil.test?x"] {
        let res = client()
            .get(&base)
            .header("host", host)
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), 400, "{host}");
    }
}

#[tokio::test]
async fn timeout_fails_closed() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let mut held = Vec::new();
        while let Ok((conn, _)) = listener.accept().await {
            held.push(conn);
        }
    });
    let base = serve(Options {
        gate_url: format!("http://{addr}"),
        timeout: Duration::from_millis(200),
        ..Options::default()
    })
    .await;
    let res = client()
        .get(&base)
        .header("user-agent", "curl/8")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 503);
}

#[tokio::test]
async fn refused_fails_open() {
    let base = app(DEAD_PORT, true).await;
    let res = client()
        .get(&base)
        .header("user-agent", "curl/8")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
}
