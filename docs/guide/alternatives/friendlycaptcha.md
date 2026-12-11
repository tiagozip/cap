---
title: Cap vs FriendlyCaptcha
description: "How Cap, a free self-hosted proof-of-work CAPTCHA, compares with FriendlyCaptcha's paid hosted service on pricing, privacy and control."
---

# Cap vs FriendlyCaptcha

FriendlyCaptcha was one of the first proof-of-work CAPTCHAs, and it focuses on EU privacy compliance. It's a hosted commercial service with a free tier for non-commercial use and paid tiers for everything else.

## Summary

FriendlyCaptcha suits you if you need a paid, EU-hosted product with vendor support, an SLA and a sales contact. Cap uses the same proof-of-work model without a bill or a request quota, and you run it yourself.

## FriendlyCaptcha use cases

- You need a vendor with a contract, an SLA and EU hosting run by someone else.
- Your traffic is predictable and fits in a paid tier.
- You don't want to run any infrastructure.

## Differences

- **No quotas.** FriendlyCaptcha's Starter plan costs €9 a month for 1,000 requests a month, and higher tiers cost more as you scale. Cap has no per-request fee and no domain limit.
- **Open-source server.** FriendlyCaptcha's framework integrations are open source, but its server is proprietary. Cap is licensed under Apache 2.0 from the widget to the server.
- **Self-hosted.** Cap runs on your own infrastructure with no third-party request. capd runs in one Docker container next to Valkey, idles at about 30 MB of memory and fits on a $5 VPS.
- **Two checks.** Cap adds [instrumentation challenges](../instrumentation.md) on top of the proof of work. FriendlyCaptcha uses proof of work only.
- **Adaptive difficulty, free.** Cap's rules can give visitors who ask too often, or who come from networks, countries or lists you pick, a [puzzle up to 10 times harder](../capd/index.md#adaptive-difficulty). FriendlyCaptcha's Smart Difficulty Scaling needs the Advanced or Enterprise plan.

## Similarities

- Both use proof of work as the main mechanism.
- Both are designed for GDPR and CCPA compliance.
- Both have accessible widgets with no image puzzles.

## See also

- [Live demo](../demo.md)
- [How Cap detects bots](../effectiveness.md)
- [All alternatives](../alternatives.md)
- [Best CAPTCHA alternatives in 2026](../best-captcha-alternatives.md)
