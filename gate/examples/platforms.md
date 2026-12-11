# Running Cap Gate on hosting platforms

Every platform here runs the gate the same way. You deploy the `ghcr.io/tiagozip/cap-gate` image as the public service, and it forwards allowed traffic to your app over the platform's private network.

The gate needs these environment variables:

| Variable | Value |
| --- | --- |
| `TARGET` | Your app's private address, like `http://app.internal:3000` |
| `CAP_GATE_SECRET` | A random string of 32 or more characters, stored as a secret |
| `BIND` | `:8923`, or `:$PORT` on platforms that pick the port |
| `CAP_TRUSTED_PROXIES` | The platform's edge proxy range, when it isn't a private address |

Give every instance the same `CAP_GATE_SECRET` so a pass from one instance works on the others. Keep your app off the public internet, or visitors can skip the gate by going to it directly.

The gate reads the visitor's address from `X-Forwarded-For` only when the request comes from a private or loopback address. If the platform's edge proxy connects from a public address, every visitor looks like the proxy until you set `CAP_TRUSTED_PROXIES`.

## Fly.io

Create a second app for the gate and reach your app over the private `.internal` network.

```toml
app = "my-site-gate"

[build]
image = "ghcr.io/tiagozip/cap-gate"

[env]
BIND = ":8923"
TARGET = "http://my-site.internal:3000"

[http_service]
internal_port = 8923
force_https = true
```

Run `fly secrets set CAP_GATE_SECRET=...` and point your domain at the gate app. Fly's proxy connects from a private address, so `X-Forwarded-For` works with no extra setting. Your app needs to listen on `::` for `.internal` addresses to reach it.

## Railway

Add a service from the Docker image `ghcr.io/tiagozip/cap-gate` in the same project as your app. Set:

```
BIND=:${{PORT}}
TARGET=http://${{app.RAILWAY_PRIVATE_DOMAIN}}:3000
CAP_GATE_SECRET=<random string>
```

Generate a public domain for the gate service and remove the public domain from the app service. Railway's private network uses IPv6, so the app has to listen on `::`.

## Render

Create a web service from the existing image `ghcr.io/tiagozip/cap-gate`. Make your app a private service in the same region, then set:

```
BIND=:10000
TARGET=http://app:3000
CAP_GATE_SECRET=<random string>
```

`app` is the private service's internal hostname, which Render shows on the service page. Render's default port is 10000, or you can set `PORT` and `BIND` to the same value.

## Coolify

Deploy with a Docker Compose resource and use the compose file in [`docker-compose/compose.yaml`](./docker-compose/compose.yaml). In the Coolify UI, assign the domain to the `gate` service on port 8923 and leave the `app` service without one. Set `CAP_GATE_SECRET` in the environment variables tab. Coolify's Traefik proxy runs on the same Docker network, so the gate trusts its forwarded headers.

You can also run the gate in forward auth mode behind Coolify's Traefik with the labels from the Traefik example in the deployment guide.

## Dokku

Create an app for the gate from the image and link it to your app over the Docker network:

```bash
dokku apps:create gate
dokku network:create cap
dokku network:set gate attach-post-deploy cap
dokku network:set app attach-post-deploy cap
dokku config:set gate BIND=:8923 TARGET=http://app.web:3000 CAP_GATE_SECRET=<random string>
dokku ports:set gate http:80:8923
dokku git:from-image gate ghcr.io/tiagozip/cap-gate
dokku domains:set gate example.com
dokku domains:clear app
```

Dokku's nginx runs on the host and connects to the container from the Docker bridge, which is a private address, so the visitor's IP comes through.
