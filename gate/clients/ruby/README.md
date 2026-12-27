# cap-gate for Ruby

Rack middleware that sends each request to a Cap Gate running next to your app and lets it through, challenges it or blocks it.

## Install

```ruby
gem "cap-gate", github: "tiagozip/cap", branch: "main", glob: "gate/clients/ruby/*.gemspec"
```

## Rails

When `CAP_GATE_URL` is set, the gem's Railtie adds the middleware at the top of the stack on boot. Without the env var, add it yourself:

```ruby
config.middleware.insert_before 0, Cap::Gate::Middleware, skip: ["/up"]
```

## Sinatra

```ruby
require "sinatra"
require "cap/gate"

use Cap::Gate::Middleware, gate_url: "http://127.0.0.1:8923"

get("/") { "hello" }
```

Any other Rack app works the same way with `use Cap::Gate::Middleware` in `config.ru`.

## Settings

| Option | Env var | Default | Notes |
| --- | --- | --- | --- |
| `gate_url` | `CAP_GATE_URL` | `http://127.0.0.1:8923` | |
| `prefix` | `CAP_GATE_PREFIX` | `/.cap/` | Requests under this path go straight to the gate. |
| `timeout` | | `3` | Seconds, for connecting to and reading from the gate. |
| `fail_open` | | `true` | With `false`, the app answers 503 when the gate can't be reached. A gate that accepts the connection but times out always gets a 503. |
| `skip` | | `[]` | Path prefixes that are never checked, such as health checks. `/up` also skips `/upload`. |
| `pool_size` | | `8` | Most keep-alive connections held open to the gate. |
| `logger` | | `Logger.new($stderr)` | |
| `trusted_proxies` | | `[]` | CIDRs or IPs of your own reverse proxies. When `REMOTE_ADDR` is in this list, the client IP is the rightmost `X-Forwarded-For` entry that isn't, and `X-Forwarded-Proto` sets the scheme. |

## Running the gate

The gate trusts `X-Real-IP` and `X-Forwarded-*` only from loopback and private addresses, so run it on the same host or private network as the app.

The client IP is `REMOTE_ADDR` unless `trusted_proxies` is set. Rack's own `request.ip` isn't used, because it trusts `X-Forwarded-For` from any private address. The middleware drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port.

## Testing

```bash
docker run --rm -v "$PWD":/app -w /app -e CAP_TEST_GATE=http://host.docker.internal:18941 -e CAP_TEST_DOWN=http://host.docker.internal:18942 ruby:4.0 sh -c 'bundle install && bundle exec rake test'
```

The tests expect a gate bound on `0.0.0.0:18941` with `CAP_TRUSTED_PROXIES=*`.
