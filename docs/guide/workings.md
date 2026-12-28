---
title: "How Proof-of-Work CAPTCHAs Work"
description: "How Cap tells people from bots: the path from the widget to your server, what the browser check and the computation each catch, and what gets past both."
---

# How Cap works

For each submission, the visitor's browser runs a small script made for that one challenge and does a computation that takes about half a second on a laptop. The script shows that a real browser is there, and the computation makes thousands of submissions expensive. [Some bots still get past both](#what-cap-can-t-stop).

## Request flow

<RequestFlow />

1. When the widget is visible on the page, it asks your Cap server for a challenge. The server replies with a signed challenge and, unless you turned the browser check off, a script it just generated, which the widget runs in an iframe.
2. The browser does the computation in background threads, starting [shortly after the visitor's first interaction](./widget.md#when-it-fetches-and-solves) or on the click.
3. The widget sends both answers to the Cap server, which checks them.
4. If they pass, the server issues a one-time token, and the widget puts it in a hidden `cap-token` field in your form.
5. Your backend sends the token to `/siteverify` before it accepts the form. Without this step, a bot can skip the widget and post straight to your form.

## Checks

| Check | What it shows | What passes it alone |
| --- | --- | --- |
| [Browser check](./instrumentation.md) | The script ran in a real browser page. It can also look for automation tools and AI agents, and record how the pointer and keyboard reached the widget. | A real browser, at almost no cost, so a bot could run it all day. |
| [Computation](./hashwx.md) | The device spent the processing time. A consumer graphics card gains only about 2 times over a desktop CPU on HashWX, Cap's default, against about 150 times on SHA-256. | A script with no browser, if it does the work. |

Together, they make an attacker run a real browser and pay for the computation on every solve:

| Who sends the form | What happens |
| --- | --- |
| A script that posts straight to your form | Your backend rejects it, because it has no token. |
| A script that solves the computation without a browser | The browser check fails, unless the script also imitates a browser page well enough. |
| A browser run by Playwright, Puppeteer or Selenium | Cap flags the signs of automation it finds, or blocks the solve if you [turn blocking on](./instrumentation.md#automated-browser-detection). |
| An AI agent using a browser | Cap flags the agents it recognizes, or blocks them if you [turn blocking on](./instrumentation.md#ai-agent-detection). |
| An automated browser rebuilt to hide its automation | It can pass, and pays for the computation each time. |
| A person paid to fill in forms | They pass, and their device pays for the computation each time. |

## Cost to a spammer {#proof-of-work-economics}

Any CAPTCHA can be solved by models or by paid people, so Cap also controls what each solve costs. Suppose a spammer pays $1 to send 10,000 messages and earns $10 from them. If Cap raises the cost of those 10,000 messages to $100, the campaign loses money. A visitor filling in one form pays about half a second of CPU time on a laptop, and never sees a puzzle.

This technique is called proof of work, and [Hashcash](https://www.researchgate.net/publication/2482110_Hashcash_-_A_Denial_of_Service_Counter-Measure) proposed the same trade for email in 1997.

## Limits {#what-cap-can-t-stop}

Everything Cap checks runs on the visitor's machine, so an attacker who is willing to pay can pass every check, with people solving by hand or with a browser rebuilt to hide its automation. The computation still charges for each solve, which is often enough to make the attack unprofitable.

Against a paying attacker you need reputation, which means noticing that one network, account or device is behind too many submissions and slowing it down or blocking it. [capd](./capd/index.md) does this with rate limits, rules, IP and network data, and [account checks](./capd/accounts.md). With the [core library](./capjs-core.md), that part is up to your own backend.

## Privacy

Cap sets no cookies and has no client-side telemetry. Challenges, tokens and stats stay on your server. With behavior scoring on, the widget sends your server the visitor's pointer movement and key timing, but never which keys were pressed or what was typed. The widget calls the endpoint you give it, and loads its WebAssembly files from jsDelivr unless you [self-host them](./widget.md#self-hosting-the-widget). For GDPR, CCPA and accessibility, see [compliance](./compliance.md).

<script setup>
import RequestFlow from "../.vitepress/diagrams/RequestFlow.vue";
</script>
