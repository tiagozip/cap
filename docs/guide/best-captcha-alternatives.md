---
title: Best CAPTCHA Alternatives for 2026
description: "CAPTCHA alternatives for 2026 compared: Cap, Turnstile, ALTCHA, FriendlyCaptcha, SilentShield, hCaptcha and reCAPTCHA on privacy, UX and cost."
faq:
  - q: What is the best CAPTCHA alternative?
    a: "It depends on what you need. Cap suits self-hosted, open-source protection with no fees, Turnstile suits sites already on Cloudflare, FriendlyCaptcha suits teams that want a managed EU proof-of-work vendor, and ALTCHA suits developers who want a small library."
  - q: What is the best open-source CAPTCHA alternative?
    a: "Cap and ALTCHA are the two most complete. Cap includes a server, a dashboard and instrumentation challenges, and ALTCHA's open-source version is a widget you connect to your own backend."
  - q: What is the best self-hosted CAPTCHA?
    a: "Cap's server, capd, runs in one Docker container next to Valkey, manages several site keys from a web dashboard and doesn't send visitor data to a third party."
  - q: Which CAPTCHA alternative is best for privacy?
    a: "A self-hosted proof-of-work CAPTCHA, because it doesn't need fingerprinting or behavioral profiling. Cap's widget sets no cookies and sends visitor data only to your own server."
  - q: Which CAPTCHA alternative has the best user experience?
    a: "One without visual puzzles. Cap shows a checkbox with a progress percentage, Turnstile and SilentShield are invisible when their models trust the visitor, and hCaptcha and reCAPTCHA v2 can still show image challenges."
  - q: What is the best invisible CAPTCHA?
    a: "Turnstile and SilentShield are invisible by default, but they rely on fingerprinting or behavioral scoring, and you can't override their decisions. Cap's floating and invisible modes hide the widget until the form is submitted and still use proof of work."
  - q: Is Cap a good alternative to reCAPTCHA?
    a: "Yes. Cap's siteverify endpoint takes the same fields as reCAPTCHA's, so code that only reads success needs a new URL and secret, and you can run both during the switch. Cap is open source, self-hosted and never shows image puzzles."
---

# Best CAPTCHA Alternatives for 2026

The right CAPTCHA alternative depends on what you need. **Cap**, an open-source, self-hosted proof-of-work CAPTCHA, suits teams that want privacy and no per-request fees. **Cloudflare Turnstile** suits sites already on Cloudflare that don't want to host anything. **FriendlyCaptcha** suits teams that want a paid, managed, EU-hosted proof-of-work service. **ALTCHA** suits developers who want a small open-source proof-of-work library and nothing else.

Cap replaces visual puzzles with proof of work and [instrumentation challenges](./instrumentation.md), and its server runs in one Docker container next to Valkey.

::: tip Bias
Cap's maintainers wrote this comparison. The criteria are listed so you can weigh them yourself, and each entry says where a competitor fits better.
:::

## Comparison

| Product | Suits | Open source | Self-hosted | Privacy-first | Free at scale | UX | Bot resistance |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| **Cap** | Full control, privacy, no fees | ✅ Apache 2.0 | ✅ | ✅ | ✅ | Checkbox, no puzzles | Proof of work and instrumentation |
| Cloudflare Turnstile | Sites on Cloudflare | ❌ | ❌ | 🟨 Fingerprinting | ✅ | Invisible, can fail on privacy browsers | Network signals |
| ALTCHA | Small open-source library | ✅ MIT for the widget | ✅ | ✅ | ✅ | Checkbox, no puzzles | Proof of work only in the open-source version |
| FriendlyCaptcha | Managed EU proof-of-work service | 🟨 Clients only | ❌ | ✅ | ❌ Quotas | Invisible or checkbox | Proof of work only |
| hCaptcha | Enterprises that accept puzzles | ❌ | ❌ | 🟨 | 🟨 | Image puzzles | Strong, with image puzzles |
| reCAPTCHA | Sites built on Google | ❌ | ❌ | ❌ | 🟨 | Puzzles or a risk score | Mixed |
| SilentShield | WordPress, managed and invisible | ❌ | ❌ | 🟨 Behavioral | ❌ 500 requests a month free | Invisible | Behavioral model |

The [feature comparison](./alternatives.md) has all 12 criteria, including error rates, GDPR, customization and RSW support.

## Ranked alternatives

### 1. Cap

Cap is an open-source CAPTCHA licensed under Apache 2.0 that you host yourself. Instead of guessing who is human, it makes automation cost CPU time. Visitors click one checkbox, a proof of work runs in their browser, and [instrumentation challenges](./instrumentation.md) check that the browser is real.

- **Suits:** teams that want full control, privacy and no bill at any traffic volume.
- **Strengths:** two separate checks, a widget script of about 20 KB gzipped, a difficulty you set per site key and raise with rules for suspicious traffic, a `/siteverify` endpoint that takes the same fields as reCAPTCHA's, and a dashboard for several site keys. It doesn't rely on fingerprinting, so it works in privacy browsers like Brave and Librewolf.
- **Tradeoffs:** you host it, as one Docker container next to Valkey. capd idles at about 30 MB of memory and fits on a $5 VPS. There is no hosted version.
- **Privacy:** the widget sets no cookies, and the browser checks it runs send their results only to your capd. The details are under [compliance](./compliance.md).

The [quickstart](./index.md) sets it up.

### 2. Cloudflare Turnstile

Turnstile is Cloudflare's free CAPTCHA replacement. It runs invisible challenges based on Cloudflare's network signals and browser fingerprinting.

- **Suits:** sites whose traffic already goes through Cloudflare and that don't want to host anything.
- **Strengths:** free, fully managed, invisible for most visitors and easy to add.
- **Tradeoffs:** closed source and not self-hostable. When Cloudflare flags a visitor as suspicious, you can't override it, and [Brave's issue tracker](https://github.com/brave/brave-browser/issues/45608) has reports of Turnstile failing in Brave.
- **Privacy:** better than reCAPTCHA, but the client talks to `challenges.cloudflare.com` wherever the widget loads, and it relies on fingerprinting.

More detail is in [Cap vs Turnstile](./alternatives/turnstile.md).

### 3. ALTCHA

ALTCHA is the open-source project closest to Cap. It uses proof of work and doesn't depend on a third party.

- **Suits:** developers who want a small proof-of-work widget with no separate service.
- **Strengths:** open source with an MIT-licensed widget, self-hostable, GDPR-friendly and well documented.
- **Tradeoffs:** the open-source version uses proof of work only, and the machine-learning second layer needs the paid Sentinel product. Version 3.8.0's widget is about 37 KB gzipped. There's no standalone server or dashboard.

More detail is in [Cap vs ALTCHA](./alternatives/altcha.md).

### 4. FriendlyCaptcha

FriendlyCaptcha was one of the first proof-of-work CAPTCHAs, and it is now a hosted commercial service focused on EU privacy compliance.

- **Suits:** teams that want a vendor with a contract, an SLA and EU hosting, and whose traffic fits a paid tier.
- **Strengths:** a proof-of-work model, GDPR-friendly design, an accessible widget and no puzzles.
- **Tradeoffs:** the server is proprietary and can't be self-hosted. Pricing starts at €9 a month for 1,000 requests a month and rises with volume.

More detail is in [Cap vs FriendlyCaptcha](./alternatives/friendlycaptcha.md).

### 5. SilentShield

SilentShield is a hosted, invisible bot-protection service from the German company Forge12, used mostly through its WordPress plugin. According to Forge12, a machine-learning model scores interaction patterns such as mouse movement, keyboard input, scrolling and timing.

- **Suits:** WordPress sites that want invisible protection with nothing to set up and accept a request quota.
- **Strengths:** invisible for most visitors, EU servers, first-party plugins for CF7, WPForms, Elementor and WooCommerce, and a client that Forge12 states is under 10 KB.
- **Tradeoffs:** closed source and not self-hostable. The free tier allows 500 requests a month, and paid tiers start at €9 a month for 5,000. Bots that imitate human input attack the classifier directly, and unlike proof of work, behavioral scoring doesn't make each attempt cost the attacker CPU time.

More detail is in [Cap vs SilentShield](./alternatives/silentshield.md).

### 6. hCaptcha

hCaptcha is reCAPTCHA's main commercial rival, built on image-labeling puzzles.

- **Suits:** large companies that need strong protection and accept image puzzles.
- **Strengths:** strong bot resistance, enterprise features and compliance options.
- **Tradeoffs:** visitors see image puzzles, more often on the free tier. In a [2023 study by Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 18 to 32 seconds on hCaptcha challenges. Drop-off on hCaptcha challenges can reach 5 to 15 percent, depending on difficulty.

More detail is in [Cap vs hCaptcha](./alternatives/hcaptcha.md).

### 7. reCAPTCHA

reCAPTCHA is Google's long-standing CAPTCHA, in v2 with the "I'm not a robot" checkbox and in v3 with an invisible score.

- **Suits:** sites built on Google's products.
- **Strengths:** familiar to visitors and free up to 10,000 assessments a month.
- **Tradeoffs:** it sends visitor data to Google. Its main script was about 360 KB gzipped in December 2026. Automated solvers handle v2's image puzzles about as fast as people do, v3 can give low scores to visitors on VPNs and privacy browsers, and Google [bills by assessment](https://docs.cloud.google.com/recaptcha/docs/billing-information) above the free tier.

More detail is in [Cap vs reCAPTCHA](./alternatives/recaptcha.md), and the steps to switch are in [Migrating from reCAPTCHA](./alternatives/migrate-from-recaptcha.md).

### Other alternatives

- **Anubis** is a proof-of-work check that sits in front of whole sites at the proxy rather than a form CAPTCHA. More detail is in [Cap vs Anubis](./alternatives/anubis.md).
- **mCAPTCHA** is an open-source proof-of-work CAPTCHA with an AGPL-3.0 core and its own standalone server. It is still before version 1.0, releases are infrequent, its widget bundle is larger than Cap's or ALTCHA's, and the AGPL license makes commercial embedding harder. More detail is in [open-source CAPTCHA options](./open-source-captcha.md).

MTCaptcha, GeeTest and Arkose Labs are in the [full comparison](./alternatives.md).

## Choosing an alternative

1. If you don't want to host anything, Turnstile is free and Cloudflare decides who passes, and FriendlyCaptcha is a paid EU proof-of-work service.
2. If you want open source and control, use Cap, either as a self-hosted server with a dashboard or as the [capjs-core server library](./capjs-core.md). ALTCHA is another library-only option.
3. If conversion matters most, avoid anything that can show image puzzles. Image puzzles have a [measurable cost to conversion](./captcha-conversion-rate.md).
4. If most of your traffic is mobile, read about [bot protection for mobile forms](./mobile-form-bot-protection.md).
5. If you run a low-traffic WordPress site, SilentShield's plugin is convenient, and Cap also works there through community integrations without a quota.

## FAQ

### What is the best CAPTCHA alternative?

It depends on what you need. Cap suits self-hosted, open-source protection with no fees, Turnstile suits sites already on Cloudflare, FriendlyCaptcha suits teams that want a managed EU proof-of-work vendor, and ALTCHA suits developers who want a small library.

### What is the best open-source CAPTCHA alternative?

Cap and ALTCHA are the two most complete. Cap includes a server, a dashboard and instrumentation challenges, and ALTCHA's open-source version is a widget you connect to your own backend. There's more in [open-source CAPTCHA options](./open-source-captcha.md).

### What is the best self-hosted CAPTCHA?

Cap's server, capd, runs in one Docker container next to Valkey, manages several site keys from a web dashboard and doesn't send visitor data to a third party.

### Which CAPTCHA alternative is best for privacy?

A self-hosted proof-of-work CAPTCHA, because it doesn't need fingerprinting or behavioral profiling. Cap's widget sets no cookies and sends visitor data only to your own server.

### Which CAPTCHA alternative has the best user experience?

One without visual puzzles. Cap shows a checkbox with a progress percentage, Turnstile and SilentShield are invisible when their models trust the visitor, and hCaptcha and reCAPTCHA v2 can still show image challenges.

### What is the best invisible CAPTCHA?

Turnstile and SilentShield are invisible by default, but they rely on fingerprinting or behavioral scoring, and you can't override their decisions. Cap's [floating](./floating.md) and [invisible](./invisible.md) modes hide the widget until the form is submitted and still use proof of work.

### Is Cap a good alternative to reCAPTCHA?

Yes. Cap's `/siteverify` endpoint takes the same fields as reCAPTCHA's, so code that only reads `success` needs a new URL and secret, and you can run both during the switch. Cap is open source, self-hosted and never shows image puzzles.

## See also

- [Feature comparison](./alternatives.md)
- [CAPTCHA and conversion rate](./captcha-conversion-rate.md)
- [Open-source CAPTCHA options](./open-source-captcha.md)
- [Live demo](./demo.md)
