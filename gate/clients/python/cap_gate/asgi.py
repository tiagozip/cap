import asyncio
import urllib.parse

from .core import Gate


class CapGateASGI:
    def __init__(self, app, **options):
        self.app = app
        self.gate = options.pop("gate", None) or Gate(**options)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        gate = self.gate
        path = scope.get("raw_path")
        path = path.decode("latin-1") if path else urllib.parse.quote(scope.get("root_path", "") + scope["path"])
        if gate.skipped(path):
            return await self.app(scope, receive, send)
        query = scope.get("query_string", b"").decode("latin-1")
        uri = f"{path}?{query}" if query else path
        method = scope["method"]
        headers = [(k.decode("latin-1"), v.decode("latin-1")) for k, v in scope.get("headers", [])]
        host = next((v for k, v in headers if k.lower() == "host"), None)
        if not host:
            server = scope.get("server") or ("", None)
            host = f"{server[0]}:{server[1]}" if server[1] else server[0]
        proto = "https" if scope.get("scheme") in ("https", "wss") else "http"
        client = scope.get("client")
        ip = client[0] if client else ""
        if gate.is_gate_path(path):
            chunks = []
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                chunks.append(message.get("body", b""))
                if not message.get("more_body"):
                    break
            res = await asyncio.to_thread(gate.proxy, method, uri, headers, b"".join(chunks), proto, host, ip)
        else:
            res = await asyncio.to_thread(gate.check, method, uri, headers, proto, host, ip)
        if res is None:
            return await self.app(scope, receive, send)
        await send({
            "type": "http.response.start",
            "status": res.status,
            "headers": [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in res.forward_headers()],
        })
        await send({"type": "http.response.body", "body": b"" if method == "HEAD" else res.body})
