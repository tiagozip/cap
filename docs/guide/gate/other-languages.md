---
description: "Add Cap Gate to apps in Go, Rust, Python, PHP, Ruby, Java and .NET, or to WordPress, with a small client that asks a gate running next to the app."
---

# Other languages

For an app that isn't written in JavaScript, you run the gate next to the app and add a small client to the app. The client asks the gate about each request. When the answer isn't a pass, the client sends the visitor the gate's response, which is usually the verification page.

There are clients for Go, Rust, Python, PHP, Ruby, Java and .NET, plus a WordPress plugin. They aren't on package registries yet, so you install them from the GitHub repository.

## Gate next to your app

Start the gate on the same host or private network as your app, with `TARGET` set to a single space so it only answers the client's checks:

```bash
docker run -d -p 127.0.0.1:8923:8923 \
  -e TARGET=" " \
  -e CAP_GATE_SECRET=<your secret> \
  ghcr.io/tiagozip/cap-gate
```

Generate the secret with `openssl rand -hex 32`. The gate doesn't start with one shorter than 32 characters.

The gate believes the visitor address the client sends only when the client connects from a loopback or private address, which is why the gate has to be close to the app. The clients look for the gate at `http://127.0.0.1:8923` unless you set `CAP_GATE_URL`.

::: warning
While the gate is unreachable, the clients let every request through without a check. Turn off **fail open** in the [client settings](#client-settings) if you'd rather answer with a 503.
:::

If your app runs behind nginx, a load balancer or another proxy, list its address in the client's [trusted proxies](#client-settings). Until you do, every visitor looks like the proxy, and search engines get the verification page because the gate can't verify their address.

## Client setup

Install the client for your language and add it before your routes. Each example uses one common framework and skips a health check path, which is optional.

<Tabs labels="Go, Rust, Python, PHP, Ruby, Java, .NET">
<template #go>

```bash
go get github.com/tiagozip/cap/gate/clients/go@main
```

```go
gate := capgate.New(capgate.Options{Skip: []string{"/healthz"}})
http.ListenAndServe(":3000", gate.Middleware(mux))
```

`gate.Middleware` is a standard `func(http.Handler) http.Handler`. It works with chi and gorilla/mux through `r.Use`, with echo through `echo.WrapMiddleware`, and with gin by wrapping the engine.

</template>
<template #rust>

Add the crate to `Cargo.toml`:

```toml
[dependencies]
cap-gate = { git = "https://github.com/tiagozip/cap", features = ["axum"] }
```

Then add the layer to your axum router:

```rust
let app = Router::new()
    .route("/", get(|| async { "hello" }))
    .layer(cap_gate::CapGateLayer::from_env());

axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await?;
```

`CapGateLayer` is a Tower layer, so it also works with tonic, hyper and anything else built on Tower. The `axum` feature reads the visitor's address from axum's `ConnectInfo`.

</template>
<template #python>

```bash
pip install "git+https://github.com/tiagozip/cap#subdirectory=gate/clients/python"
```

This wraps a Flask app, and works the same for any WSGI app:

```python
from cap_gate import CapGateWSGI

app.wsgi_app = CapGateWSGI(app.wsgi_app, skip=["/healthz"])
```

| Framework | Setup |
| --- | --- |
| FastAPI and Starlette | `app.add_middleware(CapGateASGI)` |
| Litestar and other ASGI apps | `app = CapGateASGI(app)` |
| Django | Add `"cap_gate.django.CapGateMiddleware"` to the top of `MIDDLEWARE`. Django reads `CAP_GATE_URL`, `CAP_GATE_SKIP` and the other settings from `settings.py`. |

</template>
<template #php>

The client needs PHP 8.1 or newer with the curl extension. Composer can't install from a folder inside a Git repository, so clone `https://github.com/tiagozip/cap` next to your app. In `composer.json`, add a `path` repository with the URL `../cap/gate/clients/php`, require `"cap/gate": "@dev"`, then run `composer update`.

In Laravel 11 and newer, add the middleware in `bootstrap/app.php`:

```php
->withMiddleware(function (Middleware $middleware) {
    $middleware->prepend(Cap\Gate\Laravel\CapGateMiddleware::class);
})
```

`php artisan vendor:publish --tag=cap-gate` publishes the config.

| Framework | Setup |
| --- | --- |
| Laravel 10 | Add the middleware to the top of `$middleware` in `app/Http/Kernel.php`. |
| Symfony | Register `Cap\Gate\Client` with the factory `['Cap\Gate\Client', 'fromEnv']`, and `Cap\Gate\Symfony\CapGateSubscriber` with `autowire: true` and the `kernel.event_subscriber` tag, in `config/services.yaml`. |
| Slim and other PSR-15 frameworks | Add `new Cap\Gate\Psr15\CapGateMiddleware(Cap\Gate\Client::fromEnv(), $responseFactory, $streamFactory)` as middleware. |
| No framework | Put `Cap\Gate\Gate::protect()` at the top of `index.php`, after the Composer autoloader. |

</template>
<template #ruby>

Add the gem to your `Gemfile`:

```ruby
gem "cap-gate", github: "tiagozip/cap", branch: "main", glob: "gate/clients/ruby/*.gemspec"
```

In Rails, the gem adds itself to the top of the middleware stack when `CAP_GATE_URL` is set. In Sinatra and any other Rack app, add it yourself:

```ruby
use Cap::Gate::Middleware, skip: ["/up"]
```

</template>
<template #java>

The client needs Java 17 or newer. Maven can't install from a folder inside a Git repository, so clone `https://github.com/tiagozip/cap` next to your app, run `./mvnw install -DskipTests` in `cap/gate/clients/java`, and add the dependency `dev.trycap:cap-gate:0.1.1` to your build.

In Spring Boot 3, the filter registers itself once `cap.gate.url` is set in `application.properties`:

```properties
cap.gate.url=http://127.0.0.1:8923
cap.gate.skip=/actuator/health
```

In Tomcat 10 or newer and Jetty 12 without Spring, register `dev.trycap.gate.CapGateFilter` on `/*`.

</template>
<template #net>

The client targets .NET 8 and newer. Clone `https://github.com/tiagozip/cap` next to your app and add a reference to the project:

```bash
dotnet add reference ../cap/gate/clients/dotnet/src/Cap.Gate/Cap.Gate.csproj
```

Then register the gate and call `UseCapGate()` before the endpoints it should protect:

```csharp
builder.Services.AddCapGate(o => o.Skip.Add("/healthz"));

var app = builder.Build();
app.UseCapGate();
```

Settings can also live in a `CapGate` section in `appsettings.json`.

</template>
</Tabs>

## Check that it works

Start your app and request a page the way a browser would. Replace the port with your app's:

```bash
curl -sI -A "Mozilla/5.0" -H "Accept: text/html" http://localhost:3000/
```

The response has an `x-cap-gate-action: CHALLENGE` header, which means the client got the gate's verification page instead of your app's response. Open the app in a browser to watch it solve. If the header is missing, check that the gate is running and that `CAP_GATE_URL` points at it. The client logs a warning when it can't reach the gate. Webhooks, API clients and monitors get challenged too, so go through the [checks before you go live](./index.md#going-live).

## WordPress {icon=brand-wordpress}

Copy the `cap-gate` plugin folder from `gate/clients/wordpress/` to `wp-content/plugins/` and activate it. Then go to **Settings**, then **Cap Gate**, and enter the gate's address. The plugin needs PHP 8.1 or newer with the curl extension, and no Composer step.

| Area | Checked |
| --- | --- |
| Front end and login page | Always |
| REST API and XML-RPC | By default, and you can turn it off on the same settings page |
| WP-Cron, WP-CLI and administrators in `wp-admin` | Never |

## Client settings

Every client takes the same settings as options in its own naming style, like `FailClosed` in Go or `fail_open` in Python. Every client also reads `CAP_GATE_URL` and `CAP_GATE_PREFIX` from the environment.

| Setting | Default | What it does |
| --- | --- | --- |
| Gate URL | `CAP_GATE_URL`, or `http://127.0.0.1:8923` | Where the gate listens. |
| Prefix | `CAP_GATE_PREFIX`, or `/.cap/` | Requests under this path go straight to the gate. |
| Timeout | 3 seconds | How long the client waits for each check. |
| Fail open | On | When the gate can't be reached, requests go through and the client logs a warning. Turned off, the client answers 503. A check that times out always gets a 503. In Go, turn it off with `FailClosed: true`. |
| Skip | None | Path prefixes the client never checks, like health checks. They match by how the path starts, so `/up` also skips `/upload`. |
| Trusted proxies | None | Addresses or CIDRs of your own reverse proxies, like `10.0.0.0/8`. For requests from them, the client reads the visitor's address from the last `X-Forwarded-For` entry that isn't one of them. |

## Clients for other languages

A client is about 200 lines. Requests under the prefix go to the gate unchanged. For every other request, the client sends `GET /.cap/check` to the gate with the request's headers and lets the request through when the answer has `X-Cap-Gate-Action: ALLOW`. Otherwise it sends the gate's answer to the visitor. `gate/clients/PROTOCOL.md` in the repository has the full contract, including the headers to add and drop and how to test a client.
