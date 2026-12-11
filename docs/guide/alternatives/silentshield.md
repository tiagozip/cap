---
title: Cap vs SilentShield
description: "How Cap, an open-source self-hosted proof-of-work CAPTCHA, compares with SilentShield's hosted behavioral bot detection on privacy, pricing and control."
faq:
  - q: Is Cap better than SilentShield?
    a: "It depends on what you need. Cap suits teams that want to host their own CAPTCHA, read its code and pay no per-request fees. SilentShield suits WordPress sites that want an invisible plugin with nothing to host and whose traffic fits its quota."
  - q: Is Cap open source?
    a: "Yes. The widget, the server library and capd are all licensed under Apache 2.0."
  - q: Is SilentShield open source?
    a: "No. SilentShield's detection runs on Forge12's servers, and you can't read or host it."
  - q: Which is better for self-hosting?
    a: "Cap, because SilentShield has no self-hosted version. capd runs in one Docker container next to Valkey."
  - q: Which is better for privacy-focused teams?
    a: "With Cap, visitor data stays on your servers. SilentShield processes data in the EU, but it still receives each visitor's interaction signals."
---

# Cap vs SilentShield

SilentShield is a hosted, invisible bot-protection service built by Forge12, a German company. It classifies visitors by how they behave: a machine-learning model looks at mouse movement, keyboard input, scrolling and timing, so most people never see a challenge. Most sites use it through its WordPress plugin for Contact Form 7, WPForms and Elementor.

Cap is a free, open-source, self-hosted CAPTCHA that uses proof of work and [instrumentation challenges](../instrumentation.md) instead of puzzles. Every solve costs the bot CPU time, however well it imitates a person.

## Summary

Cap suits teams that want an open-source CAPTCHA on their own servers, with no request quota and a difficulty they set. SilentShield suits WordPress sites that want an invisible plugin with nothing to host, and whose traffic fits in a paid tier. SilentShield's model decides who passes on Forge12's servers, while Cap's challenges run on yours under your rules.

## Comparison

| | Cap | SilentShield |
| :-- | :-- | :-- |
| Open source | ✅ Apache 2.0, client and server | ❌ Closed-source service |
| Self-hosted | ✅ Docker, one container plus Valkey | ❌ Hosted only, on EU servers |
| Free to use | ✅ At any volume | 🟨 Up to 500 requests a month |
| Per-request fees | ✅ None | ❌ €9 a month for 5,000 requests, €29 a month for 25,000 |
| Main mechanism | Proof of work and instrumentation | Behavioral analysis of mouse, keyboard, scroll and timing |
| Difficulty you control | ✅ Set per site key, raised by your rules | ❌ The model decides |
| Detection code you can read | ✅ | ❌ |
| Visitor data sent to a vendor | ✅ No | ❌ Interaction signals go to SilentShield |
| Works without behavioral profiling | ✅ | ❌ |
| Widget customization | ✅ CSS variables for colors, size and shape | Not applicable, invisible by default |
| reCAPTCHA-compatible `/siteverify` | ✅ | ❌ |
| WordPress plugin | Community integrations | ✅ First-party, for CF7, WPForms, Elementor and WooCommerce |

## SilentShield use cases

- You run a WordPress site and want a plugin with nothing to host.
- You want fully invisible protection and accept that a third-party model decides who passes.
- Your form volume fits in a paid tier.
- Processing in Germany meets your compliance requirements.

## Differences

- **Open source throughout.** The widget, server and dashboard are licensed under Apache 2.0, so you can read exactly what runs in your visitors' browsers and on your servers. SilentShield's detection is proprietary.
- **Self-hosted, no quotas.** Cap runs on your own infrastructure with no per-request fees and no monthly cap. capd idles at about 30 MB of memory and fits on a $5 VPS. SilentShield's free tier stops at 500 requests a month.
- **You set the difficulty.** A behavioral system produces a score, and when the model gets a visitor wrong there's no setting for you to change. With Cap you set the difficulty per site key and [raise it with rules](../capd/index.md#adaptive-difficulty) for traffic you don't trust.
- **A cost instead of a guess.** Bots that replay recorded human input, or drive a browser with humanized cursor movement, attack a behavioral classifier directly. Cap's proof of work costs CPU time even for a bot that behaves like a person, and [instrumentation challenges](../instrumentation.md) check the browser separately.
- **No vendor in the request path.** Cap doesn't send your visitors' interaction patterns or IP addresses to a bot-detection vendor.
- **Compatible verification.** Cap's `/siteverify` takes the same `secret` and `response` fields as reCAPTCHA's, so existing verification code needs a new URL and secret.

## Similarities

- Neither shows image puzzles or distorted text.
- Both are designed with GDPR in mind.
- Both have small clients. Forge12 states that SilentShield's is under 10 KB, and Cap's widget script is about 20 KB gzipped.
- Both stay out of the way for most legitimate visitors.

## Privacy and data control

Forge12 describes SilentShield as processing data only on EU servers and pseudonymizing it, which is a stronger position than reCAPTCHA's. SilentShield still has to observe how each visitor moves, types and scrolls, and it processes that data on infrastructure you don't control. Cap doesn't build a behavioral profile and sends nothing to a vendor, because you host it. The regulations Cap is designed around are covered under [compliance](../compliance.md).

## FAQ

### Is Cap better than SilentShield?

It depends on what you need. Cap suits teams that want to host their own CAPTCHA, read its code and pay no per-request fees. SilentShield suits WordPress sites that want an invisible plugin with nothing to host and whose traffic fits its quota.

### Is Cap open source?

Yes. The widget, the server library and capd are all licensed under Apache 2.0.

### Is SilentShield open source?

No. SilentShield's detection runs on Forge12's servers, and you can't read or host it.

### Which is better for self-hosting?

Cap, because SilentShield has no self-hosted version. capd runs in one Docker container next to Valkey.

### Which is better for privacy-focused teams?

With Cap, visitor data stays on your servers. SilentShield processes data in the EU, but it still receives each visitor's interaction signals.

## See also

- [Live demo](../demo.md)
- [How Cap detects bots](../effectiveness.md)
- [All alternatives](../alternatives.md)
- [Best CAPTCHA alternatives in 2026](../best-captcha-alternatives.md)
