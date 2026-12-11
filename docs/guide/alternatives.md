---
title: "CAPTCHA Comparison: Cap vs reCAPTCHA, Turnstile & More"
description: "How Cap compares with reCAPTCHA, hCaptcha, Turnstile, Altcha and other CAPTCHAs on privacy, cost, user experience and bot resistance."
---

# CAPTCHA feature comparison: Cap vs the alternatives

Cap is a free, open-source, self-hosted CAPTCHA that uses proof of work and [instrumentation challenges](./instrumentation.md) instead of image puzzles. The table compares it with reCAPTCHA, hCaptcha, Cloudflare Turnstile, Altcha, FriendlyCaptcha, SilentShield and others on 12 criteria.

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

The table leaves out hosting. Cap has no hosted version, so you always run it yourself.

::: tip How the table was scored
"Hard for bots" means resistance to automation that an attacker runs themselves, such as headless browsers, scripts and bot networks. For Cap, that resistance comes from the proof of work and the instrumentation check. The column doesn't consider commercial CAPTCHA-solving services or human solver farms, because their effectiveness is difficult to verify independently.
:::

## All alternatives

### Cloudflare Turnstile

Turnstile is free and runs invisibly for most visitors. Its verdicts use fingerprinting signals, and privacy browsers block or change some of those signals, so Turnstile can fail or loop for people on Brave and similar browsers. [Brave's issue tracker](https://github.com/brave/brave-browser/issues/45608) has reports of it failing in Brave while Chrome and Firefox pass on the same machine.

Turnstile is closed source and runs on Cloudflare's servers. When it decides a visitor looks suspicious, you can't override that decision. Cap is open source and self-hosted, and you set the difficulty yourself.

More detail is in [Cap vs Cloudflare Turnstile](./alternatives/turnstile.md).

### reCAPTCHA

Cap's widget script is about 20 KB gzipped. In December 2026, reCAPTCHA's main script was about 360 KB gzipped. Cap is open source and free, it doesn't show image puzzles, and it sends no visitor data to a third party.

reCAPTCHA v2 shows the "I'm not a robot" checkbox and falls back to image puzzles. A [2023 study by Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf) found that people took 15 to 26 seconds on reCAPTCHA's image challenges, while the fastest published solver took 17.5 seconds and was right 85 percent of the time. reCAPTCHA v3 is invisible and returns a score instead. If v3 scores a visitor as suspicious, for example because they use a VPN, your site may block them or send them to a puzzle.

More detail is in [Cap vs reCAPTCHA](./alternatives/recaptcha.md).

### hCAPTCHA

hCaptcha works like reCAPTCHA v2, with a checkbox and image puzzles, and it shows those puzzles more often. In the [Searles et al. study](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 18 to 32 seconds on hCaptcha challenges and answered 71 to 81 percent of them correctly. hCaptcha's paid Pro plan adds a mostly passive mode that shows fewer puzzles. Drop-off on hCaptcha challenges can reach 5 to 15 percent, depending on difficulty.

More detail is in [Cap vs hCaptcha](./alternatives/hcaptcha.md).

### Altcha

Altcha is an open-source proof-of-work CAPTCHA like Cap. Cap's widget script is smaller, at about 20 KB gzipped against about 37 KB for Altcha 3.8.0. Cap also shows solve progress, adds instrumentation challenges and comes with a dashboard. The open-source Altcha widget has none of those.

More detail is in [Cap vs Altcha](./alternatives/altcha.md).

### mCAPTCHA

mCAPTCHA is an open-source proof-of-work CAPTCHA similar to Cap and Altcha. It is still before version 1.0, releases are infrequent, and its widget bundle is larger than Cap's.

### FriendlyCaptcha

FriendlyCaptcha is a hosted proof-of-work service. Its Starter plan costs €9 a month for 1,000 requests a month, and higher tiers cost more as you scale. Cap is free at any volume because you host it yourself.

More detail is in [Cap vs FriendlyCaptcha](./alternatives/friendlycaptcha.md).

### SilentShield

SilentShield is a hosted, invisible bot-protection service that scores mouse, keyboard and scroll behavior instead of running a challenge. It has a convenient WordPress plugin. It is closed source and can't be self-hosted. The free tier allows 500 requests a month, and paid tiers start at €9 a month for 5,000 requests.

Cap makes every solve cost the bot CPU time instead of classifying behavior. It is open source and free at any volume on your own infrastructure.

More detail is in [Cap vs SilentShield](./alternatives/silentshield.md).

### MTCaptcha

MTCaptcha shows distorted-text challenges. Automated solvers read distorted text with up to 99.8 percent accuracy, according to the figures collected by [Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), while people in the same study got 50 to 84 percent right. Cap is also lightweight and self-hostable.

### GeeTest

GeeTest is a paid, closed-source service run by a company based in China. Cap is free, self-hosted and open source, and it doesn't track visitors or collect data about them.

### Arkose Labs

Arkose Labs is a paid, closed-source service sold mostly to large companies. In the [Searles et al. study](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 18 to 42 seconds to solve its challenges.

Arkose operates only in the US, Canada, Argentina, India, Israel and a small set of other countries, which leaves out many EU countries.

### Anubis

Anubis uses proof of work like Cap and puts a check in front of whole sites. It doesn't provide a standalone CAPTCHA server for forms. Cap protects forms and logins with its widget and whole sites with [Cap Gate](./gate/index.md), and it adds [instrumentation challenges](./instrumentation.md) that a bot has to pass after it solves the proof of work.

More detail is in [Cap vs Anubis](./alternatives/anubis.md).

## Related guides

- [Best CAPTCHA alternatives in 2026](./best-captcha-alternatives.md), with the criteria for each
- [Open-source CAPTCHA options](./open-source-captcha.md): Cap, ALTCHA, mCAPTCHA and Anubis
- [CAPTCHA and conversion rate](./captcha-conversion-rate.md)
- [Bot protection for mobile forms](./mobile-form-bot-protection.md)
- [Migrating from reCAPTCHA](./alternatives/migrate-from-recaptcha.md)
