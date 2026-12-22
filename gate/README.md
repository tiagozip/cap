# Cap Gate

Puts a short Cap verification page in front of any website, as a reverse proxy, forward auth for nginx, Caddy and Traefik, or middleware for Express, Hono, Elysia and Bun.

```bash
docker run -d -p 8923:8923 --add-host=host.docker.internal:host-gateway -e TARGET=http://host.docker.internal:3000 -e CAP_GATE_SECRET="$(openssl rand -hex 32)" ghcr.io/tiagozip/cap-gate
```

Docs: https://trycap.dev/guide/gate/

## Tests

```bash
bun test
bun run test:proxies
```

`bun test` runs the unit, server, adapter and Playwright tests. `test:proxies` needs Docker and runs the deployment examples behind real nginx, Caddy, Traefik and Apache containers.
