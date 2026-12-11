---
description: "Reference for capd's environment variables, settings file, proxy setup, proxy sign-in, widget files, health checks, REST API and MCP server."
---

# Configuration

You configure most of capd in the dashboard, under **Instance settings** for the whole server or on each site key's **Key settings** page. Everything else is set with environment variables or needs some setup on your side.

## Environment variables

capd reads these from the container's environment. With the compose files, put them in `.env` next to `docker-compose.yml`.

| Variable | Default | What it does |
| --- | --- | --- |
| `ADMIN_KEY` | None, required | Dashboard password, at least 12 characters. capd warns when it's shorter than 32. You can [change it later](./index.md#change-the-admin-key) without losing stored secrets. |
| `ADMIN_KEY_PREVIOUS` | Empty | Old admin keys, separated by commas, while you change `ADMIN_KEY`. |
| `VALKEY_URL` | `redis://localhost:6379` | Valkey connection string. Both compose files set it to `redis://valkey:6379`. Redis works too, and `REDIS_URL` is an alias. |
| `VALKEY_TLS_CA` | Empty | PEM CA certificate to trust for Valkey over TLS. Use a `rediss://` URL with it. |
| `VALKEY_TLS_CERT`, `VALKEY_TLS_KEY` | Empty | Client certificate and key, for a Valkey server that asks for one. |
| `REDIS_PREFIX` | Empty | Prefix for every Valkey key, for sharing one Valkey database with other apps. |
| `ANALYTICS` | `duckdb`, or `clickhouse` when `CLICKHOUSE_URL` is set | Where capd keeps [analytics](./index.md#analytics-storage): `duckdb`, `clickhouse`, `redis` or `off`. |
| `CLICKHOUSE_URL` | Empty | ClickHouse URL, for example `http://cap:password@clickhouse:8123/cap`. Write the password without URL encoding. The user defaults to `default` and the database to `cap`. |
| `DUCKDB_MEMORY_LIMIT` | `256MB` | Memory limit for DuckDB. |
| `DUCKDB_THREADS` | `2` | Threads for DuckDB. |
| `DATA_DIR` | `/usr/src/app/data` in Docker | Folder for the DuckDB file and the downloaded IP databases. |
| `DUCKDB_PATH` | `<DATA_DIR>/events.duckdb` | Path of the DuckDB file. |
| `SERVER_PORT` | `3000` | Port capd listens on inside the container. |
| `SERVER_HOSTNAME` | `0.0.0.0` | Address capd listens on. |
| `WEB_BOT_AUTH_HOSTS` | Empty | Hostnames visitors reach capd on, separated by commas. capd only accepts AI agent signatures made for one of them. When it's empty, capd uses every hostname an admin has signed in to the dashboard on. Set it when the dashboard and the widget use different hostnames. |
| `WEBHOOK_ALLOW_PRIVATE` | `false` | Lets webhooks and feeds reach loopback, private and link-local addresses, such as an n8n on your LAN. |
| `CAP_SETTINGS_FILE` | Empty | Path to a [settings file](#settings-file) that capd applies every time it starts. |
| `CAP_UPDATE_CHECK` | On | Set to `0`, `false`, `off` or `no` to turn off [update checks](#update-checks). |
| `CAP_UPDATE_CHECK_URL` | `https://updates.trycap.dev/v1/ping` | Where update checks are sent. |
| `CAP_ERROR_REPORTS` | On | Set to `0`, `false`, `off` or `no` to turn off [crash reports](#crash-reports). |
| `CAP_ERROR_REPORTS_URL` | `https://updates.trycap.dev/v1/errors` | Where crash reports are sent. |

The compose files read two more variables that capd itself doesn't use:

| Variable | Default | What it does |
| --- | --- | --- |
| `CAP_IMAGE` | `tiago2/cap:4` | The capd image to run. Pin a version such as `tiago2/cap:4.0.20` for predictable upgrades. |
| `CAP_PORT` | `3000` | The host port capd is published on. |

`ENABLE_ASSETS_SERVER`, `WIDGET_VERSION` and `WASM_VERSION` are deprecated. capd copies them into **Widget files** once if that section hasn't been saved yet, and ignores them after that.

## Settings file {#settings-file}

A settings file sets up a server without clicking through the dashboard, for example when you deploy capd with configuration management or run several identical servers. It holds instance settings only, not site keys, API keys, rules, lists or secrets.

1. On a server you've already set up, go to **Instance settings > Backup** and click **Export** next to **Settings file**.
2. Mount the file into the container.
3. Set `CAP_SETTINGS_FILE` to its path inside the container.

A field you leave out keeps the server's current value. A field the file lists goes back to the file's value on every restart, even if you changed it in the dashboard. If a field is wrong or out of range, capd logs which one and doesn't start.

## Client IPs behind a proxy

capd rate-limits challenges per client IP, by default 30 requests per 5 seconds, with IPv6 addresses sharing a limit per /64. Rules, locations and the Events page use the IP too.

By default capd uses the connection's address and ignores forwarding headers. Behind a proxy, that address is your proxy's, so tell capd which header carries the visitor's IP:

1. Go to **Instance settings > Visitor location**.
2. Under **Your proxy or CDN**, pick **Cloudflare**, **Vercel** or **Nginx**.
3. If your proxy uses other header names, click **Edit header names** and enter them.

| Preset | IP header | Country header | Network header |
| --- | --- | --- | --- |
| Cloudflare | `CF-Connecting-IP` | `CF-IPCountry` | `CF-IPOrg` |
| Vercel | `X-Forwarded-For` | `X-Vercel-IP-Country` | None |
| Nginx | `X-Real-IP` | `X-GeoIP2-Country` | `X-GeoIP2-Org` |

When a header holds a list, such as `X-Forwarded-For`, capd reads the last entry. With nginx and the **Nginx** preset, forward the address like this:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_set_header X-Real-IP $remote_addr;
}
```

::: warning
Once a header is set, don't expose port 3000 directly. Anyone who can reach capd without going through your proxy can send any IP they like in that header.
:::

## Proxy sign-in {#proxy-sign-in}

If the dashboard sits behind Authentik, Authelia, oauth2-proxy or another sign-in proxy, capd can sign in whoever the proxy lets through, with no second login.

1. Go to **Instance settings > Proxy sign-in** and click **Generate secret**. Copy it, because capd only shows it once.
2. Have your proxy send the secret as the `X-Cap-Proxy-Secret` header on requests it has signed in. You can pick another **Header name** on the same page.
3. Set **Proxy sign-in** to **Proxy or admin key** or **Proxy only**, and save.

Add the header in the block behind your forward auth:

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

Keep `/assets/*`, `/<siteKey>/challenge`, `/<siteKey>/redeem`, `/<siteKey>/siteverify` and `/health` outside your sign-in proxy.

| Mode | Without the header |
| --- | --- |
| **Proxy or admin key** | The admin key login still works. |
| **Proxy only** | The admin key login is off, and every dashboard request needs the header. Someone you remove in your identity provider loses access at once. |

API keys work in both modes. capd only switches to **Proxy only** from a request that carries the header, so you can't lock yourself out from the dashboard. If a broken proxy locks you out anyway, delete the setting from Valkey, with your `REDIS_PREFIX` in front of the key if you set one:

```bash
docker compose exec valkey valkey-cli DEL settings:proxy-auth
```

### Login limits

These apply with or without proxy sign-in:

| Trigger | Limit |
| --- | --- |
| 10 wrong admin keys from one IP in 10 minutes | That IP can try once a second |
| 100 wrong admin keys from all IPs in 10 minutes | IPs that haven't signed in during the last 30 days can try once every 10 seconds |
| Any `/auth` request | 200 per 20 seconds per IP |

## Widget files {#asset-server}

The widget loads its script and WebAssembly from jsDelivr by default. With **Instance settings > Widget files > Serve widget files from this server** on, capd serves them under `/assets/` and each key's **Add Cap to your site** snippet points there. You pick the widget and WASM versions in the same section.

## IP databases

The DB-IP and MaxMind options under **Instance settings > Visitor location** download `.mmdb` files into `/usr/src/app/data`. The container runs as UID 1000, so a bind-mounted host folder has to be writable by that user:

```bash
mkdir -p ./cap-data && sudo chown 1000:1000 ./cap-data
```

## Health checks

| Endpoint | Returns | Use it for |
| --- | --- | --- |
| `GET /health` | `200` when Valkey answers within 2 seconds, `503` otherwise | Readiness |
| `GET /health/live` | `200` while the process runs | Liveness, so an orchestrator doesn't restart capd during a Valkey outage |

## REST API {#api}

Everything the dashboard does is available over a REST API under `/server`. Create a key under **API and MCP** and send it as `Authorization: Bot <api-key>`. Your instance documents the API at `/swagger`, and `/server/docs` returns the same reference as Markdown.

A new API key can do everything. You can make it read-only, limit it to some projects, or both:

| Key limit | What it can reach |
| --- | --- |
| One or more projects | Every site key in them, including keys added later |
| Read-only and one project | That project's stats, without changing anything |
| Some of a project's site keys | Those keys, but not the project's accounts, review, clusters or blocks |

Keys created before projects existed keep the site keys they were limited to.

### MCP server

capd runs an [MCP](https://modelcontextprotocol.io) server at `/mcp`. An agent can do everything you can do in the dashboard except change proxy sign-in, change the login background or download CSV exports. It accepts 60 requests per 10 seconds from each IP.

| Area | Tools |
| --- | --- |
| Site keys | `list_site_keys`, `get_site_key` |
| Events and profiles | `search_events`, `get_event`, `lookup_profile`, `get_insights` |
| Blocks | `block`, `list_blocks` |
| Rules | `get_rules`, `set_rules` |
| Queries | `query_events`, `act_on_query` |
| Every other endpoint | `search_operations`, `run_operation` |

Operations that delete data, read or rotate a secret, create an API key, replace saved views, or change which real users get codes or blocks need `confirm: true`. A `block` call with a filter needs a dry run first. Agents with read-only access don't see `block` or `set_rules`, and `run_operation` refuses anything that changes data.

#### Agent connections

Agents sign in with OAuth. The first time one connects, your browser opens a capd page where you choose full or read-only access, and all projects or only some. **API and MCP** has setup steps for Claude Code, Codex, Cursor and VS Code:

::: code-group

```bash [Claude Code]
claude mcp add --transport http capd https://cap.example.com/mcp
```

```bash [Codex]
codex mcp add capd --url https://cap.example.com/mcp
```

:::

An agent that can't do OAuth can send an API key as `Authorization: Bearer <api-key>` and gets the same access as the key.

To give an agent one project, connect it to the URL under **Connect an agent** in that project's settings, `https://cap.example.com/mcp?project=<project id>`. Through that URL the agent only sees that project, whatever else its sign-in or API key allows.

**API and MCP > Connected apps** lists approved agents. Access expires after 90 days without use.

#### Event queries

`query_events` answers questions the dashboard has no chart for. The agent sends JSON, never SQL, with a `where` filter like Explore's, `select` fields or aggregates, `groupBy` and a time range. The same query runs over HTTP at `POST /server/keys/<site key>/query`, and read-only keys can call it.

| Limit | Value |
| --- | --- |
| Time range | Required, and clipped to event retention |
| Rows per page | 10,000, with a `next` cursor for more |
| Run time | 15 seconds |
| Cost | capd refuses queries that are too expensive, such as grouping a year of events by IP, and says what to narrow |

#### Query actions

`act_on_query` blocks, challenges, allows, unblocks, lists, marks or erases the users, devices or IPs a query matches. The first call only returns a plan with the match counts and a sample, and the agent applies it after you agree. The approval is good once, for 5 minutes.

One call changes up to 10,000 targets, or 1,000 for `erase`. It shows up as one audit log entry, and the agent can undo it. Read-only access gets plans but can't apply them. Over HTTP, the route is `POST /server/keys/<site key>/act`.

#### Resources and prompts {#resources-and-prompts}

Resources hold the event schema, signal catalog and rules for each key, the rule catalog, `llms.txt` and the API reference. Prompts start common jobs: `investigate_account`, `find_attack`, `find_rings`, `draft_rule` and `triage_review`.

## Update checks

capd checks `updates.trycap.dev` for new versions of capd and for security advisories that affect the version you run. When there's a new version or an advisory, the dashboard shows a notice in the sidebar above **Instance settings**. Each check also sends the anonymous usage numbers listed below.

### Report contents

To see the exact report your server sends, go to **Instance settings > About**, click **Manage** next to **Updates** and open **See what's sent**. A report looks like this:

```json
{
  "id": "bpkuc8lx",
  "version": "4.0.19",
  "runtime": "bun",
  "keys": 1,
  "solves": 1000,
  "memory": 128,
  "vars": "AQBB"
}
```

The fields are:

| Field | What it holds |
| --- | --- |
| `id` | A random 8-character ID that capd generates once and keeps. |
| `version` | The capd version you run. |
| `runtime` | `bun` for the Docker image, or `workerd` with a version ID on Cloudflare Workers. |
| `keys` | The number of site keys, rounded down to a power of 10. |
| `solves` | Solves across all site keys in the last 24 hours, rounded down to a power of 10. |
| `memory` | The process's memory use in MB, rounded down to a power of 2. It's `null` on Workers. |
| `vars` | Whether capd runs in Docker, which analytics storage it uses, and which of 14 features are in use, such as rules, webhooks, proxy sign-in or the MCP server. |

capd never sends IP addresses, hostnames, site keys, key names, secrets, settings values or anything about your visitors. The update server doesn't store the address the report came from.

### Crash reports

When capd hits an unexpected error, such as a failed rule evaluation or a request that ends in a 500, it queues a crash report and sends it with the next hourly check. Each report holds the error type, the error message with strings, numbers, paths, URLs and emails replaced by placeholders, the capd source files and line numbers in the stack trace, how many times it happened, and an `od` that groups repeats of the same error. Stack frames outside capd's `src` folder keep only the package name, so your file paths never leave the server. capd queues at most 25 different errors at a time.

```json
{
  "od": "5821ff595485920f",
  "name": "TypeError",
  "code": null,
  "where": "rules",
  "message": "undefined is not an object (evaluating <str>)",
  "frames": [{ "fn": "evaluate", "file": "policy/rules.js", "line": 120 }],
  "count": 3
}
```

To stop sending them, turn off **Send crash reports** in the same dialog or set `CAP_ERROR_REPORTS=0`. Turning off update checks also turns off crash reports.

### Check frequency

capd checks once a day by default, and right after you update it. **How often** in the same dialog changes this to every 4 days, once a week or once a month.

In the same dialog you can hide the notices from the sidebar or also send them to a [server webhook](./webhooks.md).

### Opt-out

To turn update checks off, set **How often** to **Never** and confirm, or set this environment variable:

```dotenv
CAP_UPDATE_CHECK=0
```

`false`, `off` and `no` also work. Either way, capd stops sending reports and the dashboard stops showing update and security notices. The environment variable also locks the setting in the dashboard.
