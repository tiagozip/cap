# cap-gate

Python middleware that sends every request through a Cap Gate running next to your app, for WSGI, ASGI and Django.

## Install

```bash
pip install "git+https://github.com/tiagozip/cap#subdirectory=gate/clients/python"
```

It has no runtime dependencies.

## Flask

```python
from flask import Flask
from cap_gate import CapGateWSGI

app = Flask(__name__)
app.wsgi_app = CapGateWSGI(app.wsgi_app)
```

## FastAPI

```python
from fastapi import FastAPI
from cap_gate import CapGateASGI

app = FastAPI()
app.add_middleware(CapGateASGI)
```

Wrapping works too: `app = CapGateASGI(FastAPI())`. Starlette, Litestar and Django ASGI apps are wrapped the same way.

## Django

```python
MIDDLEWARE = [
    "cap_gate.django.CapGateMiddleware",
    ...
]

CAP_GATE_URL = "http://127.0.0.1:8923"
```

## Settings

| Option | Django setting | Default |
| --- | --- | --- |
| `url` | `CAP_GATE_URL` | `CAP_GATE_URL` env var, or `http://127.0.0.1:8923` |
| `prefix` | `CAP_GATE_PREFIX` | `CAP_GATE_PREFIX` env var, or `/.cap/` |
| `timeout` | `CAP_GATE_TIMEOUT` | `3` seconds |
| `fail_open` | `CAP_GATE_FAIL_OPEN` | `True`. When the gate can't be reached, requests go through and a warning is logged. `False` answers 503. A gate that accepts the connection but times out always gets a 503. |
| `skip` | `CAP_GATE_SKIP` | Path prefixes that are never checked, such as `["/healthz"]`. `/up` also skips `/upload`. |
| `trusted_proxies` | `CAP_GATE_TRUSTED_PROXIES` | None. CIDRs or IPs of your own reverse proxies, such as `["10.0.0.0/8"]`. When `REMOTE_ADDR` is in this list, the client IP is the rightmost `X-Forwarded-For` entry that isn't. |

## Run the gate next to the app

The gate trusts the client IP and forwarded headers only from private and loopback addresses. Run it on the same host or the same private network as the app.

The middleware drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port.
