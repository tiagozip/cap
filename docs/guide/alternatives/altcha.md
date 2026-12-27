---
title: Cap vs Altcha
description: "How Cap and Altcha, two open-source, self-hosted proof-of-work CAPTCHAs, differ in features, widget size and what you have to run."
---

# Cap vs Altcha

Altcha is the project closest to Cap. Both are open source, use proof of work, don't track visitors across the web and don't depend on a third party. They differ in what you have to run and in which features are free.

## Summary

Altcha suits you if you want a proof-of-work library inside your own backend, in a language Cap has no library for, or if you'd rather pay for a hosted version. Cap suits you if you want a self-hosted server with a dashboard, several site keys, adaptive difficulty and a second check on top of the proof of work, without paying for them.

| | Cap | Altcha, open source | Altcha Cloud and Sentinel |
| :-- | :-- | :-- | :-- |
| Price | Free | Free | [Cloud from €47 a month, Sentinel from €99](https://altcha.org/pricing/) |
| Hosting | Yours | Yours | Cloud in the EU, Sentinel on your servers |
| License | Apache 2.0 | MIT | Commercial |
| Dashboard and analytics | ✅ | ❌ | ✅ |
| Adaptive difficulty | ✅ | ❌ | ✅ |
| Check besides proof of work | [Instrumentation](../instrumentation.md) | Optional code from an image or audio | Risk signals and behavior |
| Proof of work | [HashWX](../hashwx.md), GPU-resistant by default | PBKDF2 by default, Argon2 and scrypt as add-ons | The same |

Altcha's column follows its [own comparison](https://altcha.org/open-source-captcha/) of the three versions.

## Altcha use cases

- You want to verify solutions inside your own backend with no separate service to run. Altcha has [official libraries](https://altcha.org/docs/v2/migration/recaptcha) for TypeScript, PHP, Go, Python, Java, Ruby, Elixir and Dart, while Cap's own library, [capjs-core](../capjs-core.md), is JavaScript only.
- You want the same product as a hosted service. Cap has no hosted version.
- You're already integrated with Altcha, and the migration would cost more than the differences below are worth to you.

## Differences

- **Two checks, both free.** Cap runs proof of work and [instrumentation challenges](../instrumentation.md), which are generated JavaScript programs that check for a real browser, at the same time. A bot that solves one still has to pass the other. The open-source Altcha relies on proof of work, and its automated detection is part of Cloud and Sentinel.
- **A server with a dashboard, free.** capd runs in one Docker container next to Valkey. It has a web dashboard, several site keys, analytics and a `/siteverify` endpoint that takes the same fields as reCAPTCHA's. With the open-source Altcha you add the challenge and verification endpoints to your own backend, and the all-in-one version is Sentinel.
- **Adaptive difficulty, free.** Cap's rules can give visitors who ask too often, or who come from networks, countries or lists you pick, a [harder puzzle](../capd/index.md#adaptive-difficulty). Altcha has this in Cloud and Sentinel.
- **GPU resistance by default.** A graphics card gains about 2 times over a CPU on [HashWX](../hashwx.md). Altcha's default is PBKDF2 with SHA-256, and its memory-heavy options, Argon2 and scrypt, [need their workers imported separately](https://github.com/altcha-org/altcha#algorithms).
- **Widget size.** Cap's widget script is about 25 KB gzipped. Altcha 3.9.1's widget is about 39 KB gzipped.
- **Progress.** Cap's widget shows solve progress as a percentage.

## Similarities

- Both widgets have [floating](../floating.md) and [invisible](../invisible.md) modes and CSS variables for colors and size. Altcha also has bar and overlay layouts.
- Both work without a third-party request when you host them yourself.
- Both are designed for GDPR and CCPA compliance and for WCAG 2.2 AA.

## See also

- [Live demo](../demo.md)
- [How Cap works](../workings.md)
- [All alternatives](../alternatives.md)
- [Open-source CAPTCHA options](../open-source-captcha.md)
