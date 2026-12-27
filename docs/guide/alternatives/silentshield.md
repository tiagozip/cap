---
title: Cap vs SilentShield
description: "How Cap, an open-source self-hosted proof-of-work CAPTCHA, compares with SilentShield's hosted behavioral bot detection on privacy, pricing and control."
faq:
  - q: Is Cap better than SilentShield?
    a: "It depends on what you need. Cap suits teams that want to host their own CAPTCHA, read its code and pay no per-request fees. SilentShield suits sites on WordPress, Shopware, TYPO3 or Joomla that want a ready-made plugin with nothing to host and whose traffic fits its quota."
  - q: Is Cap open source?
    a: "Yes. The widget, the server library and capd are all licensed under Apache 2.0."
  - q: Is SilentShield open source?
    a: "No. SilentShield's detection runs on Forge12's servers, and you can't read or host it."
  - q: Which is better for self-hosting?
    a: "Cap, because SilentShield has no self-hosted version. capd runs in one Docker container next to Valkey."
  - q: Which is better for privacy-focused teams?
    a: "With Cap, visitor data stays on your servers. SilentShield processes data in Germany and sets no cookies, but it still receives each visitor's interaction signals."
---

# Cap vs SilentShield

SilentShield is a hosted, invisible bot-protection service built by Forge12, a German company. It scores visitors by how they behave, from mouse movement, keyboard input, scrolling and timing, and gives each submission one of three verdicts: human, suspicious or bot.

Cap is a free, open-source, self-hosted CAPTCHA that uses proof of work and [instrumentation challenges](../instrumentation.md) instead of puzzles. Every solve costs the bot CPU time, however well it imitates a person.

## Summary

Cap suits teams that want an open-source CAPTCHA on their own servers, with no request quota and a difficulty they set. SilentShield suits sites that want an invisible plugin with nothing to host, and whose traffic fits in a paid tier.

## Comparison

SilentShield's prices and limits are from its [pricing page](https://silentshield.io/en/pricing) in December 2026.

| | Cap | SilentShield |
| :-- | :-- | :-- |
| Open source | ✅ Apache 2.0, client and server | ❌ Closed-source service |
| Self-hosted | ✅ Docker, one container plus Valkey | ❌ Hosted only, on servers in Germany |
| Free to use | ✅ At any volume | 🟨 Up to 1,000 requests a month |
| Paid plans | ✅ None | €5 a month for 2,000 requests, €9 for 10,000, €24 for 50,000 |
| Over the quota | No quota | Submissions pass unchecked, unless the plan says otherwise |
| Main mechanism | Proof of work and instrumentation | Behavior scoring, with a proof of work for suspicious visitors |
| Settings you control | ✅ Difficulty, checks and rules per site key | 🟨 The bot threshold and what happens on each verdict |
| Detection code you can read | ✅ | ❌ |
| Visitor data sent to a vendor | ✅ No | ❌ Interaction signals go to SilentShield |
| Works without behavioral profiling | ✅ | ❌ |
| Widget script, gzipped | About 25 KB | [About 64 KB](https://silentshield.io/en/docs/faq/general) |
| reCAPTCHA-compatible `/siteverify` | ✅ | ❌ |
| WordPress plugin | [Community integrations](../community.md#integrations) | ✅ First-party, for CF7, WPForms, Elementor and WooCommerce |

SilentShield counts the server check as a request too, so [its own examples](https://silentshield.io/en/pricing) use two requests for each form submission.

## SilentShield use cases

- You run WordPress, Shopware, TYPO3 or Joomla and want a first-party plugin with nothing to host. The [WordPress plugin](https://wordpress.org/plugins/captcha-for-contact-form-7/) also has local checks that are free and work without an account.
- You want fully invisible protection and accept that a third-party model scores your visitors.
- Your form volume fits in a paid tier.
- Processing in Germany meets your compliance requirements.

## Differences

- **Open source throughout.** The widget, server and dashboard are licensed under Apache 2.0, so you can read exactly what runs in your visitors' browsers and on your servers. SilentShield's detection is proprietary.
- **Self-hosted, no quotas.** Cap runs on your own infrastructure with no per-request fees and no monthly cap. capd idles at about 30 MB of memory and fits on a $5 VPS.
- **A cost for every visitor.** SilentShield asks for a [proof of work](https://silentshield.io/en/docs/features/adaptive-challenge) when its score looks suspicious, so a bot that replays recorded human input and scores well skips it. With Cap every solve costs CPU time, and [instrumentation challenges](../instrumentation.md) check the browser separately.
- **What you can change.** In SilentShield you set the [threshold](https://silentshield.io/en/docs/features/behavior-analysis) for the bot verdict and choose whether each verdict is let through, asked or rejected. The score itself comes from a model you can't inspect. With Cap you set the difficulty per site key and [raise it with rules](../capd/index.md#adaptive-difficulty) for traffic you don't trust.
- **No vendor in the request path.** Cap doesn't send your visitors' interaction patterns or IP addresses to a bot-detection vendor.
- **Compatible verification.** Cap's `/siteverify` takes the same `secret` and `response` fields as reCAPTCHA's, so existing verification code needs a new URL and secret.

## Similarities

- Neither service shows image puzzles to visitors. SilentShield falls back to an arithmetic question when a visitor's browser can't finish its proof of work.
- Neither sets cookies on visitors, and both are designed with GDPR in mind.
- Both stay out of the way for most legitimate visitors.

## Privacy and data control

SilentShield stores and checks data on servers in Germany. Requests go through Cloudflare's network by default, and [its EU endpoint](https://silentshield.io/) skips that. In its standard mode it also stores [hashed canvas, WebGL and audio fingerprints](https://silentshield.io/en/docs/features/zero-pii), which a setting turns off. It still has to observe how each visitor moves, types and scrolls, and it processes that data on infrastructure you don't control.

Cap sends nothing to a vendor, because you host it. [What capd stores](../compliance.md#stored-data) is up to you.

## FAQ

### Is Cap better than SilentShield?

It depends on what you need. Cap suits teams that want to host their own CAPTCHA, read its code and pay no per-request fees. SilentShield suits sites on WordPress, Shopware, TYPO3 or Joomla that want a ready-made plugin with nothing to host and whose traffic fits its quota.

### Is Cap open source?

Yes. The widget, the server library and capd are all licensed under Apache 2.0.

### Is SilentShield open source?

No. SilentShield's detection runs on Forge12's servers, and you can't read or host it.

### Which is better for self-hosting?

Cap, because SilentShield has no self-hosted version. capd runs in one Docker container next to Valkey.

### Which is better for privacy-focused teams?

With Cap, visitor data stays on your servers. SilentShield processes data in Germany and sets no cookies, but it still receives each visitor's interaction signals.

## See also

- [Live demo](../demo.md)
- [How Cap works](../workings.md)
- [All alternatives](../alternatives.md)
