---
title: Cap vs hCaptcha
description: "How Cap compares with hCaptcha on image puzzles, pricing, client size and privacy, and how to switch your verification code."
---

# Cap vs hCaptcha

hCaptcha is a puzzle-based CAPTCHA that many sites adopted to move away from Google. Its free tier shows image puzzles. The paid Pro tier costs $99 a month billed annually or $139 billed monthly, includes 100,000 evaluations, and adds a mostly passive mode and analytics.

## Summary

If you moved to hCaptcha to leave Google, Cap removes the third party altogether, and your visitors don't see image puzzles.

## hCaptcha use cases

- You need hCaptcha Enterprise's threat-intelligence feed and risk scoring, and you have the budget for it.
- You're already integrated, and the migration would cost more than the differences below are worth to you.
- Your compliance program requires a visible puzzle for regulated actions.

## Differences

- **No image puzzles.** In a [2023 study by Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 18 to 32 seconds on hCaptcha challenges and answered 71 to 81 percent of them correctly. Drop-off on hCaptcha challenges can reach 5 to 15 percent, depending on difficulty. Cap never shows a puzzle. hCaptcha Pro's passive mode shows fewer puzzles, but it's a paid plan.
- **Client size.** Cap's widget script is about 20 KB gzipped. In December 2026, hCaptcha's `api.js` was about 210 KB gzipped.
- **No quota or overage.** hCaptcha Pro includes 100,000 evaluations a month and bills $0.99 per 1,000 after that. Cap has no per-request fee and fits on a $5 VPS.
- **Self-hosted.** Cap runs on your servers and loads nothing from `hcaptcha.com`.
- **Privacy browsers pass.** hCaptcha scores visitors with browser fingerprints and behavioral signals, which privacy browsers hide or change. Cap's browser checks look for automation and tampering, and privacy browsers such as Brave and LibreWolf pass them.
- **Open source.** Cap is licensed under Apache 2.0, and you can run it on networks with no internet access.

## Similarities

Both add a check of the browser environment on top of the visible challenge, both have invisible modes, and both work with an ordinary form submission.

## Migration

Cap's `/siteverify` takes the same `secret` and `response` fields as hCaptcha's. Code that reads only `success` needs a new URL and secret, but the error fields differ, so update any code that reads them. On the client, replace `<div class="h-captcha">` and `https://js.hcaptcha.com/1/api.js` with Cap's `<cap-widget>`, as shown in the [quickstart](../index.md).

To migrate gradually, put Cap on new forms first, keep hCaptcha on the old ones, and compare how many visitors complete each.

## See also

- [Live demo](../demo.md)
- [How Cap detects bots](../effectiveness.md)
- [All alternatives](../alternatives.md)
- [CAPTCHA and conversion rate](../captcha-conversion-rate.md)
- [Best CAPTCHA alternatives in 2026](../best-captcha-alternatives.md)
