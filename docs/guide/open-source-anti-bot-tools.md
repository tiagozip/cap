---
title: "Best Open-Source Tools to Block AI Scrapers in 2026"
description: "Self-hosted, open-source anti-bot tools compared for blocking AI scrapers: Cap Gate, Anubis, CrowdSec, BunkerWeb and Coraza, with licenses and setup."
faq:
  - q: What is the best open-source tool to block AI scrapers?
    a: "Cap Gate if you want a proof of work and a browser check in front of a whole site. Anubis if some of your visitors browse without JavaScript. CrowdSec if you also want attacks in your logs to turn into IP blocks."
  - q: Can I block AI scrapers without Cloudflare?
    a: "Yes. Cap Gate, Anubis, CrowdSec, BunkerWeb and Coraza all run on your own server, and your traffic doesn't pass through a third-party proxy."
  - q: Is robots.txt enough to stop AI scrapers?
    a: "No. robots.txt is a request that a crawler can ignore. To enforce it, you need something that refuses or challenges the request."
  - q: Will blocking AI scrapers hurt my search ranking?
    a: "Not if search crawlers still get through. Cap Gate lets Googlebot, Bingbot, Applebot and DuckDuckBot in after checking that they come from the IP ranges their owners publish."
  - q: Does proof of work stop AI scrapers?
    a: "It stops scrapers that don't run JavaScript and charges CPU time to the ones that do. A scraper with a real browser can still pay for it, which is why Cap Gate also checks the browser."
---

# Best open-source tools to block AI scrapers in 2026

Cap Gate is the best fit if you want scrapers to pass both a proof of work and a browser check before they reach your site. Pick Anubis if some of your visitors browse without JavaScript, CrowdSec if you want to block attackers by IP as well, BunkerWeb if you want a whole web server with a firewall, and Coraza if you want to write firewall rules yourself. All five are open source and run on your own server.

::: tip Bias
Cap's maintainers wrote this comparison. Each entry says where another tool fits better.
:::

## Comparison

| | Cap Gate | Anubis | CrowdSec | BunkerWeb | Coraza |
| :-- | :-- | :-- | :-- | :-- | :-- |
| License | Apache 2.0 | MIT | MIT | AGPL-3.0 | Apache 2.0 |
| What it is | Verification page | Verification page | Log analysis, IP blocking and firewall | Web server with a firewall | Firewall engine |
| Proof of work | ✅ GPU-resistant [HashWX](./hashwx.md) | ✅ SHA-256 | ✅ | 🟨 By connecting Cap, ALTCHA or mCaptcha | ❌ |
| Checks for automated browsers | ✅ [Instrumentation](./instrumentation.md) | 🟨 By user agent and headers | ✅ Device fingerprint | 🟨 Depends on the challenge | ❌ |
| Works without JavaScript | ❌ | ✅ | ❌ For the challenge | 🟨 With the cookie challenge | ✅ |
| Also protects single forms | ✅ With the [Cap widget](./widget.md) | ❌ | 🟨 By path | 🟨 | ❌ |

## How to choose

Scrapers fall into three groups, and each needs a different answer.

| Scraper | What stops it |
| :-- | :-- |
| Names itself honestly, like GPTBot or CCBot | A user agent rule. Every tool here can do it. |
| Pretends to be Chrome but is only an HTTP client | A JavaScript challenge, unless someone rewrites the challenge for that client. |
| Runs a real browser with Playwright or Puppeteer | A check for automated browsers, plus a cost for each solve. |

IP blocking helps least against scrapers that spread their requests over residential proxies, because each address sends too few requests to stand out.

## Options

### Cap Gate

[Cap Gate](./gate/index.md) shows a short verification page before visitors reach your site. The browser solves a proof of work in about a second without a click while a script checks that the browser is real. A visitor who passes gets a signed cookie that lasts 7 days by default. Set `CAP_BLOCK_AUTOMATED_BROWSERS` to also fail Playwright, Puppeteer and Selenium, and `CAP_BLOCK_AGENTS` to fail AI browser agents.

By default the gate challenges AI training crawlers such as GPTBot, ClaudeBot and CCBot, along with every client it can't identify. It lets verified search engines and link previews through. You can [deny AI crawlers](./gate/policies.md#imports) instead, or send the ones that ignore your rules into [a maze of generated pages](./gate/maze.md).

It runs as a reverse proxy, behind nginx, Caddy or Traefik, on Cloudflare Workers, or as middleware in your app. This puts it in front of an app on port 3000:

```bash
docker run -d -p 8923:8923 \
  --add-host=host.docker.internal:host-gateway \
  -e TARGET=http://host.docker.internal:3000 \
  -e CAP_GATE_SECRET="$(openssl rand -hex 32)" \
  ghcr.io/tiagozip/cap-gate
```

- **Suits:** sites that scrapers with real browsers visit, and sites that also need a CAPTCHA on their forms.
- **Tradeoffs:** visitors need JavaScript, and you have to [allow your own APIs, webhooks and feeds](./gate/index.md#going-live) before you go live.

### Anubis

[Anubis](https://github.com/TecharoHQ/anubis) is a verification page that runs as a reverse proxy and was made to stop AI crawlers. It gives each request a weight and picks a challenge from it, which can be a SHA-256 proof of work or a page that refreshes itself without JavaScript.

- **Suits:** sites whose visitors turn JavaScript off.
- **Tradeoffs:** a GPU computes SHA-256 [about 150 times faster](./hashwx.md#comparison-with-sha-256) than a CPU, and Anubis doesn't have a widget for single forms.

More detail is in [Cap vs Anubis](./alternatives/anubis.md).

### CrowdSec

[CrowdSec](https://www.crowdsec.net/bot-detection) reads your server's logs, bans addresses that behave like attackers and receives a blocklist built from what other CrowdSec users report. Its firewall component can also show a proof-of-work challenge that collects a device fingerprint.

- **Suits:** servers that also face brute force attempts and vulnerability scans.
- **Tradeoffs:** it has more parts to run, because a separate component enforces the decisions on your web server.

You can run it next to Cap Gate. CrowdSec drops the addresses it already knows, and the gate checks everyone else.

### BunkerWeb

[BunkerWeb](https://docs.bunkerweb.io/latest/features/#antibot) is a web server based on nginx with a firewall built in. Its antibot feature is off by default and lets you choose a challenge, and one of the choices is Cap, listed as Cap.js.

- **Suits:** people who are setting up a new reverse proxy and want security settings included.
- **Tradeoffs:** it replaces your current web server, or sits in front of it.

### Coraza

[Coraza](https://www.coraza.io/) is a web application firewall engine from OWASP that runs the OWASP Core Rule Set. It matches requests against rules to stop attacks like SQL injection. It has no challenge page, so a scraper that sends normal-looking requests passes.

- **Suits:** teams that need a firewall inside a Go service, Caddy or Envoy.
- **Tradeoffs:** you need another tool from this list for scrapers.

## Before you block anything

- **Keep search engines in.** Check how the tool verifies Googlebot. A rule that only reads the user agent also lets in every scraper that copies it.
- **Decide about AI search separately.** The crawlers that train models and the ones that fetch pages for AI answers use different user agents. Blocking both also removes your site from those answers.
- **Close the side door.** A scraper that finds your app's own address or port skips whatever you put in front of it.

## FAQ

### What is the best open-source tool to block AI scrapers?

Cap Gate if you want a proof of work and a browser check in front of a whole site. Anubis if some of your visitors browse without JavaScript. CrowdSec if you also want attacks in your logs to turn into IP blocks.

### Can I block AI scrapers without Cloudflare?

Yes. Cap Gate, Anubis, CrowdSec, BunkerWeb and Coraza all run on your own server, and your traffic doesn't pass through a third-party proxy.

### Is robots.txt enough to stop AI scrapers?

No. `robots.txt` is a request that a crawler can ignore. To enforce it, you need something that refuses or challenges the request.

### Will blocking AI scrapers hurt my search ranking?

Not if search crawlers still get through. Cap Gate lets Googlebot, Bingbot, Applebot and DuckDuckBot in after checking that they come from the IP ranges their owners publish.

### Does proof of work stop AI scrapers?

It stops scrapers that don't run JavaScript and charges CPU time to the ones that do. A scraper with a real browser can still pay for it, which is why Cap Gate also checks the browser.

## See also

- [Set up Cap Gate](./gate/index.md)
- [Privacy-first bot protection](./privacy-first-bot-protection.md)
- [Open-source CAPTCHA options](./open-source-captcha.md)
