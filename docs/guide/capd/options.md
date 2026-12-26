---
description: "Reference for capd's environment variables, settings file, proxy setup, proxy sign-in, widget files, health checks, REST API and MCP server."
---

# Configuration

You configure most of capd in the dashboard, under **Instance settings** for the whole server or on each site key's **Key settings** page. Everything else is set with environment variables or needs some setup on your side.

## Environment variables

capd reads these from the container's environment. With the compose files, put them in `.env` next to `docker-compose.yml`.

| Variable | Default | What it does |
| --- | --- | --- |
| `ADMIN_KEY` | None, required | Dashboard password, at least 12 characters. To [change it](./index.md#change-the-admin-key), put the old one in `ADMIN_KEY_PREVIOUS` for one restart. |
| `VALKEY_URL` | `redis://localhost:6379` | Valkey or Redis connection string. For TLS, use `rediss://` with `VALKEY_TLS_CA`, `VALKEY_TLS_CERT` and `VALKEY_TLS_KEY` as needed. `REDIS_PREFIX` prefixes every key, for sharing a database. |
| `VALKEY_SENTINELS` | Empty | Sentinel addresses such as `sentinel-1:26379,sentinel-2:26379`. capd asks them for the current master and connects to it, keeping the credentials, database and TLS settings from `VALKEY_URL`, and asks again after a failover. Set `VALKEY_SENTINEL_MASTER` if the master isn't named `mymaster`, and `VALKEY_SENTINEL_USERNAME` and `VALKEY_SENTINEL_PASSWORD` if the sentinels need a login. |
| `CLICKHOUSE_URL` | Empty | ClickHouse URL such as `http://cap:password@clickhouse:8123/cap`, for [analytics](./index.md#analytics-storage) shared between containers. Without it capd uses DuckDB. `ANALYTICS=redis` keeps only hourly totals and `ANALYTICS=off` keeps nothing. |
| `DATA_DIR` | `/usr/src/app/data` in Docker | Folder for the DuckDB file and the IP databases. |
| `PORT` | `3000` | Port capd listens on. |
| `SERVER_HOSTNAME` | `0.0.0.0` | Address capd listens on. |
| `CAP_SETTINGS_FILE` | Empty | Path to a [settings file](#settings-file) that capd applies on every start. |
| `CAP_UPDATE_CHECK` | On | Set to `0` to turn off [update checks](#update-checks) and crash reports. |

The compose files also read `CAP_IMAGE`, which defaults to `tiago2/cap:4`, and `CAP_PORT`, the host port.

Older variables such as `WEBHOOK_ALLOW_PRIVATE`, `WEB_BOT_AUTH_HOSTS`, `DUCKDB_MEMORY_LIMIT` and `DUCKDB_THREADS` moved to **Instance settings**. capd copies them there on the first start and ignores them after that.

## Settings file {#settings-file}

A settings file sets up a server's instance settings without the dashboard, for example under configuration management. It doesn't hold site keys, API keys, rules, lists or secrets. Export one from **Instance settings > Backup > Settings file** on a server you've set up, mount it into the container and set `CAP_SETTINGS_FILE` to its path. Fields you leave out keep their current value, listed fields go back to the file's value on every restart, and capd won't start if a field is invalid.

## Client IPs behind a proxy

capd rate-limits challenges per client IP, 30 requests per 5 seconds by default, and ignores forwarding headers until you pick one. Behind a proxy, choose **Cloudflare**, **Vercel** or **Nginx** under **Instance settings > Visitor location > Your proxy or CDN**, or click **Edit header names** to enter your own.

| Preset | IP header | Country header | Network header |
| --- | --- | --- | --- |
| Cloudflare | `CF-Connecting-IP` | `CF-IPCountry` | `CF-IPOrg` |
| Vercel | `X-Forwarded-For` | `X-Vercel-IP-Country` | None |
| Nginx | `X-Real-IP` | `X-GeoIP2-Country` | `X-GeoIP2-Org` |

capd reads the last entry of a list header such as `X-Forwarded-For`. For the **Nginx** preset, forward the address like this:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_set_header X-Real-IP $remote_addr;
}
```

::: warning
Once a header is set, don't expose port 3000 directly, or anyone can send any IP they like in that header.
:::

## Proxy sign-in {#proxy-sign-in}

capd can sign in whoever Authentik, Authelia, oauth2-proxy or another sign-in proxy lets through. Under **Instance settings > Proxy sign-in**, click **Generate secret** and copy it, since capd shows it only once. Have your proxy send it as `X-Cap-Proxy-Secret`, or another **Header name** you set there, then set **Proxy sign-in** to **Proxy or admin key** or **Proxy only** and save.

::: code-group

```txt [Caddy]
reverse_proxy localhost:3000 {
    header_up X-Cap-Proxy-Secret {env.CAP_PROXY_SECRET}
}
```

```nginx [nginx]
location / {
    proxy_pass http://localhost:3000;
    proxy_set_header X-Cap-Proxy-Secret $cap_proxy_secret;
}
```

:::

Keep `/assets/*`, `/<siteKey>/challenge`, `/<siteKey>/redeem`, `/<siteKey>/siteverify` and `/health` outside your sign-in proxy. **Proxy only** turns off the admin key login, while API keys work in both modes. If a broken proxy locks you out, delete the setting from Valkey, with your `REDIS_PREFIX` in front of the key if you set one:

```bash
docker compose exec valkey valkey-cli DEL settings:proxy-auth
```

After 10 wrong admin keys from one IP in 10 minutes, that IP can try once a second. After 100 from all IPs in 10 minutes, IPs that haven't signed in during the last 30 days can try once every 10 seconds, and `/auth` always allows 200 requests per 20 seconds per IP.

## Widget files {#asset-server}

The widget loads its script, WebAssembly and pako fallback from jsDelivr unless you turn on **Instance settings > Widget files > Serve widget files from this server**, which serves the versions you pick there, plus `pako_inflate.min.js` at `/assets/pako_inflate.min.js`, and points each key's snippet at them (including `CAP_PAKO_URL`).

## IP databases

The DB-IP and MaxMind options download into `/usr/src/app/data`, and the container runs as UID 1000, so a bind-mounted folder has to be writable by that user:

```bash
mkdir -p ./cap-data && sudo chown 1000:1000 ./cap-data
```

## Health checks

Use `GET /health` for readiness, since it returns `503` when Valkey doesn't answer within 2 seconds, and `GET /health/live` for liveness, so an orchestrator doesn't restart capd during a Valkey outage.

## REST API {#api}

Everything the dashboard does is available under `/server`. Create a key under **API and MCP**, send it as `Authorization: Bot <api-key>`, and find the reference at `/swagger` or as Markdown at `/server/docs`. A key can be read-only, limited to some projects or limited to some site keys, and a key limited to site keys can't reach the project's accounts, review, clusters or blocks.

### MCP server

capd runs an [MCP](https://modelcontextprotocol.io) server at `/mcp` that does everything the dashboard does except change proxy sign-in, change the login background or download CSV exports. It accepts 60 requests per 10 seconds from each IP.

| Area | Tools |
| --- | --- |
| Site keys | `list_site_keys`, `get_site_key` |
| Events and profiles | `search_events`, `get_event`, `lookup_profile`, `get_insights` |
| Blocks | `block`, `list_blocks` |
| Rules | `get_rules`, `set_rules` |
| Queries | `query_events`, `act_on_query` |
| Every other endpoint | `search_operations`, `run_operation` |
| Feedback to Cap | `send_feedback` |

Agents sign in with OAuth, choosing full or read-only access and which projects on a capd page the first time they connect. **API and MCP** has setup steps for Claude Code, Codex, Cursor and VS Code:

::: code-group

```bash [Claude Code]
claude mcp add --transport http capd https://cap.example.com/mcp
```

```bash [Codex]
codex mcp add capd --url https://cap.example.com/mcp
```

:::

An agent without OAuth can send an API key as `Authorization: Bearer <api-key>`. To limit an agent to one project, connect it to the URL under **Connect an agent** in that project's settings. **API and MCP > Connected apps** lists approved agents, whose access expires after 90 days without use.

`send_feedback` lets agents report bugs and ideas to Cap's maintainers. It sends what the agent wrote, the capd version, the MCP client's name and the anonymous install ID to `updates.trycap.dev` right away, separately from update checks.

Destructive and secret-related operations need `confirm: true`, and read-only agents can't change data. `query_events` takes a JSON query with `where`, `select`, `groupBy` and a required time range, and also runs at `POST /server/keys/<site key>/query`. It returns 10,000 rows per page, stops after 15 seconds and refuses queries that are too expensive. `act_on_query` blocks, challenges, allows, unblocks, lists, marks or erases up to 10,000 of the targets a query matches, or 1,000 for `erase`, and runs at `POST /server/keys/<site key>/act`. Its first call returns a plan that the agent can apply once within 5 minutes after you agree, and the agent can undo it.

#### Resources and prompts {#resources-and-prompts}

Resources hold each key's event schema, signal catalog and rules, plus the rule catalog, `llms.txt` and the API reference. The prompts are `investigate_account`, `find_attack`, `find_rings`, `draft_rule` and `triage_review`.

## Update checks

capd checks `updates.trycap.dev` once a day for new versions and security advisories and sends anonymous usage counts and scrubbed crash reports with it. You can see the exact report or turn it off under **Instance settings > About > Updates**.

