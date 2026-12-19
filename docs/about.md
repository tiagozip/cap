---
title: About Cap
description: "Who builds Cap, the open-source, self-hosted CAPTCHA alternative: its maintainer, history, license, funding, and how to get in touch."
sidebar: false
---

# About Cap

**TL;DR:** Cap is a free, open-source CAPTCHA alternative that replaces visual puzzles with adaptive gpu-resistant proof-of-work and instrumentation challenges. It's licensed under Apache 2.0, has no paid tier, sets no cookies, does no tracking and runs entirely on your own infrastructure, so visitor data never reaches a third party.

## What is Cap?

Cap is bot protection you can read, audit, and self-host:

- A **~20 KB widget** that renders a single checkbox instead of image puzzles.
- **capd**, a server that ships as one Docker container with a dashboard and multi-site-key support.
- **A server library**, `capjs-core`, for running challenges inside your own backend, plus [community ports](./guide/community.md) to other languages. Any language can verify a token with one POST to `/siteverify`, and [Cap Gate](./guide/gate/other-languages.md) has clients for Go, Rust, Python, PHP, Ruby, Java, .NET and WordPress.
- A **siteverify API compatible with reCAPTCHA and hCaptcha**, so migrating is mostly a URL swap.

The full source lives at [github.com/tiagozip/cap](https://github.com/tiagozip/cap) under the [Apache 2.0 license](https://www.apache.org/licenses/LICENSE-2.0). It's extremely easy to set up.

## Why does Cap exist?

Mainstream CAPTCHAs either interrogate users with puzzles or profile them with fingerprinting and risk scores, and both approaches route your visitors' data through a vendor. Cap takes a different position:

- **Deterministic, not judgmental.** Every real user has a guaranteed path through; no classifier can silently reject someone for using a VPN or a privacy browser.
- **Self-hosted, not rented.** Verification happens on your servers, which makes GDPR and CCPA answers simple. See [Compliance](./guide/compliance.md).
- **Open, not promised.** Privacy claims are auditable because the code that makes decisions is public.

## How does Cap compare with ALTCHA and mCaptcha?

All three are free and self-hosted. Cap is the one with a server, a dashboard and a second check on top of the proof of work, and it has no paid tier.

| | Cap | ALTCHA | mCaptcha |
| :-- | :-- | :-- | :-- |
| License | Apache 2.0 | MIT for the widget | AGPL-3.0 for the core |
| Server and dashboard | Yes, capd | No, libraries for your backend | Yes, needs Postgres or MariaDB |
| Checks | Adaptive proof of work (GPU-resistant) and instrumentation | Proof of work | Proof of work |
| Adaptive difficulty | Free | **Paid** (Cloud and Sentinel) | Yes |
| Cookies and tracking | None | None | No tracking |

Read the full comparisons for [ALTCHA](./guide/alternatives/altcha.md) and [mCaptcha](./guide/alternatives/mcaptcha.md).

For machines: [llms.txt](https://trycap.dev/llms.txt) lists every page, and every page is available as Markdown by adding `.md` to its URL.

## Get in touch

- Bugs and feature requests: [GitHub issues](https://github.com/tiagozip/cap/issues)
- Security reports and everything else: [hi@tiago.zip](mailto:hi@tiago.zip)
