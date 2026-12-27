---
title: Cap vs mCaptcha
description: "How Cap and mCaptcha, two self-hosted proof-of-work CAPTCHAs, differ in what you have to run, licensing, detection and how often they are updated."
---

# Cap vs mCaptcha

mCaptcha is a self-hosted, proof-of-work CAPTCHA written in Rust. Like Cap, it involves no third party and shows no image puzzles. The two differ in what you have to run, how they are licensed and what they check besides proof of work.

## Summary

mCaptcha suits you if you want a plain proof-of-work check whose difficulty rises when a site is under load and you are fine running Postgres or MariaDB next to it. Cap suits you if you want one container with a dashboard, a second check on top of the proof of work and a project that ships regular releases.

## mCaptcha use cases

- You want proof of work only, with difficulty that follows the traffic a site is getting.
- You already run Postgres or MariaDB and don't mind another service that depends on it.
- You are fine with AGPL-3.0 for the server and with a project that changes rarely.

## Differences

- **What you run.** mCaptcha's server needs a Postgres or MariaDB database, and Redis with its custom `mcaptcha/cache` module for larger installs. capd runs as one Docker container with Valkey, or on [Cloudflare Workers](../capd/workers.md) with D1.
- **Two checks.** Cap runs proof of work and [instrumentation challenges](../instrumentation.md) together, so a bot that solves the proof of work still has to run in something that looks like a real browser. mCaptcha has proof of work only.
- **GPU-resistant proof of work.** Cap's default [HashWX](../hashwx.md) generates a new hash function for every block of nonces, which cuts a GPU's advantage to about 2x. mCaptcha uses SHA-256, which a GPU solves far faster than a CPU.
- **License.** Cap's server and widget are Apache 2.0. mCaptcha's core is AGPL-3.0, so a modified version you run as a service has to publish its source, while its client libraries use permissive licenses.
- **Releases.** mCaptcha is before version 1.0 with a single [release](https://github.com/mCaptcha/mCaptcha/releases), v0.1.0, and its last commit was in October 2025. Cap ships capd, capjs-core and the widget on a regular schedule.
- **Detection.** capd can block headless browsers, flag scripted clicks, score pointer and keyboard behavior and name [AI agents](../capd/index.md), all per site key. mCaptcha has no equivalent.
- **Dashboard and analytics.** Both have a dashboard. capd's adds rules, lists, webhooks and searchable event logs, all free.

## Similarities

- Both are free and self-hosted, and neither sends visitor data to a vendor.
- Both use proof of work in the browser, so every solve costs compute.
- Both are drop-in replacements for the widget on a form, though only capd's `/siteverify` takes the same `secret` and `response` fields as reCAPTCHA, hCaptcha and Turnstile. mCaptcha's takes `secret`, `key` and `token` and answers with `valid`.

## See also

- [Open-source CAPTCHA options](../open-source-captcha.md)
- [Cap vs ALTCHA](./altcha.md)
- [Cap vs Anubis](./anubis.md)
- [All alternatives](../alternatives.md)
