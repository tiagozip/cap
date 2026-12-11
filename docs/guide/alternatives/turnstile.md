---
title: Cap vs Cloudflare Turnstile
description: "How Cap compares with Cloudflare Turnstile on hosting, control over verdicts, privacy browsers and customization, and how to switch."
---

# Cap vs Cloudflare Turnstile

Turnstile is Cloudflare's free CAPTCHA replacement. It runs invisible challenges and bases its verdicts on Cloudflare's network signals and on browser fingerprinting.

## Summary

Turnstile works well if you're already on Cloudflare and accept its verdicts. Cap suits you if you want to host the check yourself, set the difficulty and decide what happens to visitors you don't trust.

## Turnstile use cases

- Your traffic already goes through Cloudflare and you want to stay with one provider.
- You don't want to host anything. Cloudflare runs Turnstile for you.
- You're fine with Cloudflare deciding which visitors are suspicious, with no way to override it.

## Differences

- **Self-hosted.** Cap runs on your servers. Every Turnstile challenge goes through Cloudflare.
- **You set the policy.** When Turnstile decides a visitor looks suspicious, you can't override it. With Cap you set the difficulty yourself and [raise it with rules](../capd/index.md#adaptive-difficulty) for traffic you don't trust.
- **Privacy browsers.** Turnstile can fail on browsers that block or change fingerprinting signals. [Brave's issue tracker](https://github.com/brave/brave-browser/issues/45608) has reports of Turnstile failing in Brave while Chrome and Firefox pass on the same machine. Cap's proof of work doesn't use fingerprints.
- **Open source.** Cap is licensed under Apache 2.0. Turnstile's client and server are closed source.
- **No cookies.** Cap's widget sets no cookies. Turnstile's client talks to `challenges.cloudflare.com` on every page that shows the widget.
- **Customizable.** Cap has CSS variables for colors, size and shape. Turnstile's iframe offers a few fixed themes and sizes.

## Similarities

Cap's widget script is about 20 KB gzipped. In December 2026, Turnstile's `api.js` loader was about 28 KB gzipped, and it loads the challenge itself in an iframe on top of that.

Both can run without a visible widget. Cap does this with [floating mode](../floating.md) or [invisible mode](../invisible.md). Both also check the browser on top of the main challenge. Cap calls this an [instrumentation challenge](../instrumentation.md), and Turnstile calls it a managed challenge.

## Migration

Cap's `/siteverify` takes the same `secret` and `response` fields as Turnstile's, so code that reads only `success` needs a new URL and secret. On the client, replace `<div class="cf-turnstile">` with `<cap-widget>` and point it at your Cap instance, as shown in the [quickstart](../index.md).

## See also

- [Live demo](../demo.md)
- [How Cap detects bots](../effectiveness.md)
- [All alternatives](../alternatives.md)
- [Best CAPTCHA alternatives in 2026](../best-captcha-alternatives.md)
- [Bot protection for mobile forms](../mobile-form-bot-protection.md)
