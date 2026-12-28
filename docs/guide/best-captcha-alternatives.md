---
title: Best CAPTCHA Alternatives for 2026
description: "CAPTCHA alternatives for 2026 compared: Cap, Turnstile, ALTCHA, FriendlyCaptcha, SilentShield, hCaptcha and reCAPTCHA on privacy, UX and cost."
faq:
  - q: What is the best CAPTCHA alternative?
    a: "It depends on what you need. Cap suits self-hosted, open-source protection with no fees, Turnstile suits sites already on Cloudflare, FriendlyCaptcha suits teams that want a managed EU proof-of-work vendor, and ALTCHA suits developers who want a library inside their own backend."
  - q: What is the best open-source CAPTCHA alternative?
    a: "Cap and ALTCHA are the two most complete. Cap includes a server, a dashboard and instrumentation challenges, and ALTCHA's open-source version is a widget you connect to your own backend."
  - q: What is the best self-hosted CAPTCHA?
    a: "Cap's server, capd, runs in one Docker container next to Valkey, manages several site keys from a web dashboard and doesn't send visitor data to a third party."
  - q: Which CAPTCHA alternative is best for privacy?
    a: "A self-hosted proof-of-work CAPTCHA, because it doesn't need fingerprinting or behavioral profiling. Cap's widget sets no cookies and sends visitor data only to your own server."
  - q: Which CAPTCHA alternative has the best user experience?
    a: "One without visual puzzles. Cap shows a checkbox with a progress percentage, Turnstile and SilentShield are invisible when their models trust the visitor, and hCaptcha and reCAPTCHA v2 can still show image challenges."
  - q: What is the best invisible CAPTCHA?
    a: "Turnstile and SilentShield are invisible for most visitors, but they rely on fingerprinting or behavioral scoring by a model you can't inspect. Cap's floating and invisible modes hide the widget until the form is submitted and still use proof of work."
  - q: Is Cap a good alternative to reCAPTCHA?
    a: "Yes. Cap's siteverify endpoint takes the same fields as reCAPTCHA's, so code that only reads success needs a new URL and secret, and you can run both during the switch. Cap is open source, self-hosted and never shows image puzzles."
---

# Best CAPTCHA Alternatives for 2026

Cap is the best fit if you want an open-source CAPTCHA on your own server with no fees, Cloudflare Turnstile if you want a free one with nothing to host, FriendlyCaptcha if you want a paid EU vendor, and ALTCHA if you want a library inside your own backend.

## Choosing an alternative

- **You want to own it.** Cap is an open-source, self-hosted proof-of-work CAPTCHA with a dashboard and no fees at any volume.
- **You don't want to host anything, for free.** Cloudflare Turnstile has unlimited challenges, and Cloudflare decides who passes.
- **You want a vendor with a contract in the EU.** FriendlyCaptcha is a managed proof-of-work service, and ALTCHA sells a hosted version of its own.
- **You want a library inside your backend.** ALTCHA has official ones for eight languages, and Cap has [capjs-core](./capjs-core.md) for JavaScript.
- **You run WordPress, Shopware, TYPO3 or Joomla and want a plugin.** SilentShield has first-party ones, and Cap has [community plugins](./community.md#integrations) for WordPress without a quota.
- **You need fraud analysts and risk scores.** hCaptcha Enterprise and reCAPTCHA have them.

::: tip Bias
Cap's maintainers wrote this comparison. Each entry says where a competitor fits better.
:::

## Comparison

| Product | Suits | Open source | Self-hosted | Privacy-first | Free at scale | UX | Bot resistance |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| **Cap** | Full control, privacy, no fees | ✅ Apache 2.0 | ✅ | ✅ | ✅ | Checkbox, no puzzles | Proof of work and instrumentation |
| Cloudflare Turnstile | Nothing to host, free | ❌ | ❌ | 🟨 Fingerprinting | ✅ | Invisible, can fail on privacy browsers | Network signals, browser checks and proof of work |
| ALTCHA | Library in your backend | ✅ MIT | ✅ | ✅ | ✅ | Checkbox, no puzzles | Proof of work, with detection in the paid versions |
| FriendlyCaptcha | Managed EU proof-of-work service | 🟨 Clients only | 🟨 Enterprise option | ✅ | ❌ Quotas | Invisible or checkbox | Proof of work and risk signals |
| SilentShield | WordPress, managed and invisible | ❌ | ❌ | 🟨 Behavioral | ❌ 1,000 requests a month free | Invisible | Behavior scoring, proof of work for suspicious visitors |
| hCaptcha | Enterprises that accept puzzles | ❌ | ❌ | 🟨 | 🟨 | Image puzzles | Strong, with image puzzles |
| reCAPTCHA | Sites built on Google | ❌ | ❌ | ❌ | 🟨 | Puzzles or a risk score | Mixed |

The [feature comparison](./alternatives.md) has more criteria and products, and the [price of each one](./alternatives.md#prices-and-limits).

## Ranked alternatives

### 1. Cap

Cap is an open-source CAPTCHA licensed under Apache 2.0 that you host yourself. Instead of guessing who is human, it makes automation cost CPU time. Visitors click one checkbox, a proof of work runs in their browser, and [instrumentation challenges](./instrumentation.md) check that the browser is real.

- **Suits:** teams that want full control, privacy and no bill at any traffic volume.
- **Strengths:** two separate checks, a widget script of about 25 KB gzipped, a difficulty you set per site key and raise with rules for suspicious traffic, a `/siteverify` endpoint that takes the same fields as reCAPTCHA's, and a dashboard for several site keys. It doesn't rely on fingerprinting, so it works in privacy browsers like Brave and LibreWolf.
- **Tradeoffs:** you host it, as one Docker container next to Valkey. capd, its server, idles at about 30 MB of memory and fits on a $5 VPS. There is no hosted version.
- **Privacy:** the widget sets no cookies, and the browser checks it runs send their results only to your capd. [What capd stores](./compliance.md#stored-data) is up to you.

You can set it up with the [quickstart](./index.md) or [migrate from another CAPTCHA](./alternatives/migrate-from-recaptcha.md).

### 2. Cloudflare Turnstile

Turnstile is Cloudflare's free CAPTCHA replacement. It runs small background challenges and combines them with network and browser signals.

- **Suits:** sites that don't want to host anything, whether or not they use Cloudflare for the rest.
- **Strengths:** free, fully managed, invisible for most visitors and easy to add.
- **Tradeoffs:** closed source and not self-hostable. When Cloudflare flags a visitor as suspicious, you can't override it, and [Brave's issue tracker](https://github.com/brave/brave-browser/issues/45608) has reports of Turnstile failing in Brave.
- **Privacy:** better than reCAPTCHA, but the client talks to `challenges.cloudflare.com` wherever the widget loads, and it relies on fingerprinting.

More detail is in [Cap vs Turnstile](./alternatives/turnstile.md).

### 3. ALTCHA

ALTCHA is the open-source project closest to Cap. It uses proof of work and doesn't depend on a third party.

- **Suits:** developers who want to verify solutions in their own backend with no separate service.
- **Strengths:** MIT license, self-hostable, GDPR-friendly, well documented, and libraries for more languages than Cap has.
- **Tradeoffs:** the dashboard, adaptive difficulty and automated detection need ALTCHA Cloud or Sentinel, which are paid. The widget is about 39 KB gzipped.

More detail is in [Cap vs ALTCHA](./alternatives/altcha.md).

### 4. FriendlyCaptcha

FriendlyCaptcha was one of the first proof-of-work CAPTCHAs, and it is now a hosted commercial service focused on EU privacy compliance.

- **Suits:** teams that want a vendor with a contract, an SLA and EU hosting, and whose traffic fits a paid tier.
- **Strengths:** proof of work that gets harder with risk, GDPR-friendly design, an accessible widget and no puzzles.
- **Tradeoffs:** the server is proprietary. Commercial plans start at €9 a month for 1,000 requests, and the SLA, EU-only data centers and adaptive difficulty start at €200 a month.

More detail is in [Cap vs FriendlyCaptcha](./alternatives/friendlycaptcha.md).

### 5. SilentShield

SilentShield is a hosted, invisible bot-protection service from the German company Forge12, used mostly through its WordPress plugin. It scores mouse movement, keyboard input, scrolling and timing.

- **Suits:** WordPress, Shopware, TYPO3 and Joomla sites that want invisible protection with nothing to host and accept a request quota.
- **Strengths:** invisible for most visitors, servers in Germany, no visitor cookies and first-party plugins.
- **Tradeoffs:** closed source and not self-hostable. The free plan allows 1,000 requests a month, and submissions over the quota normally pass unchecked. Bots that imitate human input attack the scoring directly, and only visitors it finds suspicious get a proof of work.

More detail is in [Cap vs SilentShield](./alternatives/silentshield.md).

### 6. hCaptcha

hCaptcha is reCAPTCHA's main commercial rival, built on image-labeling puzzles.

- **Suits:** large companies that need strong protection and accept image puzzles.
- **Strengths:** strong bot resistance, enterprise features and compliance options.
- **Tradeoffs:** most visitors on the free plan see a puzzle, and avoiding that needs Pro, from $99 a month. Drop-off on hCaptcha challenges can reach 5 to 15 percent, depending on difficulty.

More detail is in [Cap vs hCaptcha](./alternatives/hcaptcha.md).

### 7. reCAPTCHA

reCAPTCHA is Google's long-standing CAPTCHA, in v2 with the "I'm not a robot" checkbox and in v3 with an invisible score.

- **Suits:** sites built on Google's products.
- **Strengths:** familiar to visitors and free up to 10,000 assessments a month.
- **Tradeoffs:** it sends visitor data to Google. Automated solvers handle v2's image puzzles about as fast as people do, v3 can give low scores to visitors on VPNs and privacy browsers, and Google bills by assessment above the free tier.

More detail is in [Cap vs reCAPTCHA](./alternatives/recaptcha.md), and the steps to switch are in [Migrating from reCAPTCHA](./alternatives/migrate-from-recaptcha.md).

### Other alternatives

- **Anubis** is a check that sits in front of whole sites at the proxy rather than a form CAPTCHA. More detail is in [Cap vs Anubis](./alternatives/anubis.md).
- **mCAPTCHA** is an open-source proof-of-work CAPTCHA with an AGPL-3.0 core and its own server. It is still before version 1.0, its last commit was in October 2025, and the AGPL license makes commercial embedding harder. More detail is in [Cap vs mCaptcha](./alternatives/mcaptcha.md).

MTCaptcha, GeeTest and Arkose Labs are in the [full comparison](./alternatives.md#mtcaptcha).

## FAQ

### What is the best CAPTCHA alternative?

It depends on what you need. Cap suits self-hosted, open-source protection with no fees, Turnstile suits sites already on Cloudflare, FriendlyCaptcha suits teams that want a managed EU proof-of-work vendor, and ALTCHA suits developers who want a library inside their own backend.

### What is the best open-source CAPTCHA alternative?

Cap and ALTCHA are the two most complete. Cap includes a server, a dashboard and instrumentation challenges, and ALTCHA's open-source version is a widget you connect to your own backend. There's more in [open-source CAPTCHA options](./open-source-captcha.md).

### What is the best self-hosted CAPTCHA?

Cap's server, capd, runs in one Docker container next to Valkey, manages several site keys from a web dashboard and doesn't send visitor data to a third party.

### Which CAPTCHA alternative is best for privacy?

A self-hosted proof-of-work CAPTCHA, because it doesn't need fingerprinting or behavioral profiling. Cap's widget sets no cookies and sends visitor data only to your own server.

### Which CAPTCHA alternative has the best user experience?

One without visual puzzles. Cap shows a checkbox with a progress percentage, Turnstile and SilentShield are invisible when their models trust the visitor, and hCaptcha and reCAPTCHA v2 can still show image challenges.

### What is the best invisible CAPTCHA?

Turnstile and SilentShield are invisible for most visitors, but they rely on fingerprinting or behavioral scoring by a model you can't inspect. Cap's [floating](./floating.md) and [invisible](./invisible.md) modes hide the widget until the form is submitted and still use proof of work.

### Is Cap a good alternative to reCAPTCHA?

Yes. Cap's `/siteverify` endpoint takes the same fields as reCAPTCHA's, so code that only reads `success` needs a new URL and secret, and you can run both during the switch. Cap is open source, self-hosted and never shows image puzzles.

## See also

- [Privacy-first bot protection](./privacy-first-bot-protection.md)
- [Feature comparison](./alternatives.md)
- [CAPTCHA and conversion rate](./captcha-conversion-rate.md)
- [Bot protection for mobile forms](./mobile-form-bot-protection.md)
- [Live demo](./demo.md)
