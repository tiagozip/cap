---
description: "How to install capd with Docker, put it online, connect a site, choose where analytics are stored and raise puzzle difficulty with rules."
---

# capd

capd is the Cap server. It gives the widget its challenges, checks the tokens your backend sends it, and has a dashboard where you manage site keys, watch traffic and write rules. It runs on Bun in one Docker container next to Valkey and idles at about 30 MB of memory.

<DocShot src="/shots/capd-overview" alt="The capd dashboard showing a site key's challenges over the past 7 days" />

If you don't want to run a server, capd also runs on [Cloudflare Workers](./workers.md) with D1. If you only need to issue and check challenges inside a service you already have, the [core library](../capjs-core.md) does that without a dashboard.

## Installation {icon=brand-docker}

In an empty folder, download the compose file, generate an admin key and start the containers. You need Docker with Compose 2.24 or later:

```bash
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/tiagozip/cap/main/capd/docker-compose.duckdb.yml
echo "ADMIN_KEY=$(openssl rand -hex 24)" > .env
docker compose up -d
```

Then open `http://localhost:3000`, log in with the `ADMIN_KEY` from `.env` and create your first site key. The [quickstart](../index.md) continues from there to a working form. If you're upgrading from v3, read [Migrating from v3 to v4](./migrate-v3-v4.md) before pulling the new image.

This compose file runs the `cap` and `cap-valkey` containers and keeps analytics events in a DuckDB file inside the `cap` container's volume. To share events between several capd containers, store them in [ClickHouse](#analytics-storage) instead.

These go in `.env`, and everything else is in the dashboard or in [Configuration](./options.md):

- `ADMIN_KEY` is the dashboard password. It needs at least 12 characters, and capd warns when it's shorter than 32. If your own key contains spaces, `#` or `$`, wrap it in single quotes.
- `CAP_PORT` changes the port on the host, by default 3000.
- `CAP_IMAGE` changes the image, by default `tiago2/cap:4`. Set it to an exact version such as `tiago2/cap:4.2.0` if you want upgrades to happen only when you change it.

If the dashboard doesn't open, `docker compose logs cap` shows why. A server that started logs `Cap running on http://0.0.0.0:3000`.

## Public access

The widget calls capd from your visitors' browsers, so capd needs a public HTTPS URL. Put it behind the reverse proxy or tunnel you already use and keep port 3000 closed to the internet.

Then configure [client IPs behind a proxy](./options.md#client-ips-behind-a-proxy). Without it, capd sees your proxy's IP for every request, so all visitors share a single rate limit.

Live mode on the **Events** page uses a WebSocket. With nginx, add these lines to the location block for capd, or live mode refreshes less often:

```nginx
proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
```

## Site keys

A project groups the site keys of one site or app, such as a login form and a newsletter form. Its keys share their users, account checks, account rules, lists and blocks, so an IP you block on one key is blocked on all of them.

Settings live in three places. **Instance settings** apply to the whole server, **Project settings** to every key in a project, and a key's **Protection** and **Key settings** pages to that key.

Each site key has its own secret, request rules, stats and settings. New keys use the [HashWX](../hashwx.md) protocol with [instrumentation](../instrumentation.md) turned on. A key's **Key settings** page has the site key, the secret key and a `.env` snippet with both under **Add Cap to your site**.

With a site key `abc123` and capd on `cap.example.com`, these are the URLs you use:

| URL | Called by |
| --- | --- |
| `https://cap.example.com/abc123/` | The widget, as `data-cap-api-endpoint` |
| `https://cap.example.com/abc123/siteverify` | Your backend, with the secret and the token |
| `https://cap.example.com/` | You, for the dashboard |

After you [add the widget to a page](../widget.md), your backend sends each form's token to `/siteverify` as JSON with `secret` and `response` fields, the same shape reCAPTCHA uses:

```bash
curl https://cap.example.com/abc123/siteverify \
  -H "Content-Type: application/json" \
  -d '{"secret": "<secret key>", "response": "<token from the widget>"}'
```

A valid token returns `{ "success": true }`. A token can be verified once, and it expires 2 hours after the visitor solves the challenge. When verification fails, capd returns `success: false` with an `error`, and the [table of verification errors](../index.md#verification-errors) has the cause of each one.

### Verify from a reverse proxy {#verify-from-a-proxy}

Auth hooks like nginx `auth_request`, Envoy `ext_authz`, Traefik `forwardAuth` and Caddy `forward_auth` can't build a JSON body, so `/siteverify` also takes the secret and the token as headers, with `GET` or `POST`. The proxy adds `X-Cap-Secret` from its own config, and your page sends the widget's token as `X-Cap-Token` with the protected request. In this mode every failure is a 403, so the hook denies it. The [`X-Cap-Error`](../error-codes.md#x-cap-error) response header has the reason. To accept only tokens solved for one [action](../index.md#actions), the proxy also adds `X-Cap-Action`.

```nginx
location = /_cap {
    internal;
    proxy_pass https://cap.example.com/abc123/siteverify;
    proxy_set_header X-Cap-Secret "<secret key>";
    proxy_set_header X-Cap-Token $http_x_cap_token;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
}

location /signup {
    auth_request /_cap;
    auth_request_set $cap_error $upstream_http_x_cap_error;
    add_header X-Cap-Error $cap_error always;
    proxy_pass http://app;
}
```

Envoy, Istio and kgateway append the original request path to `path_prefix`, so with `path_prefix: /abc123/siteverify` a check for `POST /signup` arrives as `POST /abc123/siteverify/signup`. capd accepts any method and any path after `/siteverify/` in header mode, and ignores the request body there.

A plain HTML form can't set a header, so the page has to send the request with `fetch`. [Account checks](./account-siteverify.md) need the JSON body and don't work in this mode.

To manage keys from scripts or an AI agent, use the [REST API](./options.md#api) or the [MCP server](./options.md#mcp-server).

## Updates

Pull the new image and recreate the containers:

```bash
docker compose pull && docker compose up -d
```

## Backups

Site keys, settings, rules, lists and API keys are in the `valkey` container, and analytics events are in the `cap` container. Stop both while you copy them so the files don't change halfway through. Your sites can't get challenges until capd is back up.

```bash
BACKUP="backup-$(date +%F-%H%M)"
mkdir "$BACKUP"
docker compose stop
docker compose cp -a valkey:/data "$BACKUP/valkey"
docker compose cp -a cap:/usr/src/app/data "$BACKUP/cap"
docker compose up -d
cp .env "$BACKUP/.env"
```

Keep `.env` with the backup, because capd needs the same `ADMIN_KEY` to read the secrets it stored. Anyone who has the backup can sign in to your dashboard, so store it like a password.

To restore on a new server, put `docker-compose.yml`, the saved `.env` and the backup folder, renamed to `backup`, in one place. Copy the files in before capd starts for the first time:

```bash
docker compose create
docker compose cp -a backup/valkey/. valkey:/data
docker compose cp -a backup/cap/. cap:/usr/src/app/data
docker compose up -d
```

With ClickHouse, the events are in the ClickHouse container instead, and these commands don't copy them.

## Analytics storage {#analytics-storage}

capd records an event for every challenge, solve, failure and block, and builds the **Events** page, the country and network breakdowns and insights from them. The `ANALYTICS` environment variable picks where they go. Verification, rules and webhooks work in every mode.

| | `duckdb` | `clickhouse` | `redis` | `off` |
| --- | --- | --- | --- | --- |
| Default | Yes | When `CLICKHOUSE_URL` is set | No | No |
| Extra container | No | Yes | No | No |
| Memory | Up to 256 MB while the dashboard queries it | About 150 MB idle | Hourly counters in Valkey | None |
| Several capd containers | Each keeps its own history | Share one history | Share the same totals | |
| Events, locations and insights | Yes | Yes | No | No |

<Tabs labels="DuckDB, ClickHouse compose file, Your own ClickHouse, Totals only">
<template #duckdb>

The default compose file uses DuckDB, which writes to a file on the `cap-data` volume. It uses at most 256 MB of memory and 2 threads, which you can change under **Instance settings > Data and storage**.

</template>
<template #clickhouse-compose-file>

The ClickHouse compose file runs capd, Valkey and ClickHouse together. Download it in step 1 of the install instead of the DuckDB file:

```bash
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/tiagozip/cap/main/capd/docker-compose.yml
```

ClickHouse uses `ADMIN_KEY` as its password inside a URL, so use a key made only of letters and digits, such as one from `openssl rand -hex 24`. ClickHouse isn't published on any port, and it's limited to 1 GB of memory.

</template>
<template #your-own-clickhouse>

Keep the DuckDB compose file and add `CLICKHOUSE_URL` to `.env`:

```dotenv
CLICKHOUSE_URL=http://cap:password@clickhouse.internal:8123/cap
```

Write the password without URL encoding. The user defaults to `default` and the database to `cap`, and capd creates the tables on first start. The user needs every privilege on that database and `SELECT` on `system.parts`.

If ClickHouse can't be reached at startup, capd writes events to DuckDB until the next restart and shows the error under **Instance settings > Data and storage**.

</template>
<template #totals-only>

For daily solve and failure counts only, or several capd containers without ClickHouse, add this to `.env`:

```dotenv
ANALYTICS=redis
```

capd then counts challenges, solves, failures, blocks and rate limits per key per hour in Valkey. The **Events** page, locations, networks, risk flags and insights stay empty, and the chart's smallest step is one hour. Counts from v3 still show in the chart. `ANALYTICS=off` stores no analytics at all.

</template>
</Tabs>

### Event retention {#retention}

capd keeps events forever unless you set a limit under **Instance settings > Data and storage**. After 60 days by default, capd shortens stored IP addresses to their /24 for IPv4 or /48 for IPv6, so old events keep the country and network without pointing at one visitor. You can change that delay or turn it off on the same page. With **Visitor IP addresses** set to **Shortened** or **Don't keep**, capd never stores full addresses.

## Find a blocked visitor {#find-a-blocked-visitor}

When capd turns a visitor away, the widget's **Get help** link opens a page with a reference code and asks them to include it when they contact you. Paste the code into the search on **Events** to open that attempt, with the rule or check that stopped it.

If capd stopped a real person, choose **Allow** on the attempt. It opens a rule that lets them in and shows how much past traffic it would have allowed before you save. The rule matches the visitor's [pawprint](./account-signals.md#device-pawprints), a hash of their browser's traits, when it can. It matches their IP when the puzzle never loaded, or when **Disguised bots**, **Scripted clicks** or **Robotic movement** stopped them, because capd decides on those before it knows the pawprint.

The search covers the key you have open, at any age your retention keeps. Visitors get no code with `ANALYTICS=redis` or `ANALYTICS=off`, since capd doesn't store events then.

### Let a detection through {#allow-a-detection}

Every detection on the **Protection** page can also be set to **Allow**, such as **HeadlessChrome** for your own uptime checks. A visitor with that mark still solves the puzzle and then skips the key's other detections. Your block rules and lists still stop them, and Events shows what let them in.

A visitor can fake most marks, so anyone who fakes an allowed one also skips those detections. When you know the IP, network or pawprint, use an **Allow** rule for it instead.

## Recognize returning bots {#bots}

**Events > Bots** groups a site key's attempts by the marks an automation tool leaves in the browser, such as a missing window or a faked window size. A bot keeps its name when it changes its IP address, language or claimed browser, and the same tool setup has the same name on every capd server.

Each bot shows how many times it tried, how many attempts were let in, the networks it used and the last 90 days it was active. **Block this bot** adds a rule made from its marks, either to the key you have open or to every key in the project, and **Edit rule** lets you change that rule first. Once the rule is on, the bot's profile counts the attempts it stopped and compares the days before and after the block. If a bot with nearly the same marks shows up on the same network within 30 days, the profile links to it, because it may be the same bot with a changed setup. Two people running the same tool with the same setup share a name, and tools that leave no clear marks, such as Puppeteer with its stealth plugin, don't get a name. Their attempts are still on the **Events** page.

## Adaptive difficulty {#adaptive-difficulty}

Adaptive difficulty gives harder puzzles to traffic you don't trust, such as an IP that asks for many challenges in a row, while everyone else solves the usual one. You set it up with a rule whose action is **Harder puzzle**, which multiplies the key's difficulty by a factor from 1.5 to 10, by default 2:

| Protocol | What gets multiplied | Default | Maximum |
| --- | --- | --- | --- |
| HashWX | Difficulty | 1,000,000 | 5,000,000, or 4 times the key's own difficulty if that is more, up to 22,500,000 |
| SHA-256 | Number of challenges | 80 | 500 |

The maximum caps the result, so on a HashWX key at the default difficulty, any factor above 5 has the same effect as 5.

### Example rule

This rule gives a puzzle 4 times harder to any IP that asks for more than 20 challenges in one minute.

1. Open the site key and go to **Protection**.
2. Click **New rule**, open **Presets** and pick **Fast repeat visitors**.
3. Click **Add rule**.

Through the [API](./options.md#api), the same rule looks like this:

```json
{
  "name": "Fast repeat visitors",
  "action": "harder",
  "factor": 4,
  "match": "all",
  "conditions": [{ "field": "ip_velocity", "op": "gt", "value": 20 }]
}
```

On a HashWX key at the default difficulty, that IP's 21st challenge in a minute has a difficulty of 4,000,000. On a SHA-256 key, it has 320 challenges instead of 80. The **Events** page shows these requests with the reason **Puzzle ×4**.

### Allowed conditions

**Harder puzzle** works in rules, on detections, on single signals and on AI agents. When capd can tell before the puzzle, for example from the IP address, country, network, browser, request headers, a list or challenges per minute, the visitor gets one longer puzzle.

Some things only show once the visitor has solved a puzzle, such as the interaction score, the pawprint, a risk flag or an AI agent. capd then refuses that solve and the widget fetches a second puzzle by itself, twice as hard for detections or by the rule's factor. The visitor waits longer but doesn't have to click again. The first solve shows in **Events** as failed with the reason **Asked to solve a harder puzzle**. Rules that check account fields can't use this action.

capd remembers who owes the second puzzle by IP address and user agent for 15 minutes, so a visitor whose IP changes between the two puzzles has to try again.

 When several match, capd uses the highest factor. An Allow rule on any of these conditions runs first and skips your **Harder puzzle** rules, as [rule order](./account-rules.md#rule-order) explains.

If [account protection](./accounts.md) is on and enforcing, capd also raises difficulty during a site-wide login attack, for IPs and networks with many failed logins, and for Tor exits, hosting providers and proxies. Rules and account protection together never go above a factor of 10.

## Strict for a while {#temporary-strict}

If bots are getting through right now, you can make one key stricter for a few hours without touching its saved settings. On the key's **Protection** page, open **Strict for** and pick 1, 8 or 24 hours. Until then, the key:

- gives harder puzzles, with a difficulty of at least 3,000,000 on HashWX or 3 times as many challenges on SHA-256
- runs the [instrumentation](../instrumentation.md) check
- blocks automated browsers and automated interactions
- blocks visitors whose [behavior score](../instrumentation.md#behavior-scoring) reaches the key's threshold

Your rules still apply. The saved settings come back when the time is up, or earlier if you click **End now**. The key keeps its puzzle type, so older widgets that only support SHA-256 still work.

Through the [API](./options.md#api), send `{"hours": 8}` to `PUT /server/keys/<site key>/strict`, with 1 to 72 hours, and `DELETE` the same address to end it.

## Admin key rotation {#change-the-admin-key}

capd encrypts the secrets it stores with a key derived from `ADMIN_KEY`, including site key secrets, connector keys, and webhook and feed secrets, tokens and header values. To change `ADMIN_KEY` without losing them, give capd the old key for one start:

1. In `.env`, set `ADMIN_KEY` to the new key and add the old one as `ADMIN_KEY_PREVIOUS`:

   ```dotenv
   ADMIN_KEY=<new key>
   ADMIN_KEY_PREVIOUS=<old key>
   ```

2. Recreate the containers with `docker compose up -d`.
3. Check the logs for `re-encrypted … stored secrets with the new ADMIN_KEY`, then remove `ADMIN_KEY_PREVIOUS` from `.env`.

If you changed the key more than once without setting `ADMIN_KEY_PREVIOUS`, list every old key, separated by commas.

A new key signs out every dashboard session. API keys and connected apps keep working, so delete any you don't trust under **Instance settings > API and MCP**.

Without `ADMIN_KEY_PREVIOUS`, capd can't read the secrets it stored. `/siteverify` keeps working, but you can't reveal a site key's secret again until you reset it under **Key settings > Danger zone**, and capd turns off the webhooks and feeds whose secrets it can't read. Start capd once with the old key in `ADMIN_KEY_PREVIOUS`, or add those webhooks and feeds again.
