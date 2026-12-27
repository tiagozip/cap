---
title: Cap vs Cloudflare Turnstile
description: "How Cap compares with Cloudflare Turnstile on hosting, control over verdicts, privacy browsers and customization, and how to switch."
---

# Cap vs Cloudflare Turnstile

Turnstile is Cloudflare's free CAPTCHA replacement. It runs [small challenges in the background](https://developers.cloudflare.com/turnstile/), including proof of work and checks for browser quirks, and combines them with signals such as the visitor's IP address and TLS fingerprint.

## Summary

Turnstile works well if you want a free service with nothing to host and accept its verdicts. Cap suits you if you want to host the check yourself, set the difficulty and decide what happens to visitors you don't trust.

## Turnstile use cases

- You don't want to host anything. Cloudflare runs Turnstile for you, and it works on sites that don't use Cloudflare for anything else.
- Your traffic already goes through Cloudflare and you want to stay with one provider.
- You're fine with Cloudflare deciding which visitors are suspicious, with no way to override it.
- You fit the [free plan](https://developers.cloudflare.com/turnstile/plans/), which has unlimited challenges, 20 widgets per account and 10 hostnames per widget.

## Differences

- **Self-hosted.** Cap runs on your servers. Every Turnstile challenge goes through Cloudflare.
- **You set the policy.** Turnstile lets you pick a widget mode, but when it decides a visitor looks suspicious, you can't override it. With Cap you set the difficulty yourself and [raise it with rules](../capd/index.md#adaptive-difficulty) for traffic you don't trust.
- **Privacy browsers.** Turnstile can fail on browsers that block or change fingerprinting signals. [Brave's issue tracker](https://github.com/brave/brave-browser/issues/45608) has reports of Turnstile failing in Brave while Chrome and Firefox pass on the same machine. Cap's proof of work doesn't use fingerprints.
- **Open source.** Cap is licensed under Apache 2.0. Turnstile's client and server are closed source.
- **Third-party requests.** Turnstile's client talks to `challenges.cloudflare.com` on every page that shows the widget. Cap's widget talks to your server, and it loads its files from jsDelivr unless you [host them yourself](../widget.md#self-hosting-the-widget).
- **Customizable.** Cap has CSS variables for colors, size and shape. Turnstile's iframe offers a few fixed themes and sizes, and removing Cloudflare's branding needs Enterprise.
- **History.** Turnstile's free plan shows 7 days of analytics. capd keeps events until you [set a limit](../capd/index.md#retention).

## Similarities

Cap's widget script is about 25 KB gzipped. In December 2026, Turnstile's `api.js` loader was about 28 KB gzipped, and it loads the challenge itself in an iframe on top of that.

Both can run without a visible widget. Cap does this with [floating mode](../floating.md) or [invisible mode](../invisible.md). Both also check the browser on top of a proof of work, which in Cap is the [instrumentation challenge](../instrumentation.md). Cap sets no cookies, and Turnstile sets one only if you turn on [pre-clearance](https://developers.cloudflare.com/cloudflare-challenges/concepts/clearance/#pre-clearance-support-in-turnstile).

## Migration

Cap's `/siteverify` takes the same `secret` and `response` fields as Turnstile's, so the switch is a new widget tag, a new form field name and a new URL and secret on your server. The [names to replace](./migrate-from-recaptcha.md#hcaptcha-and-turnstile) and the differences in the response are in the migration guide.

## See also

- [Live demo](../demo.md)
- [How Cap works](../workings.md)
- [All alternatives](../alternatives.md)
- [Bot protection for mobile forms](../mobile-form-bot-protection.md)
