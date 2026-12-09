---
description: "Configuration for capd, the self-hosted open-source CAPTCHA: environment variables, client IPs behind a proxy, widget files, health checks and the API."
---

# Configuration

Most settings live in the dashboard, under **Instance settings** for the whole server or on each site key's **Settings** page.

## Environment variables

| Variable | What it does |
| --- | --- |
| `ADMIN_KEY` | Dashboard password, at least 12 characters. Required. |
| `VALKEY_URL` | Valkey connection string, `redis://localhost:6379` by default. Redis works too. |
| `VALKEY_TLS_CA` | Path to a CA certificate in PEM format to trust for Valkey over TLS, for a server with a self-signed certificate. Use a `rediss://` URL. `VALKEY_TLS_CERT` and `VALKEY_TLS_KEY` add a client certificate when the server asks for one. |
| `VALKEY_SENTINELS` | Comma-separated Sentinel addresses (`host:port`, port defaults to `26379`). When set, Cap asks the sentinels for the current master and reconnects to the new one after a failover. The host and port in `VALKEY_URL` are ignored; its scheme, credentials and database are still used. |
| `VALKEY_SENTINEL_MASTER` | Master name the sentinels monitor, `mymaster` by default. |
| `VALKEY_SENTINEL_USERNAME`, `VALKEY_SENTINEL_PASSWORD` | Credentials for the sentinels themselves, when they need auth. |
| `CLICKHOUSE_URL` | Stores events in ClickHouse instead of DuckDB, for example `http://cap:password@clickhouse:8123/cap`. Write the password without URL encoding. |
| `ANALYTICS` | Where Cap keeps analytics: `duckdb`, `clickhouse`, `redis` or `off`. `redis` keeps hourly totals in Valkey and `off` stores nothing, see [totals only or no analytics](./index.md#analytics-off). When unset, Cap uses ClickHouse if `CLICKHOUSE_URL` is set and DuckDB otherwise. |
| `WEBHOOK_ALLOW_PRIVATE` | Set to `true` to let webhooks post to private and loopback addresses, like an n8n on your LAN. |
| `DUCKDB_MEMORY_LIMIT`, `DUCKDB_THREADS` | Limits for DuckDB, `256MB` and `2` by default. |
| `CAP_UPDATE_CHECK` | Set to `0` to turn off the [update checks](./update-checks.md). |
| `CAP_SETTINGS_FILE` | Path to a settings file that Cap applies every time it starts, see [settings file](#settings-file). |

## Settings file {#settings-file}

To set up a server without clicking through the dashboard, export a settings file from **Instance settings > Backup > Settings file** on a server you've already set up, mount it into the container and point `CAP_SETTINGS_FILE` at it. Cap applies it every time it starts, before it takes any requests.

```json
{
  "cap": "settings",
  "version": 1,
  "settings": {
    "ratelimit": { "max": 30, "duration": 5000 },
    "cors": { "origins": ["https://example.com"] },
    "headers": { "ipHeader": "CF-Connecting-IP" },
    "analytics": { "retentionDays": 365, "anonymizeDays": 30 }
  }
}
```

The file can hold `ratelimit`, `cors`, `filtering`, `headers`, `analytics`, `assets` and `updateCheck`, with the same fields and limits as the matching `/server/settings/...` API routes. Leave out a section or a field and Cap keeps what the server already has. The file wins on restart, so a change you make in the dashboard to a setting the file lists goes back to the file's value the next time Cap starts.

If the file has a typo or a value out of range, Cap logs which field is wrong and doesn't start. Site keys, API keys, rules and lists aren't part of the file, so create those in the dashboard or through the API.

## Client IPs behind a proxy

Cap rate-limits challenges per client IP, 30 requests per 5 seconds by default. It uses the socket address and ignores forwarding headers unless you pick your proxy under **Instance settings > Visitor location > Your proxy or CDN**. Behind Cloudflare, pick Cloudflare. For `X-Forwarded-For`, Cap reads the last entry, which is the one your proxy added.

With nginx, forward the address like this:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Without a proxy setting, every visitor shares the proxy's rate-limit bucket. Don't expose port 3000 directly once a header is set, or clients can send any IP they like.

## Signing in through a proxy {#proxy-sign-in}

If the dashboard sits behind Authentik, Authelia, oauth2-proxy or another sign-in proxy, Cap can sign in whoever the proxy lets through, so nobody has to log in a second time with `ADMIN_KEY`. Under **Instance settings > Proxy sign-in**, generate a secret, then have your proxy add it as the `X-Cap-Proxy-Secret` header on the requests it has signed in. With Caddy, that's one line in the `reverse_proxy` block behind your forward auth:

```txt
reverse_proxy localhost:3000 {
    header_up X-Cap-Proxy-Secret {env.CAP_PROXY_SECRET}
}
```

With nginx, it's `proxy_set_header X-Cap-Proxy-Secret $cap_proxy_secret;` in the protected location. The widget routes, `/assets/*`, `/<siteKey>/challenge`, `/<siteKey>/redeem`, `/<siteKey>/siteverify` and `/health`, stay outside your sign-in proxy and don't need the header.

**Proxy or admin key** signs you in automatically when the header is there and keeps the admin key sign-in for everyone else. **Proxy only** turns the admin key sign-in off and checks the header on every dashboard request, so someone you remove in your identity provider loses access at once, even with a session token they kept. API keys keep working in both modes. Cap only switches to proxy only when the request that turns it on carries the header, so you can't lock yourself out from the dashboard.

Cap keeps only a hash of the secret, so generate a new one if you lose it. If a broken proxy locks you out anyway, delete the setting with `docker compose exec valkey valkey-cli DEL settings:proxy-auth`, adding your `REDIS_PREFIX` in front of the key if you set one.

## Widget files {#asset-server}

The widget loads its script and WebAssembly from jsDelivr by default. With **Instance settings > Widget files > Serve widget files from this server** on, Cap downloads them into Valkey and serves them under `/assets/`, and each key's **Add Cap to your site** snippet points there. The same section picks the widget and WASM versions.

## IP data

DB-IP and MaxMind lookups download `.mmdb` files into `/usr/src/app/data`. The container runs as UID 1000, so a bind-mounted folder has to be writable by that user:

```bash
mkdir -p ./cap-data && sudo chown 1000:1000 ./cap-data
```

## Health checks

`GET /health` returns `200` when Valkey answers within 2 seconds and `503` otherwise, so use it for readiness. `GET /health/live` returns `200` while the process runs, so use it for liveness and an orchestrator won't restart Cap during a Valkey outage.

## API

Everything the dashboard does is available over a REST API, documented at `/swagger` on your instance. Create a key under **API and MCP** and send it as `Authorization: Bot <api-key>`. **Copy API docs** on the same page copies a Markdown description of every endpoint, which you can paste into an AI agent.

A key can do everything by default. You can make it read-only, limit it to some site keys, or both. A read-only key for one site key is safe to hand to that site's owner for their stats.

### MCP server

capd runs an [MCP](https://modelcontextprotocol.io) server at `/mcp`. It has a tool for each API endpoint, so an agent can do anything you can do in the dashboard, apart from changing proxy sign-in.

Agents sign in with OAuth. The first time one connects, your browser opens a capd page that asks you to allow it. You choose full or read-only access, and all site keys or only some. Approved agents show up under **API and MCP > Connected apps**, where you can disconnect them. The page also has the setup for Claude Code, Codex, Cursor and VS Code. For Claude Code:

```bash
claude mcp add --transport http capd https://cap.example.com/mcp
```

For Codex:

```bash
codex mcp add capd --url https://cap.example.com/mcp
```

An agent that can't do OAuth can send an API key instead, as `Authorization: Bearer <api-key>`. It then gets the same access as the key.
