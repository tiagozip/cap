---
description: "Reference for capd's environment variables, settings file, proxy setup, proxy sign-in, widget files, health checks, REST API and MCP server."
---

# Configuration

Almost everything in capd is a setting in the dashboard, and where you find it tells you what it applies to:

| Applies to | Where |
| --- | --- |
| The whole server | **Instance settings** |
| Every key in a project | **Project settings** |
| One site key | The key's **Key settings** and **Protection** pages |

A project groups the site keys of one site or app. Its keys share their users, account checks, account rules, lists and blocks.

Environment variables cover what capd needs before it can start, such as the admin key and the database address.

| To change this | Go to |
| --- | --- |
| Admin key, Valkey, port, where analytics are stored | [Environment variables](#environment-variables) |
| Challenges per visitor, allowed websites, blocked clients | **Instance settings > Captcha** |
| How capd reads a visitor's IP address, country and network | **Instance settings > Data**, with [client IPs behind a proxy](#client-ips-behind-a-proxy) and [IP databases](#ip-databases) |
| Event retention, stored IP addresses, DuckDB memory and threads | **Instance settings > Data > Event storage**, with [event retention](./index.md#retention) |
| Webhooks and feeds to private addresses | **Instance settings > General** |
| Hostnames for signed AI agents | **Instance settings > Captcha** |
| VPN and datacenter ranges, the temporary email list | **Instance settings > Data** |
| Serving the widget from your own server | [Widget files](#asset-server) |
| Dashboard sign-in through Authentik, Authelia or oauth2-proxy | [Proxy sign-in](#proxy-sign-in) |
| API keys and AI agents | [REST API](#api) and [MCP server](#mcp-server) |
| Update checks and crash reports | [Update checks](#update-checks) |
| Instance settings from a file, applied on every start | [Settings file](#settings-file) |

## Environment variables

With the compose files, put these in `.env` next to `docker-compose.yml` and run `docker compose up -d` to apply them. `ADMIN_KEY` is the only one you have to set.

### Server {#server-variables}

| Variable | Default | What it does |
| --- | --- | --- |
| `ADMIN_KEY` | None, required | Dashboard password, at least 12 characters. |
| `ADMIN_KEY_PREVIOUS` | Empty | The old admin key, for one start after you [change it](./index.md#change-the-admin-key). Separate several with commas. |
| `PORT` | `3000` | Port capd listens on. With the compose files, change `CAP_PORT` instead. |
| `SERVER_HOSTNAME` | `0.0.0.0` | Address capd listens on. |
| `DATA_DIR` | `/usr/src/app/data` in Docker | Folder for the DuckDB file and the IP databases. |
| `CAP_SETTINGS_FILE` | Empty | Path to a [settings file](#settings-file) that capd applies on every start. |
| `CAP_UPDATE_CHECK` | On | `0`, `false`, `off` or `no` turns off [update checks](#update-checks) and crash reports. |
| `CAP_ERROR_REPORTS` | On | `0`, `false`, `off` or `no` turns off crash reports and leaves update checks on. |

### Valkey {#valkey-variables}

| Variable | Default | What it does |
| --- | --- | --- |
| `VALKEY_URL` | `redis://localhost:6379` | Valkey or Redis connection string, with `rediss://` for TLS. `REDIS_URL` works too. |
| `REDIS_PREFIX` | Empty | Text capd puts in front of every key, for sharing a database with something else. |
| `VALKEY_TLS_CA` | Empty | Path to the CA certificate in PEM format, for a self-signed server. |
| `VALKEY_TLS_CERT`, `VALKEY_TLS_KEY` | Empty | Paths to a client certificate and its key, when the server asks for one. |
| `VALKEY_SENTINELS` | Empty | Sentinel addresses such as `sentinel-1:26379,sentinel-2:26379`. capd asks them for the current master, and again after a failover. The credentials, database and TLS settings still come from `VALKEY_URL`. |
| `VALKEY_SENTINEL_MASTER` | `mymaster` | Name of the master the sentinels watch. |
| `VALKEY_SENTINEL_USERNAME`, `VALKEY_SENTINEL_PASSWORD` | Empty | Login for the sentinels, if they need one. |

The compose files set `VALKEY_URL` themselves, and that value wins over `.env`. To use your own Valkey, change the `VALKEY_URL` line under `environment` in `docker-compose.yml`.

### Analytics {#analytics-variables}

| Variable | Default | What it does |
| --- | --- | --- |
| `ANALYTICS` | `clickhouse` if `CLICKHOUSE_URL` is set, otherwise `duckdb` | [Where events go](./index.md#analytics-storage). `redis` keeps only hourly totals and `off` keeps nothing. |
| `CLICKHOUSE_URL` | Empty | ClickHouse address such as `http://cap:password@clickhouse:8123/cap`, with the password written without URL encoding. The ClickHouse compose file sets it for you. |
| `MCP_ADMIN_IDS` | Empty | [Agent permissions](#agent-permissions) for instance administration |
| `MCP_CLICKHOUSE_READ_IDS`, `MCP_CLICKHOUSE_WRITE_IDS` | Empty | Connection IDs allowed to [run SQL](#clickhouse-sql) |
| `MCP_CLICKHOUSE_READ_URL`, `MCP_CLICKHOUSE_WRITE_URL` | Empty | Separate ClickHouse credentials for each SQL tool |

### Compose files only {#compose-variables}

Docker Compose reads these two, and capd doesn't.

| Variable | Default | What it does |
| --- | --- | --- |
| `CAP_PORT` | `3000` | Port on the host. |
| `CAP_IMAGE` | `tiago2/cap:4` | Image to run. |

### Older variables {#older-variables}

These still work the first time capd starts with them. It copies the value into the dashboard, logs a reminder to remove the variable and ignores it from then on.

| Variable | Now under Instance settings |
| --- | --- |
| `CORS_ORIGIN` | **Captcha > Only allow my websites** |
| `RATELIMIT_IP_HEADER` | **Data > Your proxy or CDN** |
| `WEBHOOK_ALLOW_PRIVATE` | **Webhooks > Let webhooks and feeds reach private addresses** |
| `WEB_BOT_AUTH_HOSTS` | **Captcha > Extra hostnames for signed AI agents** |
| `ENABLE_ASSETS_SERVER`, `WIDGET_VERSION`, `WASM_VERSION` | **Captcha > Widget files** |
| `DUCKDB_MEMORY_LIMIT`, `DUCKDB_THREADS` | **Data > Event storage > DuckDB memory** and **DuckDB threads** |

`SERVER_PORT` is the old name of `PORT` and still works.

## Settings file {#settings-file}

A settings file sets up a server's instance settings without the dashboard, for example under configuration management. It doesn't hold site keys, API keys, rules, lists or secrets. Export one from **Instance settings > General > Export settings** on a server you've set up, or write it by hand with only the fields you want to fix:

```json
{
  "cap": "settings",
  "version": 1,
  "settings": {
    "ratelimit": { "max": 60, "duration": 5000 },
    "headers": { "ipHeader": "CF-Connecting-IP" },
    "analytics": { "retentionDays": 90 }
  }
}
```

Mount it into the container and point `CAP_SETTINGS_FILE` at it. In `docker-compose.yml`, that's two additions to the `cap` service:

```yaml
services:
  cap:
    environment:
      CAP_SETTINGS_FILE: /etc/cap/settings.json
    volumes:
      - ./settings.json:/etc/cap/settings.json:ro
```

capd logs `Applied /etc/cap/settings.json` when it starts. Fields you leave out keep their current value, listed fields go back to the file's value on every restart, and capd won't start if a field is invalid.

| Field | Default | Allowed values |
| --- | --- | --- |
| `ratelimit.max` | `30` | Challenges per IP in each window, 1 to 10,000 |
| `ratelimit.duration` | `5000` | Window in milliseconds, 1,000 to 3,600,000 |
| `cors.origins` | `null` | List of websites that may use your keys, or `null` for any |
| `filtering.blockNonBrowserUA` | `false` | `true` blocks curl, scripts and other non-browsers |
| `filtering.requiredHeaders` | `[]` | Header names a request has to carry |
| `headers.ipHeader`, `headers.countryHeader`, `headers.asnHeader` | Empty | [Header names](#client-ips-behind-a-proxy) your proxy sets |
| `analytics.retentionDays` | `0` | Days to keep events, up to 3,650, or `0` for forever |
| `analytics.anonymizeDays` | `60` | Days until stored IP addresses are shortened, up to 3,650, or `0` for never |
| `analytics.ipMode` | `full` | `full`, `truncate` or `none` |
| `analytics.logChallenges` | `true` | `false` stops recording every challenge shown |
| `assets.enabled` | `false` | `true` serves [widget files](#asset-server) from capd |
| `assets.autoUpdate` | `true`, or `false` when the file names a version | `false` keeps the widget files on their current versions |
| `assets.widget`, `assets.wasm` | The versions capd was built with | Version numbers such as `0.1.69` |
| `updateCheck.enabled`, `updateCheck.sidebar`, `updateCheck.errorReports` | `true` | `false` turns off update checks, their sidebar notices or crash reports |
| `updateCheck.interval` | `daily` | `daily`, `4d`, `weekly` or `monthly` |
| `server.webhookAllowPrivate` | `false` | `true` lets webhooks and feeds reach private addresses |
| `server.webBotAuthHosts` | `[]` | Up to 50 hostnames for signed AI agents |
| `server.duckdbMemoryLimit` | `256MB` | A size such as `512MB` or `1GB` |
| `server.duckdbThreads` | `2` | 1 to 64 |
| `server.disposableUpdates` | `true` | `false` stops the downloads of [temporary email domains](./account-rules.md#disposable-email-domains) |
| `server.disposableHours` | `168` | Hours between those downloads, 1 to 8760 |
| `server.disposableUrl` | Empty | Address of your own list, a text file with one domain per line |
| `server.ipListUpdates` | `true` | `false` stops the downloads of [VPN, datacenter and Tor lists](./account-signals.md#ip-types) |
| `server.ipListHours` | `24` | Hours between those downloads, 1 to 8760 |
| `server.vpnListUrl`, `server.datacenterListUrl`, `server.torListUrl` | Empty | Addresses of your own lists, text files with one IP address or range per line |
| `server.auditDays` | `90` | Days to keep the [audit log](./users.md#sign-in-history), up to 3650. `0` keeps it forever |
| `server.eventMap` | `true` | `false` hides the [map on events](#event-map) and stops its requests |
| `server.eventMapUrl` | Empty | Address of the MapLibre style for that map. Empty uses OpenFreeMap |
| `proxyAuth.mode` | `off` | `off`, `allow` or `require` for [proxy sign-in](#proxy-sign-in), which stays off until the server has a proxy secret |
| `proxyAuth.header` | `X-Cap-Proxy-Secret` | Name of the header that carries the proxy secret |
| `proxyAuth.emailHeader` | Empty | Name of the header with the person's email, needed when [people have users](./users.md) |
| `loginBackground.mode` | `default` | `default`, `color` or `flag` for the sign-in page. A background image isn't in the file |
| `loginBackground.color` | Empty | A color such as `#1d3b5a` |
| `loginBackground.flag` | Empty | A pride flag such as `rainbow`, `progress` or `transgender` |

## Client IPs behind a proxy {#client-ips-behind-a-proxy}

capd rate-limits challenges per client IP, 30 requests per 5 seconds by default, and ignores forwarding headers until you pick one. Behind a proxy, choose **Cloudflare**, **Vercel** or **Nginx** under **Instance settings > Data > Your proxy or CDN**, or click **Edit header names** to enter your own.

| Preset | IP header | Country header | Network header |
| --- | --- | --- | --- |
| Cloudflare | `CF-Connecting-IP` | `CF-IPCountry` | `CF-IPOrg` |
| Vercel | `X-Forwarded-For` | `X-Vercel-IP-Country` | None |
| Nginx | `X-Real-IP` | `X-GeoIP2-Country` | `X-GeoIP2-Org` |

capd reads the last entry of a list header such as `X-Forwarded-For` and ignores a port after the address. For the **Nginx** preset, forward the address like this:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_set_header X-Real-IP $remote_addr;
}
```

::: warning
Once a header is set, don't expose port 3000 directly, or anyone can send any IP they like in that header.
:::

## Map on events {#event-map}

An event with a known location shows a small map, which your browser loads from [OpenFreeMap](https://openfreemap.org). OpenFreeMap sees your IP address and which area you're looking at, but not the visitor's IP address or anything else about the event.

Under **Instance settings > General**, **Map style** changes how the map looks or who it comes from. Pick **None** to stop these requests, or **Custom** to use your own map server by entering the address of its MapLibre style. The style's tiles, fonts and icons have to come from the same address, and the server has to allow requests from your dashboard with CORS.

## Proxy sign-in {#proxy-sign-in}

capd can sign in whoever Authentik, Authelia, oauth2-proxy or another sign-in proxy lets through. Under **Instance settings > Users**, switch on **Sign-in proxy**. Click **Generate secret** and copy it, since capd shows it only once, then have your proxy send it as `X-Cap-Proxy-Secret`, or in another **Secret header** you set there, and save.

If people have [their own users](./users.md), also set **Email header** to the header your proxy puts the person's email in, such as `Remote-Email` or `X-Auth-Request-Email`. capd signs them in as the user with that email. Make sure your proxy always overwrites or removes that header, because otherwise a visitor could send someone else's email.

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

Keep these paths outside your sign-in proxy, because visitors' browsers, your backend and scripts call them and can't pass a login page:

| Used by | Paths |
| --- | --- |
| The widget | `/assets/*`, `/<siteKey>/challenge`, `/<siteKey>/redeem` |
| Your backend | `/siteverify`, `/<siteKey>/*` |
| Health checks | `/health` |
| Scripts with an API key | `/server/*` |
| Agents on the MCP server | `/mcp`, `/oauth/register`, `/oauth/token`, `/.well-known/*` |

capd checks the credentials on `/server/*` and `/mcp` itself. To let people in only through the proxy, open the dashboard through it and switch the other sign-in methods off. API keys keep working.

Switch on **Still ask people to sign in** if you want the proxy in front of the login page instead of signing people in. capd then blocks the login page and every dashboard session unless the request has your proxy's secret, and people who get through still sign in with another method, such as a password or the admin key.

If a broken proxy locks you out, delete both settings from Valkey, with your `REDIS_PREFIX` in front of each key if you set one. The login page then takes the admin key again, but you have to add Google, GitHub and OpenID Connect again:

```bash
docker compose exec valkey valkey-cli DEL settings:proxy-auth settings:sign-in
```

After 10 wrong admin keys from one IP in 10 minutes, that IP can try once a second. After 100 from all IPs in 10 minutes, IPs that haven't signed in during the last 30 days can try once every 10 seconds, and `/auth` always allows 200 requests per 20 seconds per IP.

## Widget files {#asset-server}

The widget loads its script and WebAssembly from jsDelivr unless you turn on **Instance settings > Captcha > Widget files > Serve widget files from this server**, which serves them under `/assets/` and points each key's snippet at them.

capd then updates them by itself once the newest widget and WebAssembly releases on npm are at least a day old. A release that comes out during that day starts the wait again, so a version that gets fixed quickly never reaches your site. Servers that already serve the files get this too when you upgrade capd. Versions that can break things, such as going from 0.1 to 0.2 or from 1.x to 2.0, are never installed by themselves. To install one, or to stay on one version, open **Advanced** there, turn off updates and pick the version. The sidebar shows a warning while automatic updates are off.

capd checks `registry.npmjs.org` once an hour and downloads the files from `cdn.jsdelivr.net`, so allow both if your firewall limits outgoing traffic.

## IP databases

The DB-IP and MaxMind options under **Instance settings > Data** download into `/usr/src/app/data`, and the container runs as UID 1000, so a bind-mounted folder has to be writable by that user:

```bash
mkdir -p ./cap-data && sudo chown 1000:1000 ./cap-data
```

## Health checks

Use `GET /health` for readiness, since it returns `503` when Valkey doesn't answer within 2 seconds, and `GET /health/live` for liveness, so an orchestrator doesn't restart capd during a Valkey outage.

## REST API {#api}

The management API lives under `/server`. Create a key under **Instance settings > API & MCP**, send it as `Authorization: Bot <api-key>`, and find the reference at `/swagger` or as Markdown at `/server/docs`. A key can be read-only, limited to some projects or limited to some site keys, and a key limited to site keys can't reach the project's accounts, review, clusters or blocks. **Instance settings > API & MCP** shows when each key was last used, so you can find the ones nothing uses anymore.

### MCP server

capd runs an [MCP](https://modelcontextprotocol.io) server at `/mcp` for site keys, projects, traffic, rules, account protection and instance settings. Some operations need [extra permissions](#agent-permissions). It accepts 60 requests per 10 seconds from each IP.

| Area | Tools |
| --- | --- |
| Site keys | `list_site_keys`, `get_site_key` |
| Events and profiles | `search_events`, `get_event`, `lookup_profile`, `get_insights` |
| Blocks | `block`, `list_blocks` |
| Rules | `get_rules`, `set_rules` |
| Queries | `query_events`, `act_on_query` |
| Find and run operations | `search_operations`, `run_operation` |
| Feedback to Cap | `send_feedback` |

Agents sign in with OAuth, choosing full or read-only access and which projects on a capd page the first time they connect. **Connect an agent** under **Instance settings > API & MCP** has setup steps for Claude Code, Codex, Cursor and VS Code:

::: code-group

```bash [Claude Code]
claude mcp add --transport http capd https://cap.example.com/mcp
```

```bash [Codex]
codex mcp add capd --url https://cap.example.com/mcp
```

:::

An agent without OAuth can send an API key as `Authorization: Bearer <api-key>`. To limit an agent to one project, connect it to the **MCP URL** in that project's settings. **MCP > Connected apps** lists approved agents, whose access expires after 90 days without use.

`send_feedback` lets agents report bugs and ideas to Cap's maintainers. It sends what the agent wrote, the capd version, the MCP client's name and the anonymous install ID to `updates.trycap.dev` right away, separately from update checks.

Destructive and secret-related operations need `confirm: true`, and read-only agents can't change data. `query_events` takes a JSON query with `where`, `select`, `groupBy` and a required time range, and also runs at `POST /server/keys/<site key>/query`. It returns 10,000 rows per page, stops after 15 seconds and refuses queries that are too expensive. `act_on_query` blocks, challenges, allows, unblocks, lists, marks or erases up to 10,000 of the targets a query matches, or 1,000 for `erase`, and runs at `POST /server/keys/<site key>/act`. Its first call returns a plan that the agent can apply once within 5 minutes after you agree, and the agent can undo it.

#### Agent permissions {#agent-permissions}

Run `search_operations` without arguments to see the catalog. Search by name for the input schema, then pass the name and `arguments` to `run_operation`. Cap checks the connection's permissions again when the operation runs. A project or site key restriction can rule out a listed operation. When you create a site key, include `level` with `relaxed`, `balanced` or `strict`. Existing keys keep their settings.

Dashboard administration and direct SQL each require a separate grant. All three lists below start empty. Set them in capd's environment and restart capd. Each list takes comma-separated connection IDs. Get the exact ID from the MCP `initialize` response under `_meta["trycap.dev/connectionId"]`. OAuth connections use `mcp:<grant ID>`. API keys use `api:<key ID>`, where the ID is the part before the first underscore. Never put a bearer token in these lists.

| Environment variable | What it grants |
| --- | --- |
| `MCP_ADMIN_IDS` | Dashboard users, roles, sessions, sign-in settings, email delivery, connected apps and the MCP operation for server settings |
| `MCP_CLICKHOUSE_READ_IDS` | The `clickhouse_read` tool with the reader's database permissions |
| `MCP_CLICKHOUSE_WRITE_IDS` | The `clickhouse_write` tool with the writer's database permissions |

Only unscoped connections with instance access qualify. A project URL, project restriction, site key restriction or non-admin owner rules out all three grants. Read-only connections cannot write. An API key created by an agent has its own ID and does not inherit these grants. To remove access, remove the ID and restart capd, or revoke the app or API key. Revoke any API keys the app created separately.

Treat `MCP_ADMIN_IDS` as instance administrator access. A writer can invite an admin, change who receives sign-in emails, or configure an identity provider. The same credential can also call the underlying administration endpoints directly. The MCP `confirm` argument asks the client to get approval. Anyone holding the credential can supply it.

| Task | Operations |
| --- | --- |
| Manage dashboard users | `list_dashboard_users`, `invite_dashboard_user`, `update_dashboard_user`, `delete_dashboard_user`, `renew_dashboard_invite` |
| Manage one project | `set_project_role` takes a user `id`, project `pid` and a `grant` such as `{"role":"viewer"}`. Passing `null` removes access. Removing the last role deletes the account. |
| End sessions | `list_sessions`, `revoke_session`, `sign_out_dashboard_user`, `sign_out_dashboard_users` |
| Manage sign-in and email | `get_sign_in`, `update_sign_in`, `get_email_settings`, `update_email_settings`, `test_email`, `disable_email` |
| Manage connected apps | `list_connected_apps`, `get_app_activity`, `revoke_connected_app` |

Set the public dashboard URL before inviting anyone or configuring email. Send invitation links privately. Use `set_project_role` for one project, since the `access` field in `update_dashboard_user` replaces every grant.

Use the dashboard to edit your own profile, password, passkeys and linked providers, set up two-factor codes, approve an OAuth connection, reset an existing user's sign-in, change proxy authentication, disable the admin key, pair a review worker or press a custom panel button. While the admin key is off, edit sign-in settings in the dashboard. Download event, entity and account files through the dashboard or HTTP API. The live event stream uses a WebSocket.

#### ClickHouse SQL {#clickhouse-sql}

For project analytics, use `query_events`. Direct SQL can reach every table the configured database user can access, including other projects. The database in the URL is the default database only.

Set `MCP_CLICKHOUSE_READ_URL` and `MCP_CLICKHOUSE_WRITE_URL` separately for the tools you enable. Each needs a dedicated username, password and database, for example `https://cap_reader:password@db.example.com:8443/cap`. Cap never falls back to `CLICKHOUSE_URL`. Keep the credentials in the server's environment. Use separate database users and grant only the tables and operations each needs. For example, give a reader SELECT on a reporting view and a writer INSERT on one table. Restrict external data sources, backups, user management and resource settings in ClickHouse. See [ClickHouse query permissions](https://clickhouse.com/docs/operations/settings/permissions-for-queries).

Pass a single statement in `sql`, for example `{"sql":"SELECT count() FROM events"}`. Cap sends reads with `readonly=1`. For writes, review the exact statement and its effects before passing `confirm: true`. The writer can run arbitrary SQL within its database privileges. Those privileges can include destructive changes.

Cap requests a 15 second execution limit, 256 MiB of memory and at most 1,000 rows. It accepts results up to 96,000 bytes and runs up to four SQL requests at once per process. The instance audit log records the actor, query ID and status. ClickHouse can log the statement itself. If a request times out or returns too much data, check the query ID in ClickHouse before retrying a write. It might already have committed.

#### Resources and prompts {#resources-and-prompts}

Resources hold each key's event schema, signal catalog and rules, plus the rule catalog, `llms.txt` and the API reference. The prompts are `investigate_account`, `find_attack`, `find_rings`, `draft_rule`, `add_panels` and `triage_review`.

## Update checks

capd checks `updates.trycap.dev` once a day for new versions and security advisories and sends anonymous usage counts and scrubbed crash reports with it. You can see the exact report, check less often, pause for 30 days or turn it off under **Instance settings > General**, or turn it off with `CAP_UPDATE_CHECK=0`. The sidebar shows a warning while checks are turned off from the dashboard. `CAP_ERROR_REPORTS=0` turns off only the crash reports.

To route these requests through an address of your own, set `CAP_UPDATE_CHECK_URL` for the check, `CAP_ERROR_REPORTS_URL` for crash reports and `CAP_FEEDBACK_URL` for [`send_feedback`](#mcp-server).
