---
title: Migrating from reCAPTCHA to Cap
description: "How to replace reCAPTCHA with Cap: swap the widget and the siteverify call, check what differs in the response and switch without downtime."
---

# Migrating from reCAPTCHA to Cap

To replace reCAPTCHA with Cap, you run Cap's server, swap one script and one element on your page, and change the URL and secret your backend verifies tokens with. Cap is a self-hosted, open-source CAPTCHA whose `/siteverify` endpoint takes the same fields as reCAPTCHA's, and most teams finish the switch in an afternoon.

The same steps work for [hCaptcha and Turnstile](#hcaptcha-and-turnstile), with different names to replace.

## Migration steps

### 1. Set up a Cap instance

Follow the [quickstart](../index.md#_1-set-up-capd) to run capd, Cap's server, with Docker. Create a site key in the dashboard and copy both the **Site key** and the **Secret key**. Instrumentation challenges, which check for a real browser, are on by default. Leave them on.

Your visitors' browsers talk to capd directly, so in production it needs a public HTTPS address.

### 2. Swap the client widget

#### From v2, with a checkbox {#client-v2}

This is the reCAPTCHA code you remove:

```html
<script src="https://www.google.com/recaptcha/api.js" async defer></script>
<div class="g-recaptcha" data-sitekey="<your-recaptcha-site-key>"></div>
```

Cap's widget goes in the same place inside your `<form>`:

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
<cap-widget required data-cap-api-endpoint="https://<your-instance>/<site-key>/"></cap-widget>
```

reCAPTCHA added a `g-recaptcha-response` field to the form, and Cap adds a `cap-token` field when the visitor solves the widget. With `required`, the browser won't submit the form before that.

If you used `data-callback`, listen for the `solve` event instead:

```js
document.querySelector("cap-widget").addEventListener("solve", (e) => {
  const token = e.detail.token;
});
```

#### From v3, without a visible widget {#client-v3}

`grecaptcha.execute()` becomes `cap.solve()` in Cap's [invisible mode](../invisible.md). Load the same script, and add an empty field for the token:

```html
<form id="signup" action="/signup" method="POST">
  <input name="email" type="email" />
  <input name="cap-token" type="hidden" />
  <button type="submit">Sign up</button>
</form>

<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
<script>
  const cap = new Cap({ apiEndpoint: "https://<your-instance>/<site-key>/" });
  const form = document.querySelector("#signup");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { token } = await cap.solve({ action: "signup" });
    form.elements["cap-token"].value = token;
    form.submit();
  });
</script>
```

`cap.solve()` rejects when a solve fails, so [catch the error](../invisible.md#errors) and show the visitor a message.

v3 returned a score for your code to judge. Cap's answer is a pass or a fail, and you decide who gets a harder puzzle or a block with [rules in capd](../capd/index.md#adaptive-difficulty).

If your site has a Content Security Policy, replace the Google addresses in it with [the ones Cap's widget needs](../widget.md#content-security-policy).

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

Cap takes the same request, form encoding included, at your own instance:

```js
const { success } = await (
  await fetch("https://<your-instance>/<site-key>/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret: CAP_SECRET, response: token }),
  })
).json();
```

Read `token` from the `cap-token` form field instead of `g-recaptcha-response`. JSON bodies work too.

To check the result, submit the form once and look for the solve and its verification under **Events** in the dashboard.

## Compatibility

The request is compatible, but the response differs in a few places:

| | reCAPTCHA | Cap |
| --- | --- | --- |
| Request fields | `secret`, `response`, optional `remoteip` | `secret`, `response`, optional `remoteip` and `action` |
| Endpoint | Fixed `google.com` URL | Your own `/<site-key>/siteverify` |
| Success field | `success`, a boolean | `success`, a boolean |
| Error reporting | `error-codes`, an array | `error`, a string |
| Status of a failed check | `200` | `400`, `403` or `404` |
| Extra fields | `challenge_ts`, `hostname`, and `score` and `action` on v3 | `action` if the widget set one, `riskFlags` if a check found something, `behavior` with behavior scoring, `rules` if a rule matched |
| Token lifetime | 2 minutes, one use | 2 hours, one use |

capd only reads `remoteip` when you also send [account data](../capd/account-siteverify.md).

In practice, this means:

- Code that only checks `success` works after you change the URL and the secret.
- HTTP clients that throw on error statuses, such as axios or Python's `raise_for_status()`, throw when a token is invalid. Treat that as a failed check.
- Code that reads `error-codes`, `challenge_ts`, `hostname` or the v3 `score` needs updating. Cap doesn't return a reCAPTCHA-style risk score.
- If your backend SDK hardcodes Google's verify URL, switch to one that lets you set the endpoint, or call `/siteverify` directly with the two fields.

## Zero-downtime migration

Deploy the backend first, in a version that accepts a token from either service. Pages your visitors already have open keep working, and you can roll the new widget out form by form.

```js
const verify = async (url, secret, response) => {
  if (!response) return false;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response }),
  });
  const { success } = await res.json();
  return success === true;
};

const isHuman = async (form) =>
  (await verify("https://<your-instance>/<site-key>/siteverify", CAP_SECRET, form.get("cap-token"))) ||
  (await verify("https://www.google.com/recaptcha/api/siteverify", RECAPTCHA_SECRET, form.get("g-recaptcha-response")));
```

On v3, keep your score check on the Google side. Watch the verifications under **Events** in the dashboard, and when the numbers look right, remove the reCAPTCHA script, element and server call. Until then a bot can pick whichever check is easier for it.

## hCaptcha and Turnstile {#hcaptcha-and-turnstile}

Both use the same `secret` and `response` fields, so the steps above apply with these names:

| | reCAPTCHA | hCaptcha | Turnstile | Cap |
| --- | --- | --- | --- | --- |
| Script | `www.google.com/recaptcha/api.js` | `js.hcaptcha.com/1/api.js` | `challenges.cloudflare.com/turnstile/v0/api.js` | `cdn.jsdelivr.net/npm/cap-widget@<version>` |
| Element | `<div class="g-recaptcha">` | `<div class="h-captcha">` | `<div class="cf-turnstile">` | `<cap-widget>` |
| Form field | `g-recaptcha-response` | `h-captcha-response` | `cf-turnstile-response` | `cap-token` |
| Verify URL | `www.google.com/recaptcha/api/siteverify` | `api.hcaptcha.com/siteverify` | `challenges.cloudflare.com/turnstile/v0/siteverify` | `<your-instance>/<site-key>/siteverify` |

Both also report errors in an `error-codes` array, which Cap replaces with one `error` string.

## reCAPTCHA changes

Google has moved reCAPTCHA into Google Cloud, where it is now part of a product called Fraud Defense. Its [migration overview](https://docs.cloud.google.com/recaptcha/docs/migration-overview) sets out what that changes:

- You can't create new Classic keys anymore. Google scheduled the automatic move of the remaining ones into Google Cloud projects from late 2025 to early 2026.
- A migrated key keeps working without code changes, but its API access is tied to a Google Cloud project.
- The free tier covers [10,000 assessments a month](https://docs.cloud.google.com/recaptcha/docs/billing-information) for each organization, across all its keys and sites. With billing on, 10,001 to 100,000 assessments a month cost a flat $8, and each 1,000 after that costs $1.
- Without billing, `/siteverify` requests past the free tier fail open. Google answers `success: true` with a score of 0.9, so the form is unprotected until the next month.

Keeping reCAPTCHA past the free tier means keeping a Google Cloud project, a billing account and metered assessments. Cap needs none of these.

## Reasons to switch

- **No third party.** reCAPTCHA loads scripts from `google.com` and sends signals about each visitor to Google. Cap's widget sends visitor data only to your capd.
- **Two checks.** Cap pairs proof of work with [instrumentation challenges](../instrumentation.md), which check that the solve ran in a real browser. YouTube and X use the same kind of browser check, and Cap runs both against your own server.
- **Used in production.** Cap solved about 1 billion challenges in Q1 2026, according to jsDelivr, and AdGuard and Bunny.net run it in production.
- **Fast for visitors.** At the default difficulty, a solve takes [about half a second on a desktop and 1 to 2 seconds on recent phones](../hashwx.md#cost), and visitors don't see image puzzles.

Pricing, script size and the cases where reCAPTCHA fits better are in [Cap vs reCAPTCHA](./recaptcha.md).

## See also

- [Quickstart](../index.md)
- [Error codes](../error-codes.md#siteverify)
- [Invisible mode](../invisible.md)
- [Live demo](../demo.md)
