---
title: Cap vs FriendlyCaptcha
description: "How Cap, a free self-hosted proof-of-work CAPTCHA, compares with FriendlyCaptcha's paid hosted service on pricing, privacy and control."
---

# Cap vs FriendlyCaptcha

FriendlyCaptcha was one of the first proof-of-work CAPTCHAs, and it focuses on EU privacy compliance. It's a hosted commercial service from a German company, with a free plan for non-commercial sites.

## Summary

FriendlyCaptcha suits you if you need a paid, managed product with vendor support, an SLA and a sales contact. Cap uses the same proof-of-work model without a bill or a request quota, and you run it yourself.

## FriendlyCaptcha use cases

- You need a vendor with a contract. The Advanced plan has a 99.9 percent uptime guarantee and EU-only data centers, and the company is ISO 27001 certified.
- Your traffic is predictable and fits in a paid tier.
- You don't want to run any infrastructure.
- You run a small non-commercial site, or an open-source project that qualifies for [its free plan](https://friendlycaptcha.com/free-captcha/).

## Differences

- **No quotas.** These are [FriendlyCaptcha's plans](https://friendlycaptcha.com/) in December 2026. Cap has no per-request fee and no domain limit.

  | Plan | Price a month | Requests a month | Domains |
  | :-- | :-- | :-- | :-- |
  | Non-commercial | Free | 1,000 | 1 |
  | Starter | €9 | 1,000 | 1 |
  | Growth | €39 | 5,000 | 5 |
  | Advanced | €200 | 50,000 | 50 |
  | Enterprise | Through sales | Unlimited | Unlimited |

- **Open-source server.** FriendlyCaptcha's widget SDK and integrations are open source, but its server is proprietary. Cap is licensed under Apache 2.0 from the widget to the server.
- **Self-hosted.** Cap runs on your own infrastructure with no third-party request. capd runs in one Docker container next to Valkey, idles at about 30 MB of memory and fits on a $5 VPS. FriendlyCaptcha lists a self-hosted endpoint as an Enterprise option.
- **The second check.** Cap adds [instrumentation challenges](../instrumentation.md) on top of the proof of work, and you can read the code that decides. FriendlyCaptcha [scores signals](https://developer.friendlycaptcha.com/docs/v2/) from the visitor's connection, browser and interaction on its own servers and makes the puzzle harder for risky visitors.
- **Adaptive difficulty, free.** Cap's rules can give visitors who ask too often, or who come from networks, countries or lists you pick, a [harder puzzle](../capd/index.md#adaptive-difficulty). FriendlyCaptcha lists smart difficulty scaling from the Advanced plan up.

## Similarities

- Both use proof of work as the main mechanism.
- Neither sets cookies, and both are designed for GDPR and CCPA compliance.
- Both have accessible widgets with no image puzzles.

## See also

- [Live demo](../demo.md)
- [How Cap works](../workings.md)
- [All alternatives](../alternatives.md)
- [Best CAPTCHA alternatives in 2026](../best-captcha-alternatives.md)
