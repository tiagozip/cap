---
title: "Cap Gate: Open-Source, Self-Hosted AI Scraper Protection"
description: "Cap Gate is a free, open-source verification page that you host in front of your site to stop AI scrapers and bots. It lets search engines through."

---

# Cap Gate

Cap Gate is an open-source check that you host in front of a whole site to stop AI scrapers and other bots. It shows visitors a Cloudflare-style verification page before they reach your site. Browsers solve it in about a second without clicking anything. Every other client gets the page too, except search engines, link previews and signed bots that the gate can verify.

<DocShot src="/shots/gate" alt="The gate's verification page with a site name, its domain and the Cap widget verifying" float bg="farallon" />

The gate runs as its own service in front of your app, behind your web server, on Cloudflare Workers, or inside your app in JavaScript, Go, Rust, Python, PHP, Ruby, Java or .NET. It behaves the same way in [every setup](#setup).

## Demo

This command starts the gate in front of an app on port 3000 and sends visitors through it on port 8923:

```bash
docker run -d -p 8923:8923 \
  --add-host=host.docker.internal:host-gateway \
  -e TARGET=http://host.docker.internal:3000 \
  -e CAP_GATE_SECRET="$(openssl rand -hex 32)" \
  ghcr.io/tiagozip/cap-gate
```

Open `http://localhost:8923` to see the verification page before your app. On Linux, the app has to listen on `0.0.0.0` or the Docker bridge address, because a container can't reach a port bound to `127.0.0.1`. You can also [run it standalone](./reverse-proxy.md) with Compose, without Docker, or behind a TLS proxy.

## Setup

If you're not sure, start with the [standalone setup](./reverse-proxy.md). It works with an app in any language, and you can move to another setup later without changing your policy or settings.

- [Standalone](./reverse-proxy.md){icon=server} Its own service in front of any app, in a container or on Node
- [Web servers](./web-servers.md){icon=route} Forward auth for nginx, Caddy, Traefik, Envoy, ingress-nginx and Nginx Proxy Manager
- [Cloudflare Workers](./cloudflare-workers.md){icon=brand-cloudflare}
- [JavaScript frameworks](./javascript.md){icon=brand-javascript} Middleware inside your app, with no extra process
- [Other languages](./other-languages.md){icon=code} Clients for Go, Rust, Python, PHP, Ruby, Java and .NET that ask a gate next to your app
- [WordPress](./other-languages.md#wordpress){icon=brand-wordpress}
{.platforms}

In every setup, set a fixed secret in `CAP_GATE_SECRET`, or in `secret` when you configure the gate in code. It signs the cookie that lets a visitor back in. The gate refuses to start with a secret shorter than 32 characters. Without any secret it makes a random one at startup, so every visitor has to solve again after a restart, and replicas don't accept each other's passes. On Cloudflare Workers a missing secret makes every request fail instead.

The gate serves its page, the widget and the widget's API under `/.cap/`. Requests for that path have to reach the gate without being checked.

## Before you go live {#going-live}

The default policy challenges everything it can't identify, your own tools included. Check these before you send real traffic through the gate:

| Check | Why |
| --- | --- |
| APIs, webhooks, payment callbacks, RSS feeds and uptime monitors have an [`ALLOW` rule](./policies.md#custom-policies) | They can't solve the page, so they get a 401 or the page's HTML until you allow them. |
| The app can't be reached except through the gate | A scraper that finds the app's own port or origin address skips the gate. |
| The gate sees each visitor's real address | Search engines are recognized by address. If every request seems to come from your [proxy or CDN](./reverse-proxy.md#behind-another-proxy), Googlebot gets the verification page. |
| A policy of your own ends with a rule that challenges everything | A request that no rule matches [passes without a check](./policies.md#evaluation-order). |

To confirm who gets through on a gate that carries your traffic, set `CAP_LOG_LEVEL=debug` and look for lines like `ALLOW GET / rule=googlebot`.

If the gate locks out something you need, `CAP_POLICY` with a single `ALLOW` rule for `path_regex: .*` lets every request through while you fix it. Restart the gate after any change to its settings or policy.

## Checked requests

Every request goes through a [policy](./policies.md), an ordered list of rules that allow, deny or challenge requests by user agent, path, headers or address. The first rule that matches decides. The default policy does this, in order:

| Requests | What happens |
| --- | --- |
| Headless browsers and domain-fronted requests | Challenged |
| AI training crawlers, like GPTBot, ClaudeBot and CCBot | Challenged |
| Googlebot, Bingbot, Applebot and DuckDuckBot from the IP ranges each one publishes | Allowed |
| YandexBot and Baiduspider whose reverse DNS checks out | Allowed |
| Link preview bots, like Discordbot, Twitterbot and LinkedInBot, when their address checks out | Allowed |
| Bots with a valid [Web Bot Auth](./policies.md#signed-bots) signature, like DuckDuckBot, ChatGPT agent and AhrefsBot | Allowed, up to 20 requests a minute per address and 300 a minute in total, except AI training crawlers, security scanners and uncategorized bots |
| `/robots.txt`, favicons, sitemaps and `/.well-known/` | Allowed |
| Everything else, including `curl`, API clients and webhooks | Challenged |

A challenged page load gets the verification page. A challenged `fetch`, form post or other request that isn't a page load gets a 401, because the gate can't show a page in answer to it. Behind nginx, Caddy or Traefik [forward auth](./web-servers.md#forward-auth), those requests are redirected to the page instead. Once the visitor has a pass, both kinds of request go through.

Browsers send cross-origin `OPTIONS` preflights without cookies, so they never carry a pass. An API that other origins call needs an `ALLOW` rule for them.

AI crawlers are challenged rather than blocked by default. You can [turn them away with a 403](./policies.md#imports) instead, and the optional [maze](./maze.md) gives crawlers that ignore your rules an endless set of worthless pages.

## Passes

The page runs Cap's widget, which solves a [HashWX proof of work](../hashwx.md) and runs a light [instrumentation](../instrumentation.md) check in the browser. When the solution is valid, the gate sets an HttpOnly cookie signed with `CAP_GATE_SECRET`. That cookie is the pass, and it lasts 7 days by default.

The cookie is tied to the browser's user agent, so a scraper can't solve once in a real browser and hand the cookie to a different client. Each challenge can be redeemed once on an instance. A pass also has a usage budget, and when it goes over either limit below, the gate challenges the visitor again:

| Pass limit | Default | Setting |
| --- | --- | --- |
| Requests a minute | 600 | `CAP_PASS_RATE` |
| Different addresses in 10 minutes | 8 | `CAP_PASS_IPS` |
| Lifetime | 7 days | `COOKIE_EXPIRATION_TIME` |

To make the check stricter, `CAP_BLOCK_AUTOMATED_BROWSERS` fails solves from Playwright, Puppeteer and Selenium, and `CAP_BLOCK_AGENTS` fails solves from [AI browser agents](../instrumentation.md#ai-agent-detection). Both are [configuration options](./options.md#check).

## Errors and troubleshooting

| Situation | What the visitor sees |
| --- | --- |
| A solve fails 3 times in a row | The ray ID, a retry button, and the likely cause when the page can tell, such as a lost connection or a browser that looks automated |
| Solving takes longer than 4 seconds | The page's ray ID under the text |
| The policy blocks a page load | A card with the ray ID instead of a plain 403 |
| JavaScript is turned off | Instructions for turning it on, because the proof of work can't run without it |

The gate logs the ray ID when a solve fails, and with `CAP_LOG_LEVEL=debug` it logs the ID of every page it serves. A visitor who can't get through can send you the ID, and you can find their request in the log.

## Page customization

By default the card shows your site's favicon, a name made from the hostname without `www.`, and the domain. The page follows the visitor's light or dark setting, and the text under the card is in the visitor's language when it's one of the 11 the page is translated into.

These settings change it:

```bash
CAP_SITE_NAME="Northwind"
CAP_SITE_ICON="https://northwind.example/logo.svg"
```

You can also give the page your own background color, a background image or extra CSS. See [every page option](./options.md#page). To look at the page without solving, open `/.cap/preview` on your site.

## capd integration

If you run [capd](../capd/index.md), the gate can use one of its site keys. Solves then show up in capd's dashboard and follow that key's rules. Set the key's endpoint and secret:

```bash
CAP_ENDPOINT=https://cap.example.com/<site-key>/
CAP_SECRET=<key-secret>
```

With these set, the widget talks to capd, and the gate checks each token with capd's `/siteverify` before it sets the cookie. Visitors' browsers have to reach the endpoint themselves, so don't put capd behind the same gate. While capd is down, visitors who already have a pass still get in and nobody else can.

The site key then decides how the check works, so set the difficulty, browser checks and agent blocking on the key in capd. The gate's own [check settings](./options.md#check) and a policy's `challenge.difficulty` have no effect.

The gate checks in with capd when it starts, then sends its decisions every 5 seconds. The key gets a **Gate** page in the dashboard, and its settings show when the gate last reported. The page charts challenged, denied, maze and allowed requests, and lists the top rules, paths, hosts, countries and networks. Each row opens the matching requests in **Events**, and the API and MCP can query them too. If capd rejects the key or secret, the gate logs a warning at startup.

| Request | What capd keeps |
| --- | --- |
| Challenged, denied or sent to the maze | One event with the path, host, rule, IP and user agent |
| Allowed by a named rule, such as `googlebot` or your own `api` | One event |
| Allowed with a valid pass, by the `well-known.yaml` rules, or because no rule matched | A count per hour |

Gate events stay out of the key's **Overview** and don't trigger webhooks. Paths are stored without the query string, and IPs follow capd's IP masking setting. With totals-only storage, capd keeps the counts and skips the events. A gate that makes more than 1,000 events between two reports sends the rest as counts. Set `CAP_GATE_EVENTS=false` to stop sending decisions.

### Multiple sites

This option is available on `main`. Gate 0.1.3 does not read `CAP_SITES`.

One Gate can protect several hosts with different site keys on the same capd server. Set `CAP_ENDPOINT` to the server's base URL without a site key. Put each hostname, site key and secret in a JSON file that only Gate can read.

```json
{
  "shop.example.com": { "siteKey": "shop_key", "secret": "replace-with-shop-secret" },
  "forum.example.com": { "siteKey": "forum_key", "secret": "replace-with-forum-secret" }
}
```

```bash
CAP_ENDPOINT=https://cap.example.com/
CAP_SITES_FILE=/run/secrets/cap-sites.json
```

You can also put the same JSON in a `CAP_SITES` secret. Choose one source, leave `CAP_SECRET` and `COOKIE_DOMAIN` unset and restart Gate after edits. Keep `CAP_GATE_SECRET` stable across replicas.

Gate matches exact hostnames, ignoring case, a trailing dot and the port. It returns 421 for unknown hosts except on `/.cap/healthz`. Behind a proxy, set `CAP_TRUSTED_PROXIES` to the proxy addresses and have the proxy overwrite `X-Forwarded-Host` with the original host.

Each host uses its own pass cookie. Gate sends verification requests and events to the matching key. The keys can have different rules in capd. Gate still uses one local policy and one upstream `TARGET`. For separate apps, use [forward auth](./web-servers.md) or point `TARGET` at a proxy that routes by host.

## Other details

| Topic | Behavior |
| --- | --- |
| Storage | The gate keeps no database. Used challenges, pass budgets and rate limits live in memory on each instance. |
| Third-party requests | The page, the widget and its WebAssembly all come from the gate itself, and the page sends a strict Content-Security-Policy. |
| Health check | `/.cap/healthz` answers `OK`. |
| Encoded paths | Gate checks the original path and the path with encoded slashes and dots decoded. An allow rule must match every spelling. A challenge or deny rule can match any spelling. Gate returns 400 for ambiguous paths such as encoded dot segments, backslashes and encoded semicolons. |
