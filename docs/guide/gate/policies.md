---
description: "How Cap Gate policies decide which requests pass, which are blocked and which get the verification page, with the built-in rules and every rule field."
---

# Policies

A policy decides what the gate does with each request: let it through, block it, or show the verification page. It's a YAML or JSON file with a list of rules under `bots`. The gate uses a built-in default policy until you point `CAP_POLICY` at your own file.

## Custom policies

Pick what the gate should let through, then save the result as a file and point `CAP_POLICY` at it:

<PolicyBuilder />

To write a policy by hand, start from this one. It's the [default policy](#the-default-policy) with two rules added at the top. The first lets every client reach the API and webhook paths, and the second lets one monitoring server reach the whole site:

```yaml
bots:
  - name: api
    path_regex: ^/(api|webhooks)/
    action: ALLOW
  - name: monitoring
    remote_addresses:
      - 203.0.113.7/32
    action: ALLOW
  - import: (cap)/bad-clients.yaml
  - import: (cap)/ai-crawlers.yaml
  - import: (cap)/signed-bots.yaml
    except:
      - signed-security
      - signed-ai-crawlers
      - signed-other
  - import: (cap)/search-engines.yaml
  - import: (cap)/fake-search-engines.yaml
  - import: (cap)/link-previews.yaml
  - import: (cap)/well-known.yaml
  - name: everyone
    path_regex: .*
    action: CHALLENGE
```

::: warning
Your file replaces the default policy, and a request that no rule matches passes without a check. Keep the `everyone` rule at the end, or the site is open to every client the other rules don't name.
:::

### Loading a policy {#policy-loading}

Save the policy as `policy.yaml` and point the gate at it:

::: code-group

```yaml [Docker Compose]
services:
  gate:
    image: ghcr.io/tiagozip/cap-gate
    environment:
      CAP_POLICY: /policy.yaml
    volumes:
      - ./policy.yaml:/policy.yaml:ro
```

```bash [Node.js]
CAP_POLICY=./policy.yaml npx @cap.js/gate
```

```js [In code]
capGate({ secret: process.env.CAP_GATE_SECRET, policy: "./policy.yaml" });
```

:::

On Cloudflare Workers, [the policy goes in `wrangler.toml`](./cloudflare-workers.md#settings) as text. The gate reads the policy once, so restart it after a change.

The gate doesn't start when the file is missing or isn't valid YAML. When a single rule is wrong, like one with a misspelled `action`, the gate skips that rule, logs a `skipping rule` warning at startup and loads the rest. Read the log after every change, because a skipped `CHALLENGE` or `DENY` rule lets through what it was meant to stop. In JavaScript the warning only shows up if you pass a [`log` function](./options.md#javascript-options).

To check the result, request one path you allowed and one you didn't, from a machine your rules don't name:

```bash
curl -sI https://example.com/api/ | grep -i x-cap-gate-action
curl -sI https://example.com/ | grep -i x-cap-gate-action
```

The first prints nothing, because your app answered. The second prints `x-cap-gate-action: CHALLENGE`. With nginx, Caddy or Traefik forward auth, the second is a redirect to `/.cap/` instead.

### Letting your own tools through {#own-tools}

Match on something a scraper can't copy. A user agent alone is easy to fake, so use a path that's public anyway, an address, or a header with a long random value that only your tool sends:

```yaml
  - name: feeds
    path_regex: ^/(rss|feed)\.xml$
    action: ALLOW
  - name: deploy-script
    headers_regex:
      X-Deploy-Key: ^<a long random value>$
    action: ALLOW
  - name: cors-preflight
    expression: method == "OPTIONS"
    action: ALLOW
```

Browsers send `OPTIONS` preflights without cookies, so a cross-origin API needs the last rule even for visitors who have a pass. Start each regex with `^`, because `/api/` on its own also matches `/blog/api/`. These rules go above the imports, next to `api` and `monitoring`.

### AI crawler blocking

The built-in `ai-crawlers.yaml` challenges AI training crawlers. To turn them away with a 403 instead, give its import an `action`, which replaces the action of every rule in the file:

```yaml
  - import: (cap)/ai-crawlers.yaml
    action: DENY
```

### Slowing down a flood {#rate-limit-recipe}

A [`rate_limit`](#rate-limits) rule stops matching once a client goes over the limit, so pair an `ALLOW` rule that has a limit with a rule that catches the rest. This gives each address 60 requests a minute to the API and blocks what's over that:

```yaml
  - name: api
    path_regex: ^/api/
    rate_limit:
      requests: 60
      per: 1m
    action: ALLOW
  - name: api-over-limit
    path_regex: ^/api/
    action: DENY
```

A limit on a `DENY` or `CHALLENGE` rule does the opposite. It stops the first requests and lets the rest move on to the next rule.

### Weights

`WEIGH` rules and thresholds let you challenge a request only when several signals add up. This rule adds 10 to any request without an `Accept-Language` header, and the thresholds challenge anything with a positive total at four times the usual difficulty. Every other request passes without a check:

```yaml
bots:
  - name: no-accept-language
    expression: '!("Accept-Language" in headers)'
    action: WEIGH
    weight:
      adjust: 10

thresholds:
  - name: low
    expression: weight <= 0
    action: ALLOW
  - name: high
    expression: weight > 0
    action: CHALLENGE
    challenge:
      difficulty: 4
```

`challenge.difficulty` works on rules and thresholds. A value of 2 or lower uses `CAP_DIFFICULTY`, and each step above 2 doubles it, up to 64 times at 8. It has no effect when a [capd](./index.md#capd-integration) key runs the check.

## Evaluation order

The gate checks the rules from top to bottom. A rule matches when every condition it has matches, and its `action` says what happens next:

1. An `ALLOW`, `DENY` or `CHALLENGE` rule that matches decides the request, and the gate stops reading.
2. A `WEIGH` rule that matches adds its weight to the request and the gate keeps reading. Weights let several weak signals add up to a decision.
3. If no rule decides and the policy has `thresholds`, the first threshold that matches the total weight decides. If none matches, the request is challenged.
4. If no rule decides and there are no thresholds, the request passes when its weight is 0 or lower, and is challenged otherwise.

A request that matches no rule at all passes. The default policy ends with a rule that challenges every request, so nothing reaches that point.

A challenged request that already has a valid pass goes through, as long as the pass is within its [usage limits](./index.md#passes).

## The default policy

The gate's built-in policy imports seven rule files that ship with it, then challenges every request that none of them allowed:

```yaml
bots:
  - import: (cap)/bad-clients.yaml
  - import: (cap)/ai-crawlers.yaml
  - import: (cap)/signed-bots.yaml
    except:
      - signed-security
      - signed-ai-crawlers
      - signed-other
  - import: (cap)/search-engines.yaml
  - import: (cap)/fake-search-engines.yaml
  - import: (cap)/link-previews.yaml
  - import: (cap)/well-known.yaml
  - name: everyone
    path_regex: .*
    action: CHALLENGE

status_codes:
  CHALLENGE: 200
  DENY: 403
```

The default policy never blocks a request. To block a group instead, give its import `action: DENY`, or pick **Block** in the builder above. Each file is listed under [built-in rules](#imports). AI tools that fetch a page because a person asked, like ChatGPT's browsing, send a browser user agent and get the verification page like any browser.

## Built-in rules {#imports}

`import:` loads a list of rules from another file. Paths are relative to the importing file, and `(cap)/` points at the rule files that ship with the gate. An import can take `only` or `except` with rule names to load part of a file, plus `action` or `rate_limit` to replace those fields on every rule it loads:

| File | What it does |
| --- | --- |
| `(cap)/bad-clients.yaml` | Challenges headless browsers, like HeadlessChrome, PhantomJS and Lightpanda, and domain-fronted requests. |
| `(cap)/ai-crawlers.yaml` | Challenges crawlers that collect AI training data, like GPTBot, ClaudeBot and CCBot. |
| `(cap)/search-engines.yaml` | Allows Googlebot, Bingbot, Applebot and DuckDuckBot when the address is in the engine's published IP ranges. Allows YandexBot and Baiduspider when the address's reverse DNS belongs to the engine and resolves back to the address. |
| `(cap)/fake-search-engines.yaml` | Challenges clients that use a search engine's name without coming from its addresses. |
| `(cap)/signed-bots.yaml` | Allows bots with a valid Web Bot Auth signature, one rule per category, within a rate limit. See [signed bots](#signed-bots). |
| `(cap)/link-previews.yaml` | Allows link preview bots when the gate can verify their address. See [allowed bots](#identified-bots). |
| `(cap)/well-known.yaml` | Allows `/.well-known/`, favicons, `apple-touch-icon` files, `/robots.txt` and sitemaps. |

### Signed bots {#signed-bots}

`signed-bots.yaml` has one rule for each category of bots that sign their requests with [Web Bot Auth](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/). The list comes from Cloudflare's bot directory plus operators Cap adds, like AhrefsBot, DuckDuckBot and Naver's Yeti. Each rule allows up to 20 requests a minute per address and 300 a minute in total.

| Rule | Category |
| --- | --- |
| `signed-search` | Search engines |
| `signed-assistants` | AI assistants and agents acting for a person |
| `signed-previews` | Link previews and feed readers |
| `signed-seo` | SEO tools |
| `signed-monitoring` | Monitoring and analytics |
| `signed-security` | Security scanners |
| `signed-research` | Research crawlers |
| `signed-commerce` | Ads and shopping |
| `signed-ai-crawlers` | AI training crawlers |
| `signed-other` | Everything else |

The default policy loads every category except `signed-security`, `signed-ai-crawlers` and `signed-other`, so those get the verification page. To block a category, replace the `signed-bots.yaml` import in your policy with two, one for the category and one for the rest:

```yaml
  - import: (cap)/signed-bots.yaml
    only: signed-seo
    action: DENY
  - import: (cap)/signed-bots.yaml
    except:
      - signed-seo
      - signed-security
      - signed-ai-crawlers
      - signed-other
```

The gate never downloads anything from a bot's own domain. The bot list, the operators' signing keys and the search engines' IP ranges come in one feed from `feed.trycap.dev`, refreshed every hour, and the gate ships with a copy for when the feed can't be reached. [`CAP_FEED_URL`](./options.md) changes or turns off the feed.

### Allowed bots {#identified-bots}

`signed-bots.yaml`, `search-engines.yaml` and `link-previews.yaml` allow a bot only when the gate can prove who sent the request. A bot that only names itself in its user agent gets the verification page like any browser.

| Bot | How the gate checks it |
| --- | --- |
| Signed bots | A valid Web Bot Auth signature from an operator in an allowed [category](#signed-bots) |
| Discordbot | Discord's published IP list |
| Twitterbot | X's published IP ranges |
| facebookexternalhit and WhatsApp | Meta's published geofeed |
| LinkedInBot and Pinterestbot | Reverse DNS on the operator's domain that resolves back to the address |
| TelegramBot | Telegram's published IP list |
| Iframely | Iframely's published IP lists |

Slack, Microsoft Teams and Apple Messages publish no way to check their link preview requests, so their previews show the verification page. Apple Messages fetches previews from the sender's device. To let one of them through anyway, add a rule that matches its user agent, knowing that anyone can send that user agent.

`fake-search-engines.yaml` challenges clients that claim a search engine's name, like Googlebot or bingbot, without coming from that engine. It has to come after `search-engines.yaml`, so the real engines match first.

## Rule fields

A rule has a `name`, an `action`, and one or more conditions. It matches when every condition matches.

| Field | Matches |
| --- | --- |
| `user_agent_regex` | The `User-Agent` header. |
| `path_regex` | The path, without the query string. |
| `headers_regex` | A map of header names to regexes. Every header has to be present and match. |
| `remote_addresses` | A list of CIDRs, checked against the visitor's address. |
| `remote_addresses_url` | One or more URLs of CIDR lists, as plain text or as the `prefixes` JSON that Google, Bing and Apple publish. See [IP lists](#ip-lists). |
| `web_bot_auth` | A list of `https://` origins. The request needs a valid Web Bot Auth signature whose `Signature-Agent` is one of them. The gate fetches signing keys from these origins unless the feed already has them. |
| `signed_agents` | One or more [signed bot categories](#signed-bots), or `all`. The request needs a valid Web Bot Auth signature from an operator in them. |
| `remote_addresses_feed` | One or more IP lists from the feed: `google`, `bing`, `apple`, `duckduckgo`, `discord`, `meta`, `telegram` or `iframely`. |
| `expression` | An [expression](#expressions), or `all:` and `any:` lists of them. |
| `rate_limit` | `requests` and `per`, like `20` and `1m`, plus an optional `total`. See [rate limits](#rate-limits). A rule needs another condition next to it. |

| Field | Value |
| --- | --- |
| `action` | `ALLOW`, `DENY`, `CHALLENGE` or `WEIGH`. |
| `weight.adjust` | For `WEIGH` rules, the number added to the request's weight. It can be negative. |
| `challenge.difficulty` | For `CHALLENGE` rules and thresholds, how much harder the proof of work is. |

Many servers read `//login`, `/%6Cogin` and `/login;x` as `/login`, so `path_regex` and `path` in expressions are checked against both the path as sent and its plain form. A rule that restricts, like `CHALLENGE` or `DENY`, matches when either form does, and an `ALLOW` rule only when both do. Matching is case sensitive. If your server isn't, start the regex with `(?i)`. A regex matches anywhere in the value unless you anchor it with `^` and `$`.

Top-level `status_codes` sets the HTTP status of the verification page and the block page. The defaults are 200 for `CHALLENGE` and 403 for `DENY`. Forward auth checks always answer 401 and 403, whatever you set here.

The gate has no `geoip` or `asns` conditions and skips a rule that uses them.

### IP lists and rate limits {#ip-lists}

<span id="rate-limits"></span>

The gate downloads each `remote_addresses_url` list when the policy loads and again every 24 hours. If a refresh fails, the rule keeps the ranges it last loaded and the gate retries 5 minutes later. The rule matches nothing only when the first download fails.

A `rate_limit` rule matches only while the visitor's address has made no more than `requests` matching requests in the window, and all visitors together no more than `total`. `per` is `1m` unless you set it, and IPv6 addresses count by /64. Past the limit the request [moves on to the next rule](#rate-limit-recipe). Counts are kept in memory on each instance.

## Expressions

Expressions are a small subset of CEL. They can use these variables:

| Variable | Value |
| --- | --- |
| `userAgent` | The `User-Agent` header. |
| `path` | The path, without the query string. |
| `method` | The HTTP method. |
| `host` | The requested host. |
| `remoteAddress` | The visitor's address. |
| `headers` | The request headers. Use `headers["Name"]` to read one and `"Name" in headers` to test for it. |
| `query` | The query string parameters. |
| `weight` | The total weight, in thresholds only. |

Expressions support `==`, `!=`, `<`, `<=`, `>`, `>=`, `in`, `&&`, `||` and `!`. Strings have the methods `contains`, `startsWith`, `endsWith`, `matches`, `size` and `lowerAscii`, like `userAgent.lowerAscii().contains("bot")`. List literals, arithmetic and `? :` aren't supported, and the gate skips a rule that uses them.

`verifyFCrDNS(remoteAddress, "regex")` checks forward-confirmed reverse DNS. It passes when the address's reverse DNS name matches the regex and that name resolves back to the address.
