---
title: "CAPTCHA Comparison: Cap vs reCAPTCHA, Turnstile & More"
description: "How Cap compares with reCAPTCHA, hCaptcha, Turnstile, Altcha and other CAPTCHAs on privacy, cost, user experience and bot resistance."
---

# CAPTCHA feature comparison: Cap vs the alternatives

Cap is a free, open-source, self-hosted CAPTCHA that uses proof of work, a computation each visitor's browser has to finish, and [instrumentation challenges](./instrumentation.md), which check for a real browser, instead of image puzzles. Cap has no hosted version, so you always run it yourself.

## Features

| CAPTCHA              | Open-source | Free | Private | Fast to solve | Easy for humans | Small error rate | GDPR compliant | Customizable | Hard for bots | Instrumentation | RSW support | Easy to integrate |
| :------------------- | :---------- | :--- | :------ | :------------ | :-------------- | :--------------- | :------------- | :----------- | :------------ | :-------------- | :---------- | :---------------- |
| **Cap**              | ✅          | ✅   | ✅      | ✅            | ✅              | ✅               | ✅             | ✅           | ✅            | ✅              | ✅          | ✅                |
| Cloudflare Turnstile | ❌          | ✅   | 🟨      | 🟨            | ✅              | ❌               | ✅             | ❌           | ✅            | ✅              | 🟨          | ✅                |
| reCAPTCHA            | ❌          | 🟨   | ❌      | ❌            | ❌              | 🟨               | 🟨             | ❌           | 🟨            | ✅              | 🟨          | ✅                |
| hCAPTCHA             | ❌          | 🟨   | 🟨      | ❌            | ❌              | 🟨               | 🟨             | ❌           | 🟨            | ✅              | 🟨          | ✅                |
| Altcha               | ✅          | ✅   | ✅      | ✅            | ✅              | ✅               | ✅             | ✅           | 🟨            | ❌              | ❌          | 🟨                |
| FriendlyCaptcha      | ❌          | ❌   | ✅      | ✅            | ✅              | ✅               | ✅             | ✅           | ❌            | ❌              | ❌          | 🟨                |
| SilentShield         | ❌          | 🟨   | 🟨      | ✅            | ✅              | 🟨               | ✅             | ❌           | 🟨            | ✅              | ❌          | ✅                |
| MTCaptcha            | ❌          | 🟨   | 🟨      | ❌            | ❌              | 🟨               | ✅             | ❌           | ❌            | ❌              | ❌          | 🟨                |
| GeeTest              | ❌          | ❌   | ❌      | 🟨            | 🟨              | 🟨               | ✅             | ❌           | 🟨            | ❌              | ❌          | 🟨                |
| Arkose Labs          | ❌          | ❌   | ❌      | ❌            | ❌              | ❌               | ✅             | 🟨           | 🟨            | 🟨              | 🟨          | 🟨                |

In internal testing, Cap had lower challenge abandonment and worked in more privacy browsers than the other CAPTCHAs in the table.

::: tip How the table was scored
Cap's maintainers scored it. "Partly" includes features that only come with some plans, and the Altcha row is its open-source version.

"Hard for bots" means resistance to automation that an attacker runs themselves, such as headless browsers, scripts and bot networks. For Cap, that resistance comes from the proof of work and the instrumentation check. The column doesn't consider commercial CAPTCHA-solving services or human solver farms, because their effectiveness is difficult to verify independently.
:::

## Prices and limits

These are the vendors' published prices in December 2026.

| CAPTCHA | Free | Paid |
| :-- | :-- | :-- |
| **Cap** | Any volume, on your own server | No paid tier |
| Cloudflare Turnstile | [Unlimited challenges, 20 widgets, 10 hostnames per widget](https://developers.cloudflare.com/turnstile/plans/) | Enterprise, through sales |
| reCAPTCHA | [10,000 assessments a month](https://docs.cloud.google.com/recaptcha/docs/billing-information) per organization | $8 up to 100,000, then $1 per 1,000 |
| hCaptcha | [10,000 requests a month](https://www.hcaptcha.com/plans) | [Pro](https://www.hcaptcha.com/pricing) from $99 a month for 100,000, then $0.99 per 1,000 |
| Altcha | Any volume, with the open-source version | [From €47 a month hosted, or €99 self-hosted](https://altcha.org/pricing/) |
| FriendlyCaptcha | [1,000 requests a month](https://friendlycaptcha.com/), for non-commercial sites | €9 a month for 1,000, €39 for 5,000, €200 for 50,000 |
| SilentShield | [1,000 requests a month](https://silentshield.io/en/pricing) | €5 a month for 2,000, €9 for 10,000, €24 for 50,000 |
| MTCaptcha | [10,000 evaluations a month](https://www.mtcaptcha.com/pricing) | From $29 a month for 300,000 |
| GeeTest | Trial only | [Through sales](https://www.geetest.com/en/recaptcha-alternative) |
| Arkose Labs | None listed | Through sales |

## All alternatives

### Cloudflare Turnstile

Turnstile is free, hosted by Cloudflare and invisible for most visitors. It's closed source, and Cloudflare decides who passes. Privacy browsers block or change some of the signals it reads, so it can fail or loop for people on Brave and similar browsers. The full comparison is in [Cap vs Cloudflare Turnstile](./alternatives/turnstile.md).

### reCAPTCHA

reCAPTCHA v2 shows the "I'm not a robot" checkbox and falls back to image puzzles, and v3 is invisible and returns a score. Both send visitor data to Google, and v3 can score people on VPNs and privacy browsers as suspicious. The full comparison is in [Cap vs reCAPTCHA](./alternatives/recaptcha.md), and the steps to switch are in [Migrating from reCAPTCHA](./alternatives/migrate-from-recaptcha.md).

### hCAPTCHA

hCaptcha works like reCAPTCHA v2, with a checkbox and image puzzles, and it shows those puzzles more often. Its paid Pro plan adds a mostly passive mode. The full comparison is in [Cap vs hCaptcha](./alternatives/hcaptcha.md).

### Altcha

Altcha is an open-source proof-of-work CAPTCHA like Cap, with server libraries in more languages. The dashboard, adaptive difficulty and detection are part of its paid versions, while Cap includes them for free. The full comparison is in [Cap vs Altcha](./alternatives/altcha.md).

### mCAPTCHA

mCAPTCHA is an open-source proof-of-work CAPTCHA with its own server and dashboard. It's still before version 1.0, and its last commit was in October 2025. The full comparison is in [Cap vs mCaptcha](./alternatives/mcaptcha.md).

### FriendlyCaptcha

FriendlyCaptcha is a hosted proof-of-work service from Germany that also scores risk signals. Cap is free at any volume because you host it yourself. The full comparison is in [Cap vs FriendlyCaptcha](./alternatives/friendlycaptcha.md).

### SilentShield

SilentShield is a hosted service from Germany that scores mouse, keyboard and scroll behavior, with ready-made plugins for WordPress, Shopware, TYPO3 and Joomla. The full comparison is in [Cap vs SilentShield](./alternatives/silentshield.md).

### MTCaptcha

MTCaptcha is a hosted service that shows distorted-text challenges with an audio version. Its [low-friction mode](https://docs.mtcaptcha.com/dev-guide-invisible-captcha) hides them from visitors it considers low risk. Automated solvers read distorted text with up to 99.8 percent accuracy, according to the figures collected by [Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), while people in the same study got 50 to 84 percent right. MTCaptcha publishes a WCAG 2.1 AAA statement and advertises that it works in China, parts of which block jsDelivr, so Cap's widget files need to be [on your own server](./widget.md#self-hosting-the-widget) there.

### GeeTest

GeeTest is a paid, closed-source service run by a company based in Wuhan, China. It has [9 challenge types](https://www.geetest.com/en/recaptcha-alternative), an invisible mode and private deployments for large customers. Its [privacy policy](https://docs.geetest.com/BehaviorVerification/support/privacy) says personal information is stored in China. Cap is free, self-hosted and open source, and it doesn't track visitors.

### Arkose Labs

Arkose Labs is a paid, closed-source service sold mostly to large companies, with a 24/7 security operations team and [data residency](https://www.arkoselabs.com/global-infrastructure) in the EU, the US and Asia Pacific. In the [Searles et al. study](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 18 to 42 seconds to solve its challenges.

### Anubis

Anubis puts a check in front of whole sites to keep scrapers out, and it isn't a CAPTCHA for forms. Cap protects forms and logins with its widget and whole sites with [Cap Gate](./gate/index.md). The full comparison is in [Cap vs Anubis](./alternatives/anubis.md).

## Related guides

- [Best CAPTCHA alternatives in 2026](./best-captcha-alternatives.md), by what you need
- [Open-source CAPTCHA options](./open-source-captcha.md): Cap, ALTCHA, mCAPTCHA and Anubis
- [CAPTCHA and conversion rate](./captcha-conversion-rate.md)
- [Bot protection for mobile forms](./mobile-form-bot-protection.md)
