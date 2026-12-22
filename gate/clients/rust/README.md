# Cap Gate for Rust

A `tower` layer that asks a Cap Gate process about every request before your service runs, for axum, tonic, hyper and anything else built on tower.

## Install

```toml
[dependencies]
cap-gate = { git = "https://github.com/tiagozip/cap", features = ["axum"] }
```

The `axum` feature lets the layer read the client IP from axum's `ConnectInfo`. Without it, put a `cap_gate::ClientIp` or a `std::net::SocketAddr` in the request extensions.

## axum

```rust
use std::net::SocketAddr;

use axum::{routing::get, Router};
use cap_gate::CapGateLayer;

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/", get(|| async { "hello" }))
        .layer(CapGateLayer::from_env());
    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await.unwrap();
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .await
        .unwrap();
}
```

To change a setting, build the options yourself:

```rust
use cap_gate::{CapGateLayer, Options};

let layer = CapGateLayer::new(Options {
    skip: vec!["/healthz".into()],
    ..Options::default()
});
```

## Settings

| Field | Default | Meaning |
| --- | --- | --- |
| `gate_url` | `CAP_GATE_URL` or `http://127.0.0.1:8923` | Where the gate listens. |
| `prefix` | `CAP_GATE_PREFIX` or `/.cap/` | The gate's path prefix. Requests under it go straight to the gate. |
| `timeout` | 3 seconds | Timeout for each call to the gate. |
| `fail_open` | `true` | When the gate can't be reached, let the request through and log a warning with `tracing`. `false` answers 503. A gate that accepts the connection but times out always gets a 503. |
| `skip` | none | Path prefixes that are never checked, such as health checks. `/up` also skips `/upload`. |
| `trusted_proxies` | none | CIDRs or IPs of your own reverse proxies. When the peer is in this list, the client IP is the rightmost `X-Forwarded-For` entry that isn't. An invalid entry panics in `CapGateLayer::new`. |

## Run the gate next to the app

The gate trusts `X-Forwarded-*` and `X-Real-IP` only from loopback and private addresses, so run it on the same host or the same private network as the app.

The layer drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port.
