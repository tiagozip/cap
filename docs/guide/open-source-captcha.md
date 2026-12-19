---
title: "Best Open-Source CAPTCHA Options in 2026"
description: "Open-source, self-hosted CAPTCHA options compared: Cap, ALTCHA, mCAPTCHA and Anubis, with their licenses, architecture and what each one protects."
faq:
  - q: What is the best open-source CAPTCHA?
    a: "Cap if you want a server, a dashboard and a second check on top of proof of work. ALTCHA if you want a small widget and will write the server side yourself."
  - q: Can I self-host CAPTCHA?
    a: "Yes. Cap's server, capd, runs with Docker Compose as one container plus Valkey, idles at about 30 MB of memory and fits on a $5 VPS."
  - q: Is Cap free?
    a: "Yes. Cap is licensed under Apache 2.0 and has no paid tier or request quota."
  - q: Is Cap better than ALTCHA?
    a: "They suit different setups. Cap includes a server, dashboard, instrumentation challenges and solve progress in the widget. The open-source ALTCHA is a smaller library that leaves the backend to you."
  - q: Does open-source CAPTCHA protect privacy?
    a: "It lets you check the privacy claims yourself. When you host the CAPTCHA, visitor data stays on your servers, and you can read the code to confirm what it collects."
---

# Best open-source CAPTCHA options in 2026

Cap is a free, open-source, self-hosted CAPTCHA licensed under Apache 2.0. It uses proof of work and [instrumentation challenges](./instrumentation.md) instead of visual puzzles. The other open-source options are **ALTCHA**, a small proof-of-work library, **mCAPTCHA**, a proof-of-work CAPTCHA that is still before version 1.0, and **Anubis**, a proof-of-work check for whole sites.

## Open-source definition

A public repository for the widget isn't enough on its own. For bot protection, open source matters when you can read and run the parts that decide who passes:

- **Published client and server code** under an OSI-approved license, so you can read the challenge logic.
- **Verification you can host**, so whether a visitor passes never depends on a vendor's API being up or affordable.
- **No hidden requests to a vendor**, which you can confirm by reading the code.

Some commercial CAPTCHAs publish their client code and keep the server proprietary. FriendlyCaptcha, for example, publishes its client code, but its server is proprietary.

## Self-hosting benefits

- **Privacy.** Visitor data doesn't reach a vendor, which makes GDPR and CCPA questions easier to answer. The details are under [compliance](./compliance.md).
- **No quotas or per-request fees.** A traffic spike or a bot flood doesn't raise your bill.
- **No vendor changes.** A vendor can't change your pricing or shut the service down.
- **Control.** You set the challenge difficulty per site key instead of relying on a remote model's verdict.
- **Availability.** Your forms keep working when a third-party challenge endpoint has an outage.

## Options

### Cap

Cap is an open-source CAPTCHA licensed under Apache 2.0. Its widget is a web component whose script is about 20 KB gzipped. Its server, [capd](./capd/index.md), runs in one Docker container next to Valkey, has a REST API and a dashboard for several site keys, and provides a `/siteverify` endpoint that takes the same fields as reCAPTCHA's.

Cap checks visitors in two ways. The first is a GPU-resistant [HashWX proof of work](./hashwx.md), and the second is a set of [instrumentation challenges](./instrumentation.md) that check for a real browser. A bot that gets past one still has to pass the other. The widget protects single actions like forms, and [Cap Gate](./gate/index.md) puts the same check in front of a whole site.

If you'd rather not run capd, [capjs-core](./capjs-core.md) is a server library that creates and checks challenges inside your own service. It doesn't need persistent storage and runs on Cloudflare Workers, AWS Lambda and other edge platforms.

- **License:** Apache 2.0, client and server
- **Mechanism:** proof of work and instrumentation
- **Deployment:** a Docker container, with the widget from a CDN or your own server
- **Suits:** teams that want a self-hosted CAPTCHA service with a dashboard

### ALTCHA

ALTCHA is a proof-of-work widget licensed under MIT that you connect to your own backend. The open-source version has no dashboard and no standalone server, and its machine-learning second layer is part of the paid Sentinel product.

- **License:** MIT for the widget
- **Mechanism:** proof of work
- **Suits:** developers who want a small library and will build the server side themselves

More detail is in [Cap vs ALTCHA](./alternatives/altcha.md).

### mCAPTCHA

mCAPTCHA uses the same variable-difficulty proof-of-work idea. Its core is licensed under AGPL-3.0, and its client libraries use permissive licenses. It is still before version 1.0, releases are infrequent, and its widget bundle is larger than Cap's or ALTCHA's.

More detail is in [Cap vs mCAPTCHA](./alternatives/mcaptcha.md).

### Anubis

Anubis is an open-source proof-of-work check that sits in front of a whole site or path at the reverse proxy, mainly to stop AI crawlers. It isn't a form CAPTCHA and doesn't include a standalone verification server. You can run Anubis in front of a site and put Cap's widget on the forms inside it.

More detail is in [Cap vs Anubis](./alternatives/anubis.md).

## Comparison

| | Cap | ALTCHA | mCAPTCHA | Anubis |
| :-- | :-- | :-- | :-- | :-- |
| License | Apache 2.0 | MIT for the widget | AGPL | MIT |
| Actively maintained | ✅ | ✅ | 🟨 Before 1.0, infrequent releases | ✅ |
| Mechanism | Proof of work and instrumentation | Proof of work | Proof of work | Proof of work |
| Scope | Forms and APIs with the widget, whole sites with [Cap Gate](./gate/index.md) | Forms and APIs | Forms and APIs | Whole sites |
| Self-hosted server and dashboard | ✅ | ❌ | ✅ | ❌ |
| reCAPTCHA-compatible `/siteverify` | ✅ | ❌ | ❌ | ❌ |
| Widget size, gzipped | About 20 KB | About 37 KB for 3.8.0 | Larger | Not applicable |
| GPU-resistant proof of work | ✅ [HashWX](./hashwx.md) | ❌ | ❌ | ❌ |

## Choosing a CAPTCHA

- If you want a service you deploy once and manage from a dashboard, use Cap with capd. The [quickstart](./index.md) sets it up.
- If you want the smallest dependency and will write the backend code yourself, use [capjs-core](./capjs-core.md) or ALTCHA.
- If your problem is scrapers across a whole site rather than form spam, use [Cap Gate](./gate/index.md) or Anubis.
- If you're leaving reCAPTCHA or hCaptcha, Cap's `/siteverify` takes the same fields, so you can [migrate from reCAPTCHA](./alternatives/migrate-from-recaptcha.md) by swapping the widget and the URL.

## FAQ

### What is the best open-source CAPTCHA?

Cap if you want a server, a dashboard and a second check on top of proof of work. ALTCHA if you want a small widget and will write the server side yourself.

### Can I self-host CAPTCHA?

Yes. Cap's server, capd, runs with Docker Compose as one container plus Valkey, idles at about 30 MB of memory and fits on a $5 VPS.

### Is Cap free?

Yes. Cap is licensed under Apache 2.0 and has no paid tier or request quota.

### Is Cap better than ALTCHA?

They suit different setups. Cap includes a server, dashboard, instrumentation challenges and solve progress in the widget. The open-source ALTCHA is a smaller library that leaves the backend to you.

### Does open-source CAPTCHA protect privacy?

It lets you check the privacy claims yourself. When you host the CAPTCHA, visitor data stays on your servers, and you can read the code to confirm what it collects.

## See also

- [Best CAPTCHA alternatives in 2026](./best-captcha-alternatives.md)
- [Feature comparison](./alternatives.md)
- [How Cap works](./workings.md)
- [Live demo](./demo.md)
