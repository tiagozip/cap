import urllib.parse

from .core import MAX_BODY, TOO_LARGE, Gate, path_of

SAFE = "/;=,:@!$&'()*+~-._%"


def environ_headers(environ):
    out = []
    for k, v in environ.items():
        if k.startswith("HTTP_"):
            out.append((k[5:].replace("_", "-").title(), v))
    for k, name in (("CONTENT_TYPE", "Content-Type"), ("CONTENT_LENGTH", "Content-Length")):
        if environ.get(k):
            out.append((name, environ[k]))
    return out


def environ_uri(environ):
    raw = environ.get("REQUEST_URI") or environ.get("RAW_URI")
    if raw:
        return raw
    path = f"{environ.get('SCRIPT_NAME', '')}{environ.get('PATH_INFO', '')}" or "/"
    path = urllib.parse.quote(path.encode("latin-1"), safe=SAFE)
    query = environ.get("QUERY_STRING")
    return f"{path}?{query}" if query else path


def environ_host(environ):
    host = environ.get("HTTP_HOST")
    if host:
        return host
    port = environ.get("SERVER_PORT", "")
    default = "443" if environ.get("wsgi.url_scheme") == "https" else "80"
    return environ.get("SERVER_NAME", "") + ("" if port in ("", default) else f":{port}")


class CapGateWSGI:
    def __init__(self, app, **options):
        self.app = app
        self.gate = options.pop("gate", None) or Gate(**options)

    def __call__(self, environ, start_response):
        gate = self.gate
        path = path_of(environ_uri(environ))
        if gate.skipped(path):
            return self.app(environ, start_response)
        method = environ.get("REQUEST_METHOD", "GET")
        uri = environ_uri(environ)
        headers = environ_headers(environ)
        proto = "https" if environ.get("wsgi.url_scheme") == "https" else "http"
        host = environ_host(environ)
        ip = environ.get("REMOTE_ADDR", "")
        if gate.is_gate_path(path):
            length = int(environ.get("CONTENT_LENGTH") or 0)
            if length > MAX_BODY:
                res = TOO_LARGE
            else:
                body = environ["wsgi.input"].read(length) if length > 0 else b""
                res = gate.proxy(method, uri, headers, body, proto, host, ip)
        else:
            res = gate.check(method, uri, headers, proto, host, ip)
        if res is None:
            return self.app(environ, start_response)
        start_response(f"{res.status} {res.reason}", res.forward_headers())
        return [b"" if method == "HEAD" else res.body]
