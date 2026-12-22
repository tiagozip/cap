# cap/gate

PHP client for Cap Gate that checks each request with a gate running next to your app.

The gate must run on the same host or private network as the app, because it only trusts `X-Forwarded-*` and `X-Real-IP` from private and loopback addresses.

## Install

Clone the repository next to your app, then add this to your `composer.json`:

```json
{
  "repositories": [{ "type": "path", "url": "../cap/gate/clients/php" }],
  "require": { "cap/gate": "@dev" }
}
```

Needs PHP 8.1 or newer and ext-curl.

## Plain PHP

Put this at the top of `index.php`. It serves `/.cap/` from the gate and exits when the gate answers.

```php
require __DIR__ . '/vendor/autoload.php';

Cap\Gate\Gate::protect(['skip' => ['/healthz']]);
```

## Laravel

The service provider is auto-discovered. Publish the config if you want to edit it:

```bash
php artisan vendor:publish --tag=cap-gate
```

Add the middleware globally so `/.cap/` works without a route. In Laravel 11, in `bootstrap/app.php`:

```php
->withMiddleware(function (Middleware $middleware) {
    $middleware->prepend(Cap\Gate\Laravel\CapGateMiddleware::class);
})
```

In Laravel 10, add it to the top of `$middleware` in `app/Http/Kernel.php`.

## Slim and other PSR-15 apps

```php
use Cap\Gate\Client;
use Cap\Gate\Psr15\CapGateMiddleware;

$app->add(new CapGateMiddleware(Client::fromEnv(), $responseFactory, $streamFactory));
```

Add it last in Slim so it runs first. In Mezzio, pipe it before the routing middleware.

## Symfony

```yaml
services:
    Cap\Gate\Client:
        factory: ['Cap\Gate\Client', 'fromEnv']
    Cap\Gate\Symfony\CapGateSubscriber:
        autowire: true
        tags: [kernel.event_subscriber]
```

The subscriber runs on `kernel.request` at priority 256, before the router.

## Settings

| Setting | Option | Env var | Laravel env | Default |
| --- | --- | --- | --- | --- |
| Gate URL | `gate_url` | `CAP_GATE_URL` | `CAP_GATE_URL` | `http://127.0.0.1:8923` |
| Prefix | `prefix` | `CAP_GATE_PREFIX` | `CAP_GATE_PREFIX` | `/.cap/` |
| Timeout in seconds | `timeout` | | `CAP_GATE_TIMEOUT` | `3` |
| Fail open | `fail_open` | | `CAP_GATE_FAIL_OPEN` | `true` |
| Skip path prefixes | `skip` | | `CAP_GATE_SKIP` | none |
| Trusted proxies | `trusted_proxies` | `CAP_GATE_TRUSTED_PROXIES` | `CAP_GATE_TRUSTED_PROXIES` | none |

Skipped paths match by how they start, so `/up` also skips `/upload`.

With fail open on, a request goes through to the app when the gate can't be reached and a warning goes to the PHP error log. With it off, visitors get a 503. A gate that accepts the connection but times out always gets a 503.

Trusted proxies is a list of CIDRs or IPs of your own reverse proxies, such as `10.0.0.0/8`. When `REMOTE_ADDR` is in the list, the client IP is the rightmost `X-Forwarded-For` entry that isn't. Laravel and Symfony pass the IP from `getClientIp()`, so their own trusted proxy settings apply first.

The client drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port.

## Tests

```bash
docker run --rm --add-host=host.docker.internal:host-gateway -v "$PWD":/app -w /app composer:2 \
  sh -c 'composer install && vendor/bin/phpunit'
```

The tests expect a gate on `host.docker.internal:18931`. Set `CAP_TEST_GATE_URL` to use another one.
