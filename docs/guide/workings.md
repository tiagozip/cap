---
description: "How a Cap challenge travels from the widget to your server, what proof of work and instrumentation each prove, and what Cap can't stop."
---

# How Cap works

Cap doesn't try to decide whether a visitor is human. It makes every submission cost some computation, which is cheap for one visitor and expensive for someone sending thousands, and it checks that the computation ran in a real browser.

## Request flow

1. When the widget is visible on the page, it asks your server for a challenge. The server replies with a signed challenge and, in most setups, an instrumentation script, which the widget starts in an iframe.
2. The browser solves the proof of work in Web Workers with WebAssembly, starting on the visitor's first interaction or on the click, depending on the [challenge type](./widget.md#when-it-fetches-and-solves).
3. The widget posts the solutions and the instrumentation result to the server, which checks both.
4. If everything passes, the server issues a single-use token, and the widget puts it in a hidden `cap-token` field in your form.
5. Your backend sends that token to `/siteverify` before it trusts the submission.

## Proof of work economics

Any CAPTCHA can be solved, by models or by paid people, so Cap controls what each solve costs instead.

Suppose a spammer pays $1 to send 10,000 messages and earns $10 from them. If Cap raises the cost of those 10,000 messages to $100, the campaign loses money. A visitor filling in one form pays about half a second of CPU time on a laptop, and never sees a puzzle.

The idea comes from [Hashcash](https://www.researchgate.net/publication/2482110_Hashcash_-_A_Denial_of_Service_Counter-Measure), which proposed the same trade for email in 1997.

## Checks

Cap runs two checks on every challenge, and each one covers a gap in the other:

| Check | Proves | Weakness on its own |
| --- | --- | --- |
| Proof of work | The client spent the computation. With SHA-256, a consumer GPU clears about 150 times as many challenges per second as a desktop CPU. [HashWX](./hashwx.md), Cap's default, brings that ratio down to about 2. | A script without a browser can solve it. |
| [Instrumentation](./instrumentation.md) | The computation ran in a browser. A freshly generated script does arithmetic through the DOM, and it can also look for automation tools and AI agents and record how the pointer and keyboard reached the widget. | A real browser passes it at almost no cost. |

With both checks, an attacker has to run a real browser and pay for the computation on every solve.

## Limits {#what-cap-can-t-stop}

Everything Cap checks runs on the visitor's machine, so an attacker who is willing to pay can pass every check. A farm of people solving by hand passes every check, and so does an automated real browser that someone has rebuilt to hide its automation. Proof of work still charges each of those solves, which is often enough to make the attack unprofitable, but it doesn't make it impossible.

The defense that holds up against a paying attacker is reputation: noticing that one network, one account or one device is behind too many submissions, and making its puzzles harder or blocking it. [capd](./capd/index.md) does this with rate limits, rules, IP and network data, and [account checks](./capd/accounts.md) that raise difficulty for the networks behind failed logins. If you use the [core library](./capjs-core.md) directly, that part is up to your own backend.

## Privacy

Cap sets no cookies and has no client-side telemetry. Challenges, tokens and stats stay on your server. With behavior scoring on, the widget sends your server the visitor's pointer movement and key timing, but never which keys were pressed or what was typed. The widget calls the endpoint you give it, and loads its WebAssembly files from jsDelivr unless you [self-host them](./widget.md#self-hosting-the-widget). For GDPR, CCPA and accessibility, see [compliance](./compliance.md).
