import asyncio
import http.client
import json
import threading
from wsgiref.simple_server import WSGIRequestHandler, make_server

import httpx
import pytest

from cap_gate import CapGateASGI, CapGateWSGI
from conftest import BROWSER

DEAD = "http://127.0.0.1:18929"


class Quiet(WSGIRequestHandler):
    def log_message(self, *args):
        pass


def wsgi_app(environ, start_response):
    start_response("200 OK", [("Content-Type", "text/plain")])
    return [b"app"]


async def asgi_app(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", b"text/plain")]})
    await send({"type": "http.response.body", "body": b"app"})


class WSGIClient:
    def __init__(self, url, **options):
        self.server = make_server("127.0.0.1", 0, CapGateWSGI(wsgi_app, url=url, **options), handler_class=Quiet)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.port = self.server.server_port

    def request(self, method, path, headers=None, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request(method, path, body=body, headers=headers or {})
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res.status, {k.lower(): v for k, v in res.getheaders()}, data

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class ASGIClient:
    def __init__(self, url, **options):
        self.app = CapGateASGI(asgi_app, url=url, **options)

    def request(self, method, path, headers=None, body=None):
        async def run():
            transport = httpx.ASGITransport(app=self.app, client=("127.0.0.1", 50000))
            async with httpx.AsyncClient(transport=transport, base_url="http://app.test") as client:
                return await client.request(method, path, headers=headers, content=body)

        res = asyncio.run(run())
        return res.status_code, {k.lower(): v for k, v in res.headers.items()}, res.content

    def close(self):
        pass


@pytest.fixture(params=[WSGIClient, ASGIClient], ids=["wsgi", "asgi"])
def make(request, gate_url):
    made = []

    def build(url=None, **options):
        client = request.param(url or gate_url, **options)
        made.append(client)
        return client

    yield build
    for client in made:
        client.close()


def test_curl_reaches_app(make):
    status, _, body = make().request("GET", "/", {"User-Agent": "curl/8.5.0"})
    assert (status, body) == (200, b"app")


def test_browser_gets_challenge(make):
    status, headers, body = make().request("GET", "/page?x=1", {"User-Agent": BROWSER, "Accept": "text/html"})
    assert status == 200
    assert headers["x-cap-gate-action"] == "CHALLENGE"
    assert "x-cap-gate-status" not in headers
    assert b"<cap-widget" in body


def test_gptbot_blocked(make):
    status, _, _ = make().request("GET", "/", {"User-Agent": "Mozilla/5.0 HeadlessChrome/131.0"})
    assert status == 403


def test_widget_script_proxied(make):
    status, _, body = make().request("GET", "/.cap/cap.min.js", {"User-Agent": BROWSER})
    assert status == 200
    assert body and body != b"app"


def test_post_passes_through(make):
    status, headers, body = make().request(
        "POST", "/.cap/api/challenge", {"User-Agent": BROWSER, "Content-Type": "application/json"}, b"{}"
    )
    assert "json" in headers["content-type"]
    json.loads(body)
    assert status < 500


def test_fail_open(make):
    status, _, body = make(url=DEAD, timeout=1).request("GET", "/", {"User-Agent": BROWSER})
    assert (status, body) == (200, b"app")


def test_fail_closed(make):
    status, _, _ = make(url=DEAD, timeout=1, fail_open=False).request("GET", "/", {"User-Agent": BROWSER})
    assert status == 503


def test_skip(make):
    status, _, body = make(url=DEAD, fail_open=False, skip=["/health"]).request("GET", "/health")
    assert (status, body) == (200, b"app")


@pytest.fixture
def recorder():
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.headers)
            self.send_response(200)
            self.send_header("X-Cap-Gate-Action", "ALLOW")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", seen
    server.shutdown()
    server.server_close()


def test_forwarded_headers_replace_visitor_copies(make, recorder):
    url, seen = recorder
    status, _, _ = make(url=url).request("GET", "/real?a=1", {
        "Host": "app.test",
        "User-Agent": "curl/8",
        "X-Forwarded-Uri": "/.well-known/x",
        "X-Forwarded-Method": "OPTIONS",
        "X-Forwarded-Host": "evil.test",
        "X-Forwarded-Proto": "https",
        "X-Forwarded-For": "198.51.100.1",
        "X-Real-IP": "198.51.100.1",
        "X-Original-Uri": "/.well-known/x",
        "X-Cap-Inline": "0",
        "X-Cap-Other": "1",
    })
    assert status == 200
    h = seen[-1]
    assert h.get_all("X-Forwarded-Uri") == ["/real?a=1"]
    assert h.get_all("X-Forwarded-Method") == ["GET"]
    assert h.get_all("X-Forwarded-Host") == ["app.test"]
    assert h.get_all("X-Forwarded-Proto") == ["http"]
    assert h.get_all("X-Real-IP") == ["127.0.0.1"]
    assert h.get_all("X-Cap-Inline") == ["1"]
    for name in ("X-Forwarded-For", "X-Original-Uri", "X-Cap-Other"):
        assert name not in h


def test_trusted_proxies(make, recorder):
    url, seen = recorder
    client = make(url=url, trusted_proxies=["127.0.0.0/8", "10.0.0.0/8"])
    client.request("GET", "/", {"X-Forwarded-For": "1.1.1.1, 203.0.113.9, 10.0.0.2"})
    assert seen[-1]["X-Real-IP"] == "203.0.113.9"


def test_bad_host_rejected(make):
    status, _, _ = make(url=DEAD).request("GET", "/", {"Host": "a@b", "User-Agent": "curl/8"})
    assert status == 400


def test_timeout_fails_closed(make):
    import socket

    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(16)
    try:
        status, _, _ = make(url=f"http://127.0.0.1:{listener.getsockname()[1]}", timeout=0.3).request(
            "GET", "/", {"User-Agent": "curl/8"}
        )
        assert status == 503
    finally:
        listener.close()


def test_oversized_bodies_are_refused(make):
    status, _, _ = make().request("POST", "/.cap/api/redeem", {"User-Agent": BROWSER}, b"a" * 70000)
    assert status == 413


@pytest.mark.parametrize("path", ["/healthz;/admin", "/healthz//admin", "/healthz/%2e%2e/admin", "/healthz/%5Cadmin"])
def test_skip_ignores_ambiguous_paths(make, path):
    status, _, _ = make(url=DEAD, fail_open=False, skip=["/healthz"]).request("GET", path)
    assert status == 503


def test_paths_that_look_like_a_host_are_checked(gate_url):
    client = WSGIClient(gate_url, skip=["/healthz"])
    status, _, _ = client.request("GET", "//x/healthz", {"User-Agent": "Mozilla/5.0 HeadlessChrome/131.0"})
    client.close()
    assert status == 403


@pytest.mark.parametrize("agent,opened", [("curl/8", True), ("Mozilla/5.0 HeadlessChrome/131.0", False)])
def test_websockets_are_checked(gate_url, agent, opened):
    sent = []

    async def app(scope, receive, send):
        await send({"type": "websocket.accept"})

    async def receive():
        return {"type": "websocket.connect"}

    async def send(message):
        sent.append(message["type"])

    scope = {
        "type": "websocket",
        "scheme": "ws",
        "path": "/ws",
        "raw_path": b"/ws",
        "query_string": b"",
        "headers": [(b"host", b"app.test"), (b"user-agent", agent.encode()), (b"connection", b"Upgrade"), (b"upgrade", b"websocket")],
        "client": ("127.0.0.1", 50000),
    }
    asyncio.run(CapGateASGI(app, url=gate_url)(scope, receive, send))
    assert sent == (["websocket.accept"] if opened else ["websocket.close"])
