---
title: Cap vs Altcha
description: "How Cap and Altcha, two open-source, self-hosted proof-of-work CAPTCHAs, differ in features, widget size and what you have to run."
---

# Cap vs Altcha

Altcha is the project closest to Cap. Both are open source, use proof of work, don't fingerprint visitors and don't depend on a third party. They differ in features and in what you have to run.

Altcha also sells **Altcha Sentinel**, which adds machine-learning threat detection on top of the open-source widget and starts at €99 a month. This comparison is mostly between Cap and the open-source Altcha widget.

## Summary

The open-source Altcha suits you if you want a small proof-of-work library inside your own backend. Cap suits you if you want a self-hosted service with a dashboard, several site keys, instrumentation challenges on top of the proof of work and a widget that shows solve progress, without paying for Sentinel.

## Altcha use cases

- You want a library-only integration with no separate service to run.
- You don't need a second check beyond proof of work, or you're willing to pay for Sentinel's detection.
- You're already integrated with Altcha, and the migration would cost more than the differences below are worth to you.

## Differences

- **Two checks, both free.** Cap runs proof of work and [instrumentation challenges](../instrumentation.md), which are generated JavaScript programs that check for a real browser, at the same time. A bot that solves one still has to pass the other. The open-source Altcha has only proof of work, and its second layer is part of Sentinel.
- **A server with a dashboard, free.** capd runs in one Docker container next to Valkey. It has a web dashboard, several site keys, analytics and a `/siteverify` endpoint that takes the same fields as reCAPTCHA's. With the open-source Altcha you build those parts yourself, and the all-in-one version is Sentinel.
- **Adaptive difficulty, free.** Cap's rules can give visitors who ask too often, or who come from networks, countries or lists you pick, a [puzzle up to 10 times harder](../capd/index.md#adaptive-difficulty). The open-source Altcha gives every visitor the same difficulty, and its adaptive challenges need Altcha Cloud or Sentinel.
- **Widget size.** Cap's widget script is about 20 KB gzipped. Altcha 3.8.0's widget is about 37 KB gzipped.
- **Progress.** Cap's widget shows solve progress as a percentage.
- **Floating and invisible modes.** Cap can hide the widget entirely, or float it over a button until the form is submitted. Altcha's display modes are simpler.
- **Customization.** Cap has CSS variables for colors, size, position and icons. Altcha has fewer options.

## Similarities

- Both are open source. Cap is licensed under Apache 2.0, and Altcha's widget under MIT.
- Both run proof of work in the browser to make abuse expensive.
- Both work without a third-party request when you host them yourself.
- Both are designed for GDPR and CCPA compliance.

## See also

- [Live demo](../demo.md)
- [How Cap detects bots](../effectiveness.md)
- [All alternatives](../alternatives.md)
- [Open-source CAPTCHA options](../open-source-captcha.md)
