---
description: "Run Cap Gate as its own service in front of your app with Docker, Compose, npx or systemd, behind a TLS proxy or in Kubernetes."
---

# Standalone

In the standalone setup the gate is its own service between visitors and your app. Visitors connect to the gate, and the gate forwards the requests it allows to your app. This works for an app in any language, because the app doesn't need to know the gate is there.

The gate forwards the method, body and headers, WebSockets included. It adds `X-Real-IP` and `X-Forwarded-For` so your app still sees each visitor's address.

## Secret

The gate signs each visitor's pass with a secret. Generate one with:

```bash
openssl rand -hex 32
```

Keep this value. If it changes, every visitor has to solve again, and every replica needs the same one.

## Deployment {icon=brand-docker}

<Tabs labels="Docker Compose, Node.js, Kubernetes">
<template #docker-compose>

Save the secret as `CAP_GATE_SECRET=...` in a `.env` file next to your `compose.yaml`. Then add a `gate` service, point its `TARGET` at your app, and publish the gate's port instead of the app's:

```yaml
services:
  gate:
    image: ghcr.io/tiagozip/cap-gate
    restart: unless-stopped
    environment:
      TARGET: http://app:3000
      CAP_GATE_SECRET: ${CAP_GATE_SECRET}
    ports: ["80:8923"]
  app:
    image: your-app
    expose: ["3000"]
```

The app has no `ports` entry, which leaves the gate as the only way in from outside. If the app were published too, a scraper could skip the gate by connecting to it directly.

Start both services with `docker compose up -d`.

</template>
<template #node-js>

The gate runs with Node 20 or newer, or with Bun. This starts it in front of an app on port 3000:

```bash
TARGET=http://localhost:3000 CAP_GATE_SECRET=... npx @cap.js/gate
```

It listens on port 8923. Set `BIND`, like `BIND=127.0.0.1:8080`, to change the address.

To run it as a service, save this unit as `/etc/systemd/system/cap-gate.service`, put `CAP_GATE_SECRET=...` in `/etc/cap-gate.env`, then run `systemctl enable --now cap-gate`:

```ini
[Unit]
Description=Cap Gate
After=network-online.target

[Service]
Environment=TARGET=http://127.0.0.1:3000
Environment=BIND=:8923
EnvironmentFile=/etc/cap-gate.env
ExecStart=/usr/bin/npx --yes @cap.js/gate
Restart=on-failure
DynamicUser=yes

[Install]
WantedBy=multi-user.target
```

A hardened version that reads the secret with `LoadCredential` is in `gate/examples/systemd/cap-gate.service`.

</template>
<template #kubernetes>

Store the secret in a Secret named `cap-gate`. Then run the gate as a sidecar in your app's pod, and point the Service at the gate's port instead of the app's:

```yaml
containers:
  - name: app
    image: your-app
    ports: [{ containerPort: 3000 }]
  - name: cap-gate
    image: ghcr.io/tiagozip/cap-gate
    env:
      - { name: BIND, value: ":8080" }
      - { name: TARGET, value: "http://localhost:3000" }
      - name: CAP_GATE_SECRET
        valueFrom: { secretKeyRef: { name: cap-gate, key: secret } }
    ports: [{ name: gate, containerPort: 8080 }]
```

If you use ingress-nginx, you can leave your pods as they are and use [forward auth](./web-servers.md#server-configuration) instead.

</template>
</Tabs>

For Fly.io, Railway, Render and other hosting platforms, `gate/examples/platforms.md` in the repository has a config for each.

## Testing

Request the home page through the address the gate listens on:

```bash
$ curl -sI http://localhost/ | grep x-cap-gate-action
x-cap-gate-action: CHALLENGE
```

The `CHALLENGE` header means the gate answered with the verification page instead of passing the request to your app. Open the site in a browser to watch it solve and continue to your app.

## TLS proxies {#behind-another-proxy}

If nginx, Caddy, Apache or a load balancer already handles TLS for your site, point it at the gate instead of at the app. The proxy has to pass the visitor's address in `X-Real-IP` or `X-Forwarded-For`.

The gate believes those headers only when the request comes from a private address, like another container or `127.0.0.1`. If your proxy connects from a public address, list it in [`CAP_TRUSTED_PROXIES`](./options.md#network), or every visitor will look like the proxy.

::: code-group

```nginx [nginx]
location / {
  proxy_pass http://gate:8923;
  proxy_set_header Host $http_host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
}
```

```caddy [Caddy]
example.com {
  reverse_proxy gate:8923 {
    header_up X-Real-IP {remote_host}
  }
}
```

```apache [Apache]
<VirtualHost *:443>
  RequestHeader set X-Real-IP "expr=%{REMOTE_ADDR}"
  RequestHeader set X-Forwarded-Proto "https"
  ProxyPreserveHost On
  ProxyPass / http://gate:8923/
  ProxyPassReverse / http://gate:8923/
</VirtualHost>
```

:::

If you'd rather keep routing in your proxy and only ask the gate about each request, use [forward auth](./web-servers.md) instead.

## Sockets and health checks

| Setting | Value |
| --- | --- |
| Unix socket target | Set `TARGET` to a socket, like `unix:///run/app.sock`. |
| Listening on a socket | Set `BIND=/run/cap-gate.sock`. `SOCKET_MODE` sets the permissions, `0770` by default. |
| Health check | `/.cap/healthz` answers `OK`. The Docker image checks it every 30 seconds. |
