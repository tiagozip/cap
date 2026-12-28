---
title: "Best Open-Source, Self-Hosted CAPTCHAs in 2026"
description: "Open-source, self-hosted CAPTCHA options compared: Cap, ALTCHA, mCAPTCHA and Anubis, with their licenses, architecture and what each one protects."
faq:
  - q: What is the best open-source CAPTCHA?
    a: "Cap if you want a server, a dashboard and a second check on top of proof of work. ALTCHA if you want a widget and a library for your own backend."
  - q: Can I self-host CAPTCHA?
    a: "Yes. Cap's server, capd, runs with Docker Compose as one container plus Valkey, idles at about 30 MB of memory and fits on a $5 VPS."
  - q: Is Cap free?
    a: "Yes. Cap is licensed under Apache 2.0 and has no paid tier or request quota."
  - q: Is Cap better than ALTCHA?
    a: "They suit different setups. Cap includes a server, dashboard, instrumentation challenges and solve progress in the widget. The open-source ALTCHA is a widget with libraries for your own backend, in more languages than Cap has."
  - q: Does open-source CAPTCHA protect privacy?
    a: "It lets you check the privacy claims yourself. When you host the CAPTCHA, visitor data stays on your servers, and you can read the code to confirm what it collects."
---

# Best open-source CAPTCHA options in 2026

Cap is a free, open-source, self-hosted CAPTCHA licensed under Apache 2.0. It uses proof of work and [instrumentation challenges](./instrumentation.md) instead of visual puzzles. The other open-source options are **ALTCHA**, a proof-of-work widget with libraries for your own backend, **mCAPTCHA**, a proof-of-work CAPTCHA that is still before version 1.0, and **Anubis**, a check for whole sites.

## Open-source definition

A public repository for the widget isn't enough on its own. For bot protection, open source matters when you can read and run the parts that decide who passes:

- **Published client and server code** under an OSI-approved license, so you can read the challenge logic.
- **Verification you can host**, so whether a visitor passes never depends on a vendor's API being up or affordable.
- **No hidden requests to a vendor**, which you can confirm by reading the code.

Some commercial CAPTCHAs publish only their client code. FriendlyCaptcha, for example, has an open-source widget SDK and a proprietary server.

## Self-hosting benefits

- **Privacy.** Visitor data doesn't reach a vendor, which makes GDPR and CCPA questions easier to answer. The details are under [compliance](./compliance.md).
- **No quotas or per-request fees.** A traffic spike or a bot flood doesn't raise your bill.
- **No vendor changes.** A vendor can't change your pricing or shut the service down.
- **Control.** You set the challenge difficulty per site key instead of relying on a remote model's verdict.
- **Availability.** Your forms keep working when a third-party challenge endpoint has an outage.

## Options

### Cap

Cap is an open-source CAPTCHA licensed under Apache 2.0. Its widget is a web component whose script is about 25 KB gzipped. Its server, [capd](./capd/index.md), runs in one Docker container next to Valkey, has a REST API and a dashboard for several site keys, and provides a `/siteverify` endpoint that takes the same fields as reCAPTCHA's.

Cap checks visitors in two ways. The first is a GPU-resistant [HashWX proof of work](./hashwx.md), and the second is a set of [instrumentation challenges](./instrumentation.md) that check for a real browser. A bot that gets past one still has to pass the other. The widget protects single actions like forms, and [Cap Gate](./gate/index.md) puts the same check in front of a whole site.

If you'd rather not run capd, [capjs-core](./capjs-core.md) is a server library that creates and checks challenges inside your own service. It doesn't need persistent storage and runs on Cloudflare Workers, AWS Lambda and other edge platforms.

- **License:** Apache 2.0, client and server
- **Mechanism:** proof of work and instrumentation
- **Deployment:** a Docker container, with the widget from a CDN or your own server
- **Suits:** teams that want a self-hosted CAPTCHA service with a dashboard

### ALTCHA

ALTCHA is a proof-of-work widget that you connect to your own backend with [official libraries](https://altcha.org/open-source-captcha/) for eight languages. The dashboard, adaptive difficulty and automated detection are part of its paid versions, a hosted one called Cloud and a self-hosted one called Sentinel.

- **License:** MIT for the widget and the libraries
- **Mechanism:** proof of work
- **Suits:** developers who want to verify solutions in their own backend

More detail is in [Cap vs ALTCHA](./alternatives/altcha.md).

### mCAPTCHA

mCAPTCHA uses the same variable-difficulty proof-of-work idea. Its core is licensed under AGPL-3.0, and its client libraries use permissive licenses. It has a server with a dashboard, and needs Postgres or MariaDB. It is still before version 1.0, and its last commit was in October 2025.

More detail is in [Cap vs mCAPTCHA](./alternatives/mcaptcha.md).

### Anubis

Anubis is a check that sits in front of a whole site or path at the reverse proxy, mainly to stop AI crawlers. It can ask for a proof of work, or use a lighter [challenge that works without JavaScript](https://anubis.techaro.lol/docs/admin/configuration/challenges/metarefresh). It isn't a form CAPTCHA and doesn't include a standalone verification server. You can run Anubis in front of a site and put Cap's widget on the forms inside it.

More detail is in [Cap vs Anubis](./alternatives/anubis.md).

## Comparison

| | Cap | ALTCHA | mCAPTCHA | Anubis |
| :-- | :-- | :-- | :-- | :-- |
| License | Apache 2.0 | MIT | AGPL-3.0 | MIT |
| Actively maintained | ✅ | ✅ | 🟨 Last commit in October 2025 | ✅ |
| Mechanism | Proof of work and instrumentation | Proof of work | Proof of work | Proof of work or a page refresh |
| Libraries for your own backend | JavaScript, with [community ports](./community.md#servers) | TypeScript, PHP, Go, Python, Java, Ruby, Elixir, Dart | None needed | None needed |
| Scope | Forms and APIs with the widget, whole sites with [Cap Gate](./gate/index.md) | Forms and APIs | Forms and APIs | Whole sites |
| Self-hosted server and dashboard | ✅ | ❌ Paid, with Sentinel | ✅ | ❌ |
| reCAPTCHA-compatible `/siteverify` | ✅ | ❌ | ❌ | ❌ |
| Widget size, gzipped | About 25 KB | About 39 KB for 3.9.1 | Not published | Not applicable |
| GPU-resistant proof of work | ✅ [HashWX](./hashwx.md) | 🟨 With Argon2 or scrypt instead of the default | ❌ | ❌ |

## Choosing a CAPTCHA

- If you want a service you deploy once and manage from a dashboard, use Cap with capd. The [quickstart](./index.md) sets it up.
- If you want to verify solutions inside your own backend, use [capjs-core](./capjs-core.md) in JavaScript, or ALTCHA in one of its other languages.
- If your problem is scrapers across a whole site rather than form spam, use [Cap Gate](./gate/index.md) or Anubis. Anubis can also let visitors through without JavaScript, and there are more options in [open-source tools to block AI scrapers](./open-source-anti-bot-tools.md).
- If you're leaving reCAPTCHA or hCaptcha, Cap's `/siteverify` takes the same fields, so you can [migrate from reCAPTCHA](./alternatives/migrate-from-recaptcha.md) by swapping the widget and the URL.

## FAQ

### What is the best open-source CAPTCHA?

Cap if you want a server, a dashboard and a second check on top of proof of work. ALTCHA if you want a widget and a library for your own backend.

### Can I self-host CAPTCHA?

Yes. Cap's server, capd, runs with Docker Compose as one container plus Valkey, idles at about 30 MB of memory and fits on a $5 VPS.

### Is Cap free?

Yes. Cap is licensed under Apache 2.0 and has no paid tier or request quota.

### Is Cap better than ALTCHA?

They suit different setups. Cap includes a server, dashboard, instrumentation challenges and solve progress in the widget. The open-source ALTCHA is a widget with libraries for your own backend, in more languages than Cap has.

### Does open-source CAPTCHA protect privacy?

It lets you check the privacy claims yourself. When you host the CAPTCHA, visitor data stays on your servers, and you can read the code to confirm what it collects.

## See also

- [Best CAPTCHA alternatives in 2026](./best-captcha-alternatives.md)
- [Feature comparison](./alternatives.md)
- [How Cap works](./workings.md)
- [Live demo](./demo.md)
