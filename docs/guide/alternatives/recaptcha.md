---
title: Cap vs reCAPTCHA
description: "How Cap compares with Google reCAPTCHA v2 and v3 on privacy, pricing, client size and what visitors see, and how to switch."
---

# Cap vs reCAPTCHA

reCAPTCHA is Google's CAPTCHA service, now part of [Google Cloud Fraud Defense](https://docs.cloud.google.com/recaptcha/docs/billing-information). It comes in two main versions: v2, which shows the "I'm not a robot" checkbox and falls back to image puzzles, and v3, which is invisible and gives each request a score. Both versions send data about your visitors to Google.

## Summary

Cap protects forms without sending visitors to Google, without per-request quotas and without image puzzles. reCAPTCHA can still be the easier choice if your stack already depends on Google Cloud or you don't want to run a server.

## reCAPTCHA use cases

- You're already integrated with Google's products and want one vendor.
- You need Google's behavioral risk score from v3 and have the code to act on it.
- You need Google's native mobile SDKs, or its account and payment fraud features.
- Your team doesn't want to run any backend service, not even one Docker container.

## Differences

- **Privacy.** reCAPTCHA loads scripts from `google.com`, sends signals about the visitor to Google and sets a [`_GRECAPTCHA` cookie](https://docs.cloud.google.com/recaptcha/docs/faq). Since April 2, 2026, Google handles that data as your processor, so you are its controller. Cap runs on your own servers, and the widget sends visitor data only to your capd.
- **No image puzzles.** reCAPTCHA v2 can send visitors to traffic-light, fire-hydrant and crosswalk puzzles. In a [2023 study by Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 15 to 26 seconds on these image challenges and got 81 percent of them right, while the fastest published solver took 17.5 seconds and got 85 percent.
- **Client size.** Cap's widget script is about 25 KB gzipped. In December 2026, reCAPTCHA's main script was about 360 KB gzipped.
- **No quotas.** Google's free tier covers [10,000 assessments a month](https://docs.cloud.google.com/recaptcha/docs/billing-information) for each organization. With billing on, 10,001 to 100,000 cost a flat $8, and each 1,000 after that costs $1. Cap has no per-request fee. capd runs in one Docker container next to Valkey, idles at about 30 MB of memory and fits on a $5 VPS.
- **Over the quota.** Without billing, a key that goes past the free tier [lets everyone through](https://docs.cloud.google.com/recaptcha/docs/migration-overview): Google's `/siteverify` answers `success: true` with a score of 0.9 and an error message. Cap has no quota to run out of.
- **Difficulty you control.** reCAPTCHA v3 can give low scores to visitors on Tor, VPNs or privacy browsers, and you can't change how Google's model reached that score. Its [reason codes](https://docs.cloud.google.com/recaptcha/docs/interpret-assessment-website) need a billing account. With Cap you set the difficulty, and your [rules](../capd/index.md#adaptive-difficulty) decide which visitors get a harder proof of work.
- **Open source.** Cap is licensed under Apache 2.0, so you can read, change and run all of it.

## Migration

Cap's `/siteverify` endpoint takes the same `secret` and `response` fields as reCAPTCHA's, so the switch is a new widget tag, a new form field name and a new URL and secret on your server. You can run both side by side while you do it. The steps for v2 and v3 are in [Migrating from reCAPTCHA](./migrate-from-recaptcha.md).

## See also

- [Live demo](../demo.md)
- [How Cap works](../workings.md)
- [All alternatives](../alternatives.md)
- [CAPTCHA and conversion rate](../captcha-conversion-rate.md)
