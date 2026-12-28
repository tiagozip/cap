---
title: Cap vs Anubis
description: "How Cap and Anubis, two proof-of-work bot defenses, compare for protecting whole sites from scrapers and for protecting forms and logins."
---

# Cap vs Anubis

Anubis is an open-source check that self-hosters often put in front of their sites to keep out AI training crawlers and aggressive scrapers. Cap uses proof of work too. Cap's widget protects single actions like forms and signups, and [Cap Gate](../gate/index.md) protects whole sites.

## Summary

Both can put a check in front of a whole site or path. Only Cap also protects a single action, like a form submission, an API call or an account signup, while people browse the rest of the site without a check.

## Anubis use cases

- You want a check in front of a whole site or path, and nothing else.
- Some of your visitors browse without JavaScript. Anubis has a [challenge that works without it](https://anubis.techaro.lol/docs/admin/configuration/challenges/metarefresh), while Cap's widget needs JavaScript.
- You already run Anubis and it does what you need.

## Differences

- **Forms and whole sites.** Cap's widget protects forms, signups, contact pages and API endpoints. [Cap Gate](../gate/index.md) runs as a reverse proxy, as middleware or on Cloudflare Workers and puts a verification page in front of a whole site.
- **Challenges.** Anubis gives each request a weight and [picks a challenge from it](https://anubis.techaro.lol/docs/admin/configuration/thresholds). By default, mildly suspicious requests get a page that refreshes itself, and only heavier ones get a proof of work. Cap runs a proof of work and [instrumentation challenges](../instrumentation.md) together, so a bot that solves the proof of work quickly still has to run in something that looks like a real browser.
- **Difficulty per action.** A check in front of every page has to stay small enough not to slow down browsing. With the widget, you can set a higher difficulty on signup or login forms without affecting the rest of the site.
- **A server with a dashboard.** capd has analytics, several site keys and a `/siteverify` endpoint that takes the same fields as reCAPTCHA's. You configure Anubis with a policy file.
- **A visible widget.** On a form, Cap's widget shows a checkbox and solve progress. Anubis shows its own interstitial page before the site loads.

## Using both

If you already run Anubis in front of a site, you can still put Cap's widget on the forms and API endpoints inside it.

## See also

- [Cap Gate](../gate/index.md)
- [Open-source tools to block AI scrapers](../open-source-anti-bot-tools.md)
- [Live demo](../demo.md)
- [All alternatives](../alternatives.md)
- [Open-source CAPTCHA options](../open-source-captcha.md)
