---
title: Cap vs reCAPTCHA
description: "How Cap compares with Google reCAPTCHA v2 and v3 on privacy, pricing, client size and what visitors see, and how to switch."
---

# Cap vs reCAPTCHA

reCAPTCHA is Google's CAPTCHA service. It comes in two main versions: v2, which shows the "I'm not a robot" checkbox and falls back to image puzzles, and v3, which is invisible and gives each request a score. Both versions send data about your visitors to Google.

## Summary

Cap protects forms without sending visitors to Google, without per-request quotas and without image puzzles. reCAPTCHA can still be the easier choice if your stack already depends on Google.

## reCAPTCHA use cases

- You're already integrated with Google's identity products and want one vendor.
- You need Google's behavioral risk score from v3 and have the code to act on it.
- Your team doesn't want to run any backend service, not even one Docker container.

## Differences

- **Privacy.** reCAPTCHA loads scripts from `google.com` and sends signals about the visitor to Google. Cap runs on your own servers, and the widget sends visitor data only to your capd.
- **No image puzzles.** reCAPTCHA v2 can send visitors to traffic-light, fire-hydrant and crosswalk puzzles. In a [2023 study by Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 15 to 26 seconds on these image challenges and got 81 percent of them right.
- **Client size.** Cap's widget script is about 20 KB gzipped. In December 2026, reCAPTCHA's main script was about 360 KB gzipped.
- **No quotas.** Google's free tier covers [10,000 assessments a month](https://docs.cloud.google.com/recaptcha/docs/billing-information) for each organization, and you pay beyond that. Cap has no per-request fee. capd runs in one Docker container next to Valkey, idles at about 30 MB of memory and fits on a $5 VPS.
- **Difficulty you control.** reCAPTCHA v3 can give low scores to visitors on Tor, VPNs or privacy browsers, and you can't see or change how Google's model reached that score. With Cap you set the difficulty, and your [rules](../capd/index.md#adaptive-difficulty) decide which visitors get a harder proof of work.
- **Open source.** Cap is licensed under Apache 2.0, so you can read, change and run all of it.

## Migration

Cap's `/siteverify` endpoint takes the same `secret` and `response` fields as reCAPTCHA's, so code that only reads `success` needs a new URL and secret. On the client, replace the `<script src="https://www.google.com/recaptcha/api.js">` tag and the `<div class="g-recaptcha">` element with Cap's widget.

You can run both side by side while you switch. Mount Cap on a separate element and have your backend accept either token until you're confident. The steps and the differences in the response are in [Migrating from reCAPTCHA](./migrate-from-recaptcha.md).

## See also

- [Live demo](../demo.md)
- [How Cap detects bots](../effectiveness.md)
- [All alternatives](../alternatives.md)
- [Best CAPTCHA alternatives in 2026](../best-captcha-alternatives.md)
- [CAPTCHA and conversion rate](../captcha-conversion-rate.md)
