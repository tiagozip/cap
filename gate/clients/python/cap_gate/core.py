import http.client
import ipaddress
import logging
import os
import re
import socket
import threading
import urllib.parse
from dataclasses import dataclass

log = logging.getLogger("cap_gate")

HOP_BY_HOP = {"connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer"}
RESPONSE_DROP = HOP_BY_HOP | {"content-length"}
MAX_BODY = 65536
AMBIGUOUS = re.compile(r"%(?:2f|5c|2e|3b)|\\|;|//|/\.{1,2}(?:/|$)", re.I)
VALID_HOST = re.compile(r"(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]+)?")


def is_hop(name):
    return name in HOP_BY_HOP or name.startswith("proxy-")


def forwardable(name, keep_ray=False):
    name = name.lower()
    if is_hop(name) or name in ("forwarded", "x-real-ip") or name.startswith(("x-forwarded-", "x-original-")):
        return False
    return not name.startswith("x-cap-") or (keep_ray and name == "x-cap-ray")


def path_of(uri):
    if not uri.startswith("/"):
        uri = urllib.parse.urlsplit(uri).path or "/"
    return uri.split("?", 1)[0]


def parse_ip(value):
    try:
        ip = ipaddress.ip_address(value.strip())
    except ValueError:
        return None
    return getattr(ip, "ipv4_mapped", None) or ip


@dataclass
class GateResponse:
    status: int
    reason: str
    headers: list
    body: bytes

    def header(self, name):
        name = name.lower()
        return next((v for k, v in self.headers if k.lower() == name), None)

    @property
    def allowed(self):
        return (self.header("x-cap-gate-action") or "").upper() == "ALLOW"

    def forward_headers(self):
        out = [(k, v) for k, v in self.headers if k.lower() not in RESPONSE_DROP and not k.lower().startswith("proxy-")]
        out.append(("Content-Length", str(len(self.body))))
        return out


UNAVAILABLE = GateResponse(503, "Service Unavailable", [("Content-Type", "text/plain; charset=utf-8")], b"Service unavailable")
TOO_LARGE = GateResponse(413, "Content Too Large", [("Content-Type", "text/plain; charset=utf-8")], b"Too large")
BAD_REQUEST = GateResponse(400, "Bad Request", [("Content-Type", "text/plain; charset=utf-8")], b"Bad request")


class Gate:
    def __init__(self, url=None, prefix=None, timeout=3.0, fail_open=True, skip=(), trusted_proxies=()):
        url = url or os.environ.get("CAP_GATE_URL") or "http://127.0.0.1:8923"
        self.prefix = prefix or os.environ.get("CAP_GATE_PREFIX") or "/.cap/"
        if not self.prefix.endswith("/"):
            self.prefix += "/"
        self.timeout = timeout
        self.fail_open = fail_open
        self.skip = tuple(skip or ())
        self.trusted_proxies = [ipaddress.ip_network(c.strip(), strict=False) for c in trusted_proxies or ()]
        parsed = urllib.parse.urlsplit(url)
        self._https = parsed.scheme == "https"
        self._host = parsed.hostname or "127.0.0.1"
        self._port = parsed.port or (443 if self._https else 80)
        self._base = parsed.path.rstrip("/")
        self._idle = []
        self._lock = threading.Lock()

    def skipped(self, path):
        return any(path.startswith(p) for p in self.skip) and not AMBIGUOUS.search(path)

    def is_gate_path(self, path):
        return path.startswith(self.prefix)

    def _connect(self):
        cls = http.client.HTTPSConnection if self._https else http.client.HTTPConnection
        return cls(self._host, self._port, timeout=self.timeout)

    def _send(self, conn, method, target, headers, body):
        conn.putrequest(method, target, skip_host=True, skip_accept_encoding=True)
        for k, v in headers:
            conn.putheader(k, v)
        conn.endheaders(body)
        res = conn.getresponse()
        data = res.read()
        status, reason = res.status, res.reason
        headers = [(k, v) for k, v in res.getheaders() if k.lower() != "x-cap-gate-status"]
        override = (res.getheader("x-cap-gate-status") or "").strip()
        if override.isascii() and override.isdigit() and 100 <= int(override) <= 599:
            status = int(override)
            try:
                reason = http.HTTPStatus(status).phrase
            except ValueError:
                reason = "Unknown"
        return GateResponse(status, reason, headers, data), res.will_close

    def request(self, method, target, headers, body=None):
        with self._lock:
            conn = self._idle.pop() if self._idle else None
        reused = conn is not None
        conn = conn or self._connect()
        try:
            res, close = self._send(conn, method, self._base + target, headers, body)
        except (http.client.RemoteDisconnected, BrokenPipeError, ConnectionResetError, http.client.CannotSendRequest):
            conn.close()
            if not reused:
                raise
            conn = self._connect()
            try:
                res, close = self._send(conn, method, self._base + target, headers, body)
            except BaseException:
                conn.close()
                raise
        except BaseException:
            conn.close()
            raise
        if close:
            conn.close()
        else:
            with self._lock:
                self._idle.append(conn)
        return res

    def _unreachable(self, err):
        if isinstance(err, (TimeoutError, socket.timeout)):
            log.warning("cap gate timed out: %s", err)
            return UNAVAILABLE
        log.warning("cap gate unreachable: %s", err)
        refused = isinstance(err, (ConnectionRefusedError, ConnectionResetError, socket.gaierror))
        return None if self.fail_open and refused else UNAVAILABLE

    def _trusted(self, ip):
        return any(ip.version == net.version and ip in net for net in self.trusted_proxies)

    def client_ip(self, peer, headers):
        ip = parse_ip(peer)
        if ip is None or not self._trusted(ip):
            return peer
        hops = ",".join(v for k, v in headers if k.lower() == "x-forwarded-for").split(",")
        for hop in reversed(hops):
            hop = parse_ip(hop)
            if hop is None:
                break
            ip = hop
            if not self._trusted(ip):
                break
        return str(ip)

    def check(self, method, uri, headers, proto, host, ip):
        if host and not VALID_HOST.fullmatch(host):
            return BAD_REQUEST
        ip = self.client_ip(ip, headers)
        out = [(k, v) for k, v in headers if forwardable(k) and k.lower() not in ("content-length", "content-type")]
        out += [
            ("X-Cap-Inline", "1"),
            ("X-Forwarded-Method", method),
            ("X-Forwarded-Proto", proto),
            ("X-Forwarded-Host", host),
            ("X-Forwarded-Uri", uri),
            ("X-Real-IP", ip),
        ]
        if not any(k.lower() == "host" for k, _ in out):
            out.append(("Host", host))
        try:
            res = self.request("GET", f"{self.prefix}check", out)
        except (OSError, http.client.HTTPException) as err:
            return self._unreachable(err)
        return None if res.allowed else res

    def proxy(self, method, uri, headers, body, proto, host, ip):
        if host and not VALID_HOST.fullmatch(host):
            return BAD_REQUEST
        ip = self.client_ip(ip, headers)
        out = [(k, v) for k, v in headers if forwardable(k, keep_ray=True) and k.lower() != "content-length"]
        out += [("X-Forwarded-Proto", proto), ("X-Forwarded-Host", host), ("X-Real-IP", ip)]
        if body or method not in ("GET", "HEAD", "OPTIONS", "DELETE"):
            out.append(("Content-Length", str(len(body or b""))))
        if not any(k.lower() == "host" for k, _ in out):
            out.append(("Host", host))
        try:
            return self.request(method, uri, out, body or None)
        except (OSError, http.client.HTTPException) as err:
            return self._unreachable(err)
