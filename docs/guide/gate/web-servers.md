---
description: "Use Cap Gate with forward auth from nginx, Caddy, Traefik, Envoy, Kubernetes ingress-nginx and Nginx Proxy Manager, or in front of HAProxy and Apache."
---

# Web servers

With forward auth, your web server keeps serving the site and asks the gate about each request before it continues. The gate never sees your app's traffic, only a short check per request. Use this setup when your web server already routes to several apps, or when you don't want another hop in front of your app.

## Forward auth

Your web server sends requests for `/.cap/` straight to the gate, because the verification page, the widget and its API live there. For every other request it calls `/.cap/check` on the gate first and acts on the answer:

| Status | Meaning | Your server |
| --- | --- | --- |
| 200 | The request may continue. | Serves it as usual. |
| 401 | The visitor needs the verification page. | Redirects to `/.cap/?redir=<the URL they asked for>`. The gate sends them back there after they pass. |
| 403 | The policy blocks the request. | Answers with a 403. |
| 307 | Same as 401, sent when `PUBLIC_URL` is set. | Passes the redirect on. |
| 400 | The path is [ambiguous](./index.md#other-details), or `REDIRECT_DOMAINS` doesn't list the host. | nginx answers with a 500, the others pass the 400 on. |

Your proxy needs to accept encoded slashes for paths such as `/group%2Fproject`. Gate checks both `/group%2Fproject` and `/group/project` against your rules. It leaves the query string out of the path check. Gate rejects ambiguous paths before checking the policy, so those 400 responses have no action or rule headers.

Each policy decision carries `X-Cap-Gate-Action`, which is `ALLOW`, `DENY` or `CHALLENGE`, and `X-Cap-Gate-Rule` with the name of the policy rule that matched, like `everyone`. You can log them or pass them on to your app.

With a redirect, a challenged `fetch`, webhook or API call gets the verification page's HTML instead of a 401. [Allow those paths](./policies.md#custom-policies) before you turn the check on.

If the gate is down, your web server refuses every request instead of skipping the check. nginx answers with a 500.

## Check-only mode

Start the gate with `TARGET` set to a single space. This tells it not to forward traffic anywhere and only answer checks:

```bash
docker run -d --name gate -p 127.0.0.1:8923:8923 \
  -e TARGET=" " \
  -e CAP_GATE_SECRET=<your secret> \
  ghcr.io/tiagozip/cap-gate
```

Generate the secret with `openssl rand -hex 32`. The configs below call the gate `gate:8923` and the app `app`, which works when your web server is a container on the same Docker network. If it runs on the host, use `127.0.0.1:8923` and your app's own address.

Every server config below sends the same headers with the check:

| Header | Value |
| --- | --- |
| `X-Forwarded-Uri` or `X-Original-URI` | The original path and query, so the policy can tell `/robots.txt` from `/checkout` |
| `X-Real-IP` | The visitor's address |
| `X-Forwarded-Host` | The requested host. Set it even when it equals `Host`, or a visitor can send their own. |
| `X-Forwarded-Proto` | `http` or `https` |
| `X-Forwarded-Method` | The original method, for policies that use `method`. With Envoy and ingress-nginx, `method` is always `GET`. |

If a CDN sits in front of your web server, `X-Real-IP` would hold the CDN's address and search engines would get challenged. [Set the CDN's header](./reverse-proxy.md#cdn) on the gate.

## Server configuration

<span id="kubernetes-ingress-nginx"></span>

<Tabs labels="nginx, Caddy, Traefik, Envoy, ingress-nginx, Nginx Proxy Manager, HAProxy and Apache">
<template #nginx>

nginx uses `auth_request` for the check and an `error_page` to turn a 401 into a redirect:

```nginx
server {
  listen 80;
  server_name example.com;
  absolute_redirect off;

  location /.cap/ {
    proxy_pass http://gate:8923;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Method $request_method;
    proxy_set_header X-Forwarded-Uri $request_uri;
    proxy_set_header X-Cap-Inline "";
    auth_request off;
  }

  location @cap {
    return 307 /.cap/?redir=$scheme://$http_host$request_uri;
    auth_request off;
  }

  location / {
    auth_request /.cap/check;
    error_page 401 = @cap;
    proxy_pass http://app;
  }
}
```

`absolute_redirect off` stops nginx from adding its own port to the redirect. For PHP sites served with `fastcgi_pass`, add the same `auth_request` and `error_page` lines to the `location ~ \.php$` block.

</template>
<template #caddy>

Caddy's `forward_auth` directive does the check, and `handle_response` turns a 401 into a redirect:

```caddy
example.com {
  handle /.cap/* {
    reverse_proxy gate:8923
  }
  handle {
    forward_auth gate:8923 {
      uri /.cap/check
      trusted_proxies private_ranges
      header_up X-Real-IP {remote_host}
      header_up X-Forwarded-Method {method}
      @unauthorized status 401
      handle_response @unauthorized {
        redir * /.cap/?redir={uri} 307
      }
    }
    reverse_proxy app:3000
  }
}
```

</template>
<template #traefik>

Traefik can't turn a 401 into a redirect, so the gate sends the redirect itself. Set `PUBLIC_URL` to where the gate is reachable and `REDIRECT_DOMAINS` to the hosts it may send visitors back to:

```yaml
services:
  gate:
    image: ghcr.io/tiagozip/cap-gate
    environment:
      TARGET: " "
      PUBLIC_URL: https://example.com
      REDIRECT_DOMAINS: example.com
      CAP_GATE_SECRET: ${CAP_GATE_SECRET}
    labels:
      traefik.enable: "true"
      traefik.http.routers.cap.rule: Host(`example.com`) && PathPrefix(`/.cap/`)
      traefik.http.routers.cap.priority: "100"
      traefik.http.services.cap.loadbalancer.server.port: "8923"
      traefik.http.middlewares.cap.forwardauth.address: http://gate:8923/.cap/check

  app:
    image: your-app
    labels:
      traefik.enable: "true"
      traefik.http.routers.app.rule: Host(`example.com`)
      traefik.http.routers.app.middlewares: cap@docker
```

A challenged visitor on a host that `REDIRECT_DOMAINS` leaves out gets a 400, so list every host the middleware protects. If several hosts share a single key, like `a.example.com` and `b.example.com`, also set `COOKIE_DOMAIN=example.com` so a pass works on all of them.

For [different capd keys per host](./index.md#multiple-sites), set `PUBLIC_URL=auto`, leave `COOKIE_DOMAIN` and `REDIRECT_DOMAINS` unset and route `/.cap/` to Gate on each configured hostname. Traefik can use the same forward auth middleware for every app. Gate redirects visitors to the verification page on the host they visited.

</template>
<template #envoy>

Envoy's `ext_authz` filter can show the verification page directly, without a redirect. The `X-Cap-Inline: 1` header on each check tells the gate to answer with the page itself. For a page the policy doesn't allow, that answer has status 401 so Envoy denies the request, and `X-Cap-Gate-Status` carries the status the page would have had. Route `/.cap/` to the gate and turn the filter off on that route:

```yaml
http_filters:
  - name: envoy.filters.http.ext_authz
    typed_config:
      "@type": type.googleapis.com/envoy.extensions.filters.http.ext_authz.v3.ExtAuthz
      transport_api_version: V3
      http_service:
        server_uri: { uri: http://gate:8923, cluster: gate, timeout: 3s }
        path_prefix: /.cap/check
        authorization_request:
          headers_to_add:
            - { key: X-Cap-Inline, value: "1" }
          allowed_headers:
            patterns:
              - exact: cookie
              - exact: user-agent
              - exact: accept
              - exact: accept-language
              - exact: x-forwarded-for
              - exact: x-forwarded-proto
              - prefix: sec-
              - prefix: signature
        authorization_response:
          allowed_client_headers:
            patterns:
              - exact: set-cookie
              - exact: content-type
              - exact: cache-control
              - exact: content-security-policy
              - prefix: x-cap-gate-
          allowed_client_headers_on_success:
            patterns:
              - exact: set-cookie
  - name: envoy.filters.http.router
    typed_config:
      "@type": type.googleapis.com/envoy.extensions.filters.http.router.v3.Router

routes:
  - match: { prefix: /.cap/ }
    route: { cluster: gate }
    typed_per_filter_config:
      envoy.filters.http.ext_authz:
        "@type": type.googleapis.com/envoy.extensions.filters.http.ext_authz.v3.ExtAuthzPerRoute
        disabled: true
  - match: { prefix: / }
    route: { cluster: app }
```

The visitor's address comes from `x-forwarded-for`, so set `use_remote_address: true` on the connection manager to have Envoy write it. A policy that reads other headers needs them in `allowed_headers`.

The full file with the clusters and listener is `gate/test/proxies/envoy.yaml` in the repository. Istio uses the same filter, so these settings also work in an `EnvoyFilter` or as an Istio external authorizer.

</template>
<template #ingress-nginx>

ingress-nginx does forward auth through annotations. `auth-url` ends in `$request_uri` because the gate reads the original path from the end of the check URL:

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: app
  annotations:
    nginx.ingress.kubernetes.io/auth-url: http://cap-gate.default.svc.cluster.local:8923/.cap/check$request_uri
    nginx.ingress.kubernetes.io/auth-signin: https://$host/.cap/
    nginx.ingress.kubernetes.io/auth-signin-redirect-param: redir
spec:
  ingressClassName: nginx
  rules:
    - host: example.com
      http:
        paths:
          - { path: /, pathType: Prefix, backend: { service: { name: app, port: { number: 3000 } } } }
```

Add a second Ingress without the annotations that sends `/.cap/` on the same host to the `cap-gate` Service. The full example with the Deployment and Service is `gate/examples/kubernetes/ingress-nginx.yaml`. This setup hasn't been run on a live cluster yet.

</template>
<template #nginx-proxy-manager>

Open the proxy host, go to the **Advanced** tab, and paste this config. `cap-gate` is the gate's container name on the same Docker network as Nginx Proxy Manager.

```nginx
location /.cap/ {
  auth_request off;
  proxy_pass http://cap-gate:8923;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-Host $host;
  proxy_set_header X-Forwarded-Method $request_method;
  proxy_set_header X-Forwarded-Uri $request_uri;
}

location @cap {
  auth_request off;
  return 307 /.cap/?redir=$scheme://$http_host$request_uri;
}

auth_request /.cap/check;
error_page 401 = @cap;
absolute_redirect off;
```

</template>
<template #haproxy-and-apache>

HAProxy and Apache have no built-in forward auth. Put the gate [between them and your app](./reverse-proxy.md#behind-another-proxy) instead. For HAProxy, send traffic to the gate and pass the visitor's address:

```haproxy
frontend web
  bind :80
  option forwardfor
  http-request set-header X-Forwarded-Proto https if { ssl_fc }
  http-request set-header X-Forwarded-Proto http if !{ ssl_fc }
  http-request set-header X-Real-IP %[src]
  http-request del-header X-Forwarded-Host
  default_backend gate

backend gate
  server gate gate:8923
```

</template>
</Tabs>

## Check that it works

Request a page and look at where the answer sends you:

```bash
curl -sI https://example.com/ | grep -i "^HTTP\|^location\|^x-cap-gate-action"
```

With nginx, Caddy, Traefik and ingress-nginx it's a redirect to `/.cap/`. With Envoy, HAProxy and Apache there's no redirect, and the answer has an `x-cap-gate-action: CHALLENGE` header instead. Your app's page means the check isn't running for that path.

Then open the site in a browser to watch it solve and continue to the page you asked for, and go through the [checks before you go live](./index.md#going-live).
