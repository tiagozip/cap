---
title: Cap vs hCaptcha
description: "How Cap compares with hCaptcha on image puzzles, pricing, client size and privacy, and how to switch your verification code."
---

# Cap vs hCaptcha

hCaptcha is a puzzle-based CAPTCHA that many sites adopted to move away from Google. On its free plan, [most visitors see a challenge](https://www.hcaptcha.com/pro). The paid Pro plan adds a mode that hCaptcha says challenges fewer than 0.1 percent of legitimate visitors.

## Summary

If you moved to hCaptcha to leave Google, Cap removes the third party altogether, and your visitors don't see image puzzles. hCaptcha is the better fit if you want someone else to run the service and analyze attacks for you.

## hCaptcha use cases

- You need hCaptcha Enterprise's threat-intelligence feed and risk scoring, and you have the budget for it.
- You don't want to run a server, and your traffic fits the free plan or Pro.
- Your compliance program requires a visible puzzle for regulated actions.
- You're already integrated, and the migration would cost more than the differences below are worth to you.

## Differences

- **No image puzzles.** In a [2023 study by Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf), people took 18 to 32 seconds on hCaptcha challenges and answered 71 to 81 percent of them correctly. Drop-off on hCaptcha challenges can reach 5 to 15 percent, depending on difficulty. Cap never shows a puzzle.
- **No quota or overage.** hCaptcha's free plan covers [10,000 requests a month](https://www.hcaptcha.com/plans). [Pro](https://www.hcaptcha.com/pricing) costs $99 a month billed annually or $139 billed monthly, includes 100,000 evaluations and bills $0.99 per 1,000 after that. Cap has no per-request fee and fits on a $5 VPS.
- **Client size.** Cap's widget script is about 25 KB gzipped. In December 2026, hCaptcha's `api.js` was about 210 KB gzipped.
- **Self-hosted.** Cap runs on your servers and loads nothing from `hcaptcha.com`.
- **Privacy browsers pass.** hCaptcha scores visitors with browser fingerprints and [behavioral signals](https://www.hcaptcha.com/privacy) such as mouse movement and key presses, which privacy browsers can hide or change. Cap's browser checks look for automation and tampering, and privacy browsers such as Brave and LibreWolf pass them.
- **Customization on every install.** Cap's widget has CSS variables for colors, size and shape. hCaptcha's custom themes need Pro.
- **Open source.** Cap is licensed under Apache 2.0, and you can run it on networks with no internet access.

## Similarities

Both add a check of the browser environment on top of the visible challenge, both have invisible modes, and both work with an ordinary form submission.

## Migration

Cap's `/siteverify` takes the same `secret` and `response` fields as hCaptcha's, so the switch is a new widget tag, a new form field name and a new URL and secret on your server. The [names to replace](./migrate-from-recaptcha.md#hcaptcha-and-turnstile) and the differences in the response are in the migration guide.

To migrate gradually, put Cap on new forms first, keep hCaptcha on the old ones, and compare how many visitors complete each.

## See also

- [Live demo](../demo.md)
- [How Cap works](../workings.md)
- [All alternatives](../alternatives.md)
- [CAPTCHA and conversion rate](../captcha-conversion-rate.md)
