from django.conf import settings
from django.http import HttpResponse

from .core import Gate
from .wsgi import environ_headers


def setting(name, default=None):
    return getattr(settings, name, default)


class CapGateMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response
        self.gate = Gate(
            url=setting("CAP_GATE_URL"),
            prefix=setting("CAP_GATE_PREFIX"),
            timeout=setting("CAP_GATE_TIMEOUT", 3.0),
            fail_open=setting("CAP_GATE_FAIL_OPEN", True),
            skip=setting("CAP_GATE_SKIP", ()),
            trusted_proxies=setting("CAP_GATE_TRUSTED_PROXIES", ()),
        )

    def __call__(self, request):
        gate = self.gate
        path = request.path
        if gate.skipped(path):
            return self.get_response(request)
        meta = request.META
        uri = request.get_full_path()
        headers = environ_headers(meta)
        proto = "https" if request.is_secure() else "http"
        host = meta.get("HTTP_HOST") or request.get_host()
        ip = meta.get("REMOTE_ADDR", "")
        if gate.is_gate_path(path):
            res = gate.proxy(request.method, uri, headers, request.body, proto, host, ip)
        else:
            res = gate.check(request.method, uri, headers, proto, host, ip)
        if res is None:
            return self.get_response(request)
        response = HttpResponse(res.body, status=res.status, reason=res.reason)
        for k, v in res.forward_headers():
            if k.lower() == "set-cookie":
                response.cookies.load(v)
            else:
                response.headers[k] = v
        return response
