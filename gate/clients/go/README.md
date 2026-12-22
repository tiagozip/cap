# Cap Gate for Go

Go middleware that asks a Cap Gate process about every request before your handler runs.

## Install

```bash
go get github.com/tiagozip/cap/gate/clients/go@main
```

It uses only the standard library.

## net/http

```go
package main

import (
	"net/http"

	capgate "github.com/tiagozip/cap/gate/clients/go"
)

func main() {
	gate := capgate.New(capgate.Options{})
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("hello"))
	})
	http.ListenAndServe(":3000", gate.Middleware(mux))
}
```

## chi

```go
r := chi.NewRouter()
r.Use(capgate.New(capgate.Options{Skip: []string{"/healthz"}}).Middleware)
```

gorilla/mux works the same way with `r.Use(gate.Middleware)`.

## gin and echo

Both can wrap a standard middleware without extra code in this package:

```go
engine := gin.New()
http.ListenAndServe(":3000", gate.Middleware(engine))

e := echo.New()
e.Use(echo.WrapMiddleware(gate.Middleware))
```

## Settings

| Option | Default | Meaning |
| --- | --- | --- |
| `GateURL` | `CAP_GATE_URL` or `http://127.0.0.1:8923` | Where the gate listens. |
| `Prefix` | `CAP_GATE_PREFIX` or `/.cap/` | The gate's path prefix. Requests under it go straight to the gate. |
| `Timeout` | 3 seconds | Timeout for each call to the gate. |
| `FailClosed` | `false` | When the gate can't be reached, answer 503 instead of letting the request through. A gate that accepts the connection but times out always gets a 503. |
| `Skip` | none | Path prefixes that are never checked, such as health checks. `/up` also skips `/upload`. |
| `Logger` | `log.Default()` | Where warnings about an unreachable gate go. |
| `TrustedProxies` | none | CIDRs or IPs of your own reverse proxies. When the peer is in this list, the client IP is the rightmost `X-Forwarded-For` entry that isn't. An invalid entry panics in `New`. |

## Run the gate next to the app

The gate trusts `X-Forwarded-*` and `X-Real-IP` only from loopback and private addresses, so run it on the same host or the same private network as the app. The client IP comes from `r.RemoteAddr`. If the app sits behind its own reverse proxy, list the proxy in `TrustedProxies` instead of rewriting `RemoteAddr` with middleware that trusts the leftmost `X-Forwarded-For` entry, which visitors can set.

The client drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port.
