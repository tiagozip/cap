---
description: "How Cap tells people from bots: the path from the widget to your server, what the browser check and the computation each catch, and what gets past both."
---

# How Cap works

Cap makes the visitor's browser do two things for each submission. The browser runs a small script that your server wrote for that one challenge, and it does a computation that takes about half a second on a laptop. The script shows that a real browser is there, and the computation makes sending thousands of submissions expensive.

Neither one shows that a person is there. Cap makes bots easier to recognize and more expensive to run, and some still [get past it](#what-cap-can-t-stop).

## Request flow

<RequestFlow />

1. When the widget is visible on the page, it asks your Cap server for a challenge. The server replies with a signed challenge and, in most setups, a script it has just generated. The widget starts that script in an iframe.
2. The browser does the computation in background threads, starting [shortly after the visitor's first interaction](./widget.md#when-it-fetches-and-solves) or on the click.
3. The widget sends both answers to the Cap server, which checks them.
4. If they pass, the server issues a token, and the widget puts it in a hidden `cap-token` field in your form.
5. When the form arrives, your backend sends the token to `/siteverify` before it does anything with the submission. A token works once.

The last step is what protects you. A bot can skip the widget and post straight to your form, and only your backend can notice that the token is missing.

## Checks

Each check covers a gap in the other:

| Check | What it shows | What passes it alone |
| --- | --- | --- |
| [Browser check](./instrumentation.md) | The script ran in a real browser page. It can also look for automation tools and AI agents, and record how the pointer and keyboard reached the widget. | A real browser, at almost no cost, so a bot could run it all day. |
| [Computation](./hashwx.md) | The device spent the processing time. A consumer graphics card gains only about 2 times over a desktop CPU on HashWX, Cap's default, against about 150 times on SHA-256. | A script with no browser, if it does the work. |

With both, an attacker has to run a real browser and pay for the computation on every solve.

| Who sends the form | What happens |
| --- | --- |
| A script that posts straight to your form | Your backend rejects it, because it has no token. |
| A script that solves the computation without a browser | The browser check fails, unless the script also imitates a browser page well enough. |
| A browser run by Playwright, Puppeteer or Selenium | Cap flags the signs of automation it finds, or blocks the solve if you [turn blocking on](./instrumentation.md#automated-browser-detection). |
| An AI agent using a browser | Cap flags the agents it recognizes, or blocks them if you [turn blocking on](./instrumentation.md#ai-agent-detection). |
| An automated browser rebuilt to hide its automation | It can pass, and pays for the computation each time. |
| A person paid to fill in forms | They pass, and their device pays for the computation each time. |

## Cost to a spammer {#proof-of-work-economics}

Any CAPTCHA can be solved, by models or by paid people, so Cap also controls what each solve costs.

Suppose a spammer pays $1 to send 10,000 messages and earns $10 from them. If Cap raises the cost of those 10,000 messages to $100, the campaign loses money. A visitor filling in one form pays about half a second of CPU time on a laptop, and never sees a puzzle.

This technique is called proof of work. [Hashcash](https://www.researchgate.net/publication/2482110_Hashcash_-_A_Denial_of_Service_Counter-Measure) proposed the same trade for email in 1997.

## Limits {#what-cap-can-t-stop}

Everything Cap checks runs on the visitor's machine, so an attacker who is willing to pay can pass every check. A farm of people solving by hand does, and so does an automated real browser that someone has rebuilt to hide its automation. The computation still charges each of those solves, which is often enough to make the attack unprofitable, but it doesn't make it impossible.

What holds up against a paying attacker is reputation, which means noticing that one network, one account or one device is behind too many submissions, and making its challenges harder or blocking it. [capd](./capd/index.md), the Cap server, does this with rate limits, rules, IP and network data, and [account checks](./capd/accounts.md) that raise difficulty for the networks behind failed logins. If you use the [core library](./capjs-core.md) without capd, that part is up to your own backend.

## Privacy

Cap sets no cookies and has no client-side telemetry. Challenges, tokens and stats stay on your server. With behavior scoring on, the widget sends your server the visitor's pointer movement and key timing, but never which keys were pressed or what was typed. The widget calls the endpoint you give it, and loads its WebAssembly files from jsDelivr unless you [self-host them](./widget.md#self-hosting-the-widget). For GDPR, CCPA and accessibility, see [compliance](./compliance.md).

<script setup>
import RequestFlow from "../.vitepress/diagrams/RequestFlow.vue";
</script>
