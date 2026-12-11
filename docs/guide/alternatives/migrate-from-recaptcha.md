---
title: Migrating from reCAPTCHA to Cap
description: "How to replace reCAPTCHA with Cap: swap the widget and the siteverify call, check what differs in the response and switch without downtime."
---

# Migrating from reCAPTCHA to Cap

Google is moving reCAPTCHA into Google Cloud and migrating Classic keys onto Google Cloud projects, so you have to change your integration either way. This guide replaces reCAPTCHA with Cap, a self-hosted, open-source CAPTCHA whose `/siteverify` endpoint takes the same fields as reCAPTCHA's.

## Reasons to switch

- **No third party.** Cap pairs proof of work with [instrumentation challenges](../instrumentation.md), which check that the solve ran in a real browser. YouTube and X use the same kind of browser check, and Cap runs both against your own server.
- **Smaller and invisible.** Cap's widget script is about 20 KB gzipped. In December 2026, reCAPTCHA's main script was about 360 KB gzipped. At the default difficulty, a solve takes [about a second on a desktop and 1 to 2 seconds on recent phones](../hashwx.md#cost), and visitors don't see image puzzles.
- **Used in production.** Cap solved about 1 billion challenges in Q1 2026, according to jsDelivr, and AdGuard and Bunny.net run it in production.
- **No metering.** Cap needs no Google Cloud project, no billing account and no per-assessment fee. capd runs in one Docker container next to Valkey, idles at about 30 MB of memory and fits on a $5 VPS.
- **Private by default.** reCAPTCHA loads scripts from `google.com` and sends signals about each visitor to Google. Cap's widget sends visitor data only to your capd.
- **You set the difficulty.** reCAPTCHA v3 can give low scores to visitors on VPNs, Tor and privacy browsers, and you can't see why. With Cap you set the difficulty yourself.
- **Open source.** Cap is licensed under Apache 2.0, so you can read, change and run all of it.

There is a longer [comparison of Cap and reCAPTCHA](./recaptcha.md).

## reCAPTCHA changes

Google's [migration overview](https://docs.cloud.google.com/recaptcha/docs/migration-overview) sets out these changes:

- You can't create new Classic keys anymore.
- Classic keys that weren't migrated by hand were migrated automatically into Google Cloud projects in late 2025.
- A migrated key's API access is tied to a Google Cloud project. The free tier covers [10,000 assessments a month](https://docs.cloud.google.com/recaptcha/docs/billing-information) for each organization, and you have to enable billing on the project to go past it.
- With billing on, 10,001 to 100,000 assessments a month cost a flat $8, and each 1,000 after that costs $1.

Keeping reCAPTCHA means keeping a Google Cloud project, a billing account and metered assessments. Cap needs none of these, and you choose when to switch.

## Migration steps

The migration has three steps, and you can run both systems in parallel while you switch.

### 1. Set up a Cap instance

Follow the [quickstart](../index.md) to run capd with Docker. Create a site key in the dashboard and copy both the **Site key** and the **Secret key**. Instrumentation challenges are on by default. Leave them on.

### 2. Swap the client widget

Replace the reCAPTCHA script and element with Cap's widget. This is the reCAPTCHA code you remove:

```html
<script src="https://www.google.com/recaptcha/api.js" async defer></script>
<div class="g-recaptcha" data-sitekey="<your-recaptcha-site-key>"></div>
```

Cap's widget goes in the same place:

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
<cap-widget data-cap-api-endpoint="https://<your-instance>/<site-key>/"></cap-widget>
```

Inside a `<form>`, the token handling carries over. reCAPTCHA added a `g-recaptcha-response` field to the form, and Cap adds a `cap-token` field when the visitor solves the widget. Outside a form, listen for the `solve` event:

```js
document.querySelector("cap-widget").addEventListener("solve", (e) => {
  const token = e.detail.token;
});
```

### 3. Swap the server verification

reCAPTCHA verification posts `secret` and `response` to a fixed Google URL. This is the call you replace:

```js
const { success } = await (
  await fetch("https://www.google.com/recaptcha/api/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret: RECAPTCHA_SECRET, response: token }),
  })
).json();
```

Cap takes the same two fields, posted to your own instance:

```js
const { success } = await (
  await fetch("https://<your-instance>/<site-key>/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: CAP_SECRET, response: token }),
  })
).json();
```

Read the token from the `cap-token` form field, or from the `solve` event, instead of `g-recaptcha-response`.

## Compatibility

The request is compatible, but the response differs in a few fields:

| | reCAPTCHA | Cap |
| --- | --- | --- |
| Request fields | `secret`, `response`, optional `remoteip` | `secret`, `response`, optional `remoteip` |
| Endpoint | Fixed `google.com` URL | Your own `/<site-key>/siteverify` |
| Success field | `success`, a boolean | `success`, a boolean |
| Error reporting | `error-codes`, an array | `error`, a string |
| Extra fields | `challenge_ts`, `hostname`, and `score` on v3 | `riskFlags`, `behavior` and `rules` on keys with behavior scoring or rules |

capd only reads `remoteip` when you also send [account data](../capd/account-siteverify.md).

In practice, this means:

- Code that only checks `success` works after you change the URL and the secret.
- Code that reads `error-codes`, `challenge_ts`, `hostname` or the v3 `score` needs updating. Cap doesn't return a reCAPTCHA-style risk score.
- If your backend SDK hardcodes Google's verify URL, switch to one that lets you set the endpoint, or call `/siteverify` directly with the two fields.

## Zero-downtime migration

Mount Cap on a separate element and have your backend accept either a valid `cap-token` or a valid `g-recaptcha-response` while you switch. Watch how many Cap verifications succeed in your logs. When the numbers look right, remove the reCAPTCHA script, element and server call. Most teams finish the switch in an afternoon.

## See also

- [Live demo](../demo.md)
- [Cap vs reCAPTCHA](./recaptcha.md)
- [How Cap detects bots](../effectiveness.md)
- [Quickstart](../index.md)
