---
description: "Reference for every Cap Gate setting: environment variables, routes, and the matching options for JavaScript."
---

# Configuration

The gate reads its settings from environment variables. On Cloudflare Workers the same names work as Worker variables, and in JavaScript each one has a matching [option](#javascript-options). Booleans accept `true`, `1`, `yes` or `on`. Durations use Go's format, like `30m`, `24h` or `168h`, and a bare number is seconds. The gate reads its settings and policy once, so restart it after a change.

## Basics

| Variable | Default | What it does |
| --- | --- | --- |
| `TARGET` | `http://localhost:3923` | The app the gate forwards allowed requests to. A `unix://` path works too. A single space turns on [check-only mode](./web-servers.md) for forward auth and the clients. |
| `CAP_GATE_SECRET` | random at startup | Signs passes. At least 32 characters, or the gate doesn't start. Use the same value on every replica. |
| `CAP_GATE_SECRET_FILE` | | Reads the secret from a file when `CAP_GATE_SECRET` isn't set. |
| `CAP_POLICY` | built in | Path to a [policy file](./policies.md), or the policy as YAML text. In Docker, [mount the file](./policies.md#policy-loading) into the container. |
| `CAP_FEED_URL` | `https://feed.trycap.dev/gate.json` | Where the gate refreshes its list of [signed bots](./policies.md#signed-bots) and search engine IP ranges each hour. `off` keeps the copy that ships with the gate. |
| `BIND` | `:8923` | Address to listen on. `PORT` works too. A path like `/run/cap-gate.sock` or `unix:/run/cap-gate.sock` listens on a Unix socket. |
| `SOCKET_MODE` | `0770` | Permissions of that socket. |
| `TARGET_HOST` | | `Host` header to send to the app. |
| `TARGET_INSECURE_SKIP_VERIFY` | `false` | Accepts any TLS certificate from an `https` target. |
| `CAP_LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. `debug` logs every decision with its rule and the ray ID of every page served. |

## Page

| Variable | Default | What it does |
| --- | --- | --- |
| `CAP_SITE_NAME` | hostname without `www.` | Name on the card. |
| `CAP_SITE_DOMAIN` | hostname | Line under the name. |
| `CAP_SITE_ICON` | `/favicon.ico` | Icon URL. See [where the icon comes from](#icon-source). |
| `CAP_SITE_ACCENT` | | Hex color of the letter tile shown when the icon doesn't load. |
| `CAP_SITE_BACKGROUND` | follows the visitor | Hex background color. Without it, the page follows the visitor's light or dark setting. With it, the page uses this color and picks light or dark text to match. |
| `CAP_SITE_BACKGROUND_IMAGE` | | Image URL shown behind the card. The card and the text under it get a solid background so they stay readable. |
| `CAP_SITE_CSS` | | CSS added after the page's own styles, or the path to a `.css` file, read once at startup. Override the variables `--bg`, `--fg` and `--accent`, or style `.ring`, `.card` and `.byline` directly. File paths don't work on Workers. |
| `CAP_BYLINE` | translated default | Text under the card. `none` removes it. |
| `CAP_LANG` | from `Accept-Language` | Forces the page's language. |

### Icon source

Without `CAP_SITE_ICON`, the card shows `/favicon.ico` from the address the visitor opened. In the standalone setup, when `PUBLIC_URL` or a `REDIRECT_DOMAINS` entry without a wildcard names your site, the gate uses the largest icon your app's home page declares instead, like an `apple-touch-icon` or an SVG. Requests for that icon pass the policy without a check.

## Check

| Variable | Default | What it does |
| --- | --- | --- |
| `CAP_DIFFICULTY` | `400000` | HashWX hashes per solve. A solve took about a second in a desktop browser in testing. |
| `CAP_INSTRUMENTATION` | `true` | A light browser check that runs next to the proof of work. `false` keeps only the proof of work. |
| `CAP_BLOCK_AUTOMATED_BROWSERS` | `false` | Fails solves from Playwright, Puppeteer and Selenium. It has no effect when `CAP_INSTRUMENTATION` is `false`, unless `CAP_BLOCK_AGENTS` is set. |
| `CAP_BLOCK_AGENTS` | | `identified` fails AI browser agents detected with high confidence, and `all` fails every detected agent. Setting it turns on the browser check even when `CAP_INSTRUMENTATION` is `false`. |
| `CAP_ALLOW_VERIFIED_AGENTS` | `false` | Lets agents with a valid Web Bot Auth signature through `CAP_BLOCK_AGENTS`. |
| `CAP_SHA256_FALLBACK` | `false` | Gives browsers without working WebAssembly a SHA-256 challenge instead of failing them. SHA-256 is cheaper to solve on GPUs. |
| `CAP_ENDPOINT`, `CAP_SECRET` | | Use a [capd](./index.md#capd-integration) site key. |
| `CAP_SITES`, `CAP_SITES_FILE` | | [Map each host to a capd key](./index.md#multiple-sites) with JSON or a file path. Set `CAP_ENDPOINT` to the shared base URL. |
| `CAP_GATE_EVENTS` | `true` | Sends the gate's decisions to capd for the key's **Gate** page. Needs `CAP_ENDPOINT`. |

The gate raises the difficulty on its own under heavy load. Once it is tracking more than 100,000 redeemed challenges, it doubles the difficulty for every 100,000, up to 16 times `CAP_DIFFICULTY`.

## Passes

| Variable | Default | What it does |
| --- | --- | --- |
| `COOKIE_EXPIRATION_TIME` | `168h` | How long a pass lasts. |
| `CAP_PASS_RATE` | `600` | Requests a minute one pass can make before the visitor is checked again. `0` turns the limit off. |
| `CAP_PASS_IPS` | `8` | Addresses one pass can come from in 10 minutes before the visitor is checked again. IPv6 addresses count by /64. `0` turns the limit off. |
| `CAP_COOKIE_NAME` | `cap-gate` | Name of the cookie. |
| `COOKIE_DOMAIN` | | Shares the cookie with subdomains, like `example.com`. `auto` uses the registrable domain of each request, like `example.com` for `a.example.com`. |
| `COOKIE_SECURE` | on for HTTPS | Set to `false` only for plain HTTP testing. |
| `COOKIE_SAME_SITE` | `Lax` | `Strict`, `Lax` or `None`. `None` falls back to `Lax` when the cookie isn't secure. |
| `COOKIE_PARTITIONED` | `false` | Adds `Partitioned` for sites shown in iframes. Only applies to secure cookies. |

Both pass limits count only requests the policy would otherwise challenge. Past a limit, the gate challenges every request from that pass until the window resets. Page loads get the verification page, and `fetch` and form requests get a 401.

## Network

| Variable | Default | What it does |
| --- | --- | --- |
| `PUBLIC_URL` | | Where the gate is reachable. With it, forward auth answers with a redirect instead of a 401. With `CAP_SITES`, use `auto` to redirect on the original host. |
| `REDIRECT_DOMAINS` | the request's host | Comma-separated hosts the gate may send visitors back to after they pass. `*.example.com` matches `example.com` and its subdomains. With `PUBLIC_URL` set, a challenged request for a host missing from this list gets a 400. |
| `CAP_TRUSTED_PROXIES` | private ranges | Comma-separated CIDRs whose `X-Real-IP` and `X-Forwarded-*` headers the gate believes. `*` trusts every peer, and `none` ignores forwarded headers and uses the socket address. Setting it replaces the private ranges, so list your own proxies too. |
| `CUSTOM_REAL_IP_HEADER` | | Reads the visitor's address from this header instead of `X-Real-IP` and `X-Forwarded-For`, like `CF-Connecting-IP`. It counts only when the request comes from a trusted proxy, and the header has to hold a single address. |
| `BASE_PREFIX` | | Path prefix for every gate route, for apps served under a subpath. |
| `CAP_PREFIX` | `/.cap/` | Path of the gate's own routes. |
| `SERVE_ROBOTS_TXT` | `false` | Serves a `robots.txt` that disallows AI crawlers and allows everyone else. It replaces your app's own file, including its `Disallow` and `Sitemap` lines. |

::: warning
The gate believes `X-Real-IP` from any trusted address, so whatever connects to it from there has to overwrite that header. If visitors reach the gate directly, set `CAP_TRUSTED_PROXIES=none`. Docker Desktop, rootless Docker and Docker's userland proxy make visitors look like they come from a private address, and a scraper could then claim to be Googlebot by sending one header.
:::

The private ranges are `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `169.254.0.0/16`, `::1/128`, `fc00::/7` and `fe80::/10`.

## Routes

| Path | What it is |
| --- | --- |
| `/.cap/preview` | The verification page without the redirect, for checking your settings. |
| `/.cap/?redir=` | The verification page, for proxies that redirect to it. |
| `/.cap/check` | The forward auth check. |
| `/.cap/healthz` | Answers `OK`. `cap-gate --healthcheck` calls it, and the Docker image uses that command as its health check. |

## Maze

| Variable | Default | What it does |
| --- | --- | --- |
| `CAP_MAZE` | `false` | Turns on the [maze](./maze.md). |
| `CAP_MAZE_INJECT` | `false` | Adds a hidden link to the maze in proxied HTML. |
| `CAP_MAZE_DENIED` | `false` | Sends denied clients into the maze instead of showing a 403. |
| `CAP_MAZE_TRAP_FOR` | `24h` | How long a client that entered the maze stays trapped. `0` turns trapping off. |
| `CAP_MAZE_DELAY` | `0` | Milliseconds between the 8 pieces of each maze page. |
| `CAP_MAZE_PATH` | made from the secret | Path of the maze. |

## JavaScript options

`createGate`, `capGate` and the other adapters take one object with the same settings:

```js
{
  secret: "...",
  policy: "./policy.yaml",
  site: { name, domain, icon, accent, background, backgroundImage, css },
  byline: "Text" | false,
  lang: "de",
  difficulty: 400_000,
  instrumentation: true,
  blockAutomatedBrowsers: false,
  blockAgents: "identified" | "all",
  allowVerifiedAgents: false,
  sha256Fallback: false,
  cookie: { name, domain, ttl, secure, sameSite, partitioned },
  pass: { rate, ips },
  maze: { enabled, path, denied, inject, trapFor, delay },
  publicUrl, redirectDomains, basePrefix, prefix,
  trustedProxies, realIpHeader, serveRobotsTxt,
  capd: { endpoint, secret, events, timeoutMs },
  feed: "https://..." | false,
  log: (level, message) => {},
}
```

For [multiple sites](./index.md#multiple-sites), pass the hostname map as `capd.sites` in place of `capd.secret`. For example, load the map from a secret in your application:

```js
const gate = await createGate({
  secret: process.env.CAP_GATE_SECRET,
  capd: {
    endpoint: "https://cap.example.com/",
    sites: JSON.parse(process.env.CAP_SITES),
  },
});
```

`policy` also takes YAML text or a policy object in the same shape as the file. `cookie.ttl` is a duration string or a number of milliseconds. `feed: false` is the same as `CAP_FEED_URL=off`, and `trustedProxies` takes a list of CIDRs, `"*"`, or `[]` for none. `capd.timeoutMs` is how long the gate waits for capd to check a token, 10 seconds by default.

In code the gate logs nothing until you pass `log`. Without it you won't see the warnings about a missing secret or a [skipped policy rule](./policies.md#policy-loading):

```js
log: (level, message) => console.log(level, message)
```
