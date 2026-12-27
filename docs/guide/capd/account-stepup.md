---
description: "How capd step-up works: which methods it offers, sending and checking email and SMS codes, the limits on codes, and how browsers and networks become trusted."
---

# Step-up

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

Step-up is the extra proof your site asks for when capd answers `challenge`, such as a passkey or a one-time code, before it lets the person in. capd can make the email or SMS code for you, or you can run your own second factor and tell capd it passed.

## Step-up methods {#which-methods-capd-offers}

`methods` in the account answer comes from the account's `factors`, strongest first, and `suggest` says which one to use:

| `suggest` | What to do |
| --- | --- |
| `passkey`, `security_key`, `totp`, `push` | Run your own check, then [call `/trust`](#trust-after-your-own-second-factor). |
| `mfa` | Run the account's own second factor. capd answers this when you sent `mfa: true` without `factors`. |
| `email_code` | Email the code in `account.stepup`. capd suggests this when `factors` has `email` and nothing stronger, or when you never sent `factors`. |
| `sms_code` | Text the code in `account.stepup`. SMS comes last because an attacker can take over a phone number with a SIM swap. |
| `verify_email` | On signups, [confirm the address](#signup-email-confirmation). |
| `wait` | Send nothing. capd answers this when an account without a stronger factor [asks for too many sign-in links or codes](./account-events.md#sign-in-codes). |

`methods` also has `email_link` next to `email_code`, because every email code comes with a link.

## Code delivery {#send-an-email-code-or-link}

The code comes in `account.stepup`, on the answer to a successful report or on the siteverify answer for a sensitive change. To make one at any other time, such as when the person asks for a new code, call `POST /<site key>/stepup` with `secret` and the `response` token. After 15 minutes the token no longer works here, so send `account` instead.

<Tabs labels="Email, SMS">
<template #email>

```json
{
  "method": "email_code",
  "channel": "email",
  "id": "8f9edb91879f5cce1f7b3ebe",
  "code": "039286",
  "link": "Vh3kQ0m2c9tP1x7yZb4sL8dA6fJ5nR0e",
  "expires": 1795817832762,
  "from": { "country": "PT", "city": "Lisbon", "browser": "Chrome", "os": "macOS" }
}
```

- Email `code` to the account's address with your own mailer. You can add a link to your own site with `link` in it, such as `https://shop.example/verify?t=<link>`.
- Use `from` to say where the request came from.
- Keep `id` in this browser's pending session, and hold the session until the code or the link comes back.

</template>
<template #sms>

Call `/stepup` with `channel: "sms"`, the `response` token and the `phone` you will text:

```js
const res = await fetch(`https://cap.example.com/${siteKey}/stepup`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ secret: process.env.CAP_SECRET, response: token, channel: "sms", phone: "+351912345678" }),
});
const { success, stepup, error } = await res.json();
```

- Text `stepup.code` with your own SMS provider, as in the [Twilio recipe](./account-recipes.md#sms-codes-with-twilio). SMS codes have no `link`.
- SMS needs `response` so capd can check the visitor's IP and network. Without it, `/stepup` refuses with `sms_needs_visitor`.

</template>
</Tabs>

## Code verification {#check-the-code-or-link}

Send what came back to `/stepup/verify`. A typed code goes with `id` and `code`, and a clicked link goes with `link` and the `id` from this browser's pending session:

```js
const res = await fetch(`https://cap.example.com/${siteKey}/stepup/verify`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    secret: process.env.CAP_SECRET,
    id: stepupId,
    account: { id: userId },
    ...(linkToken ? { link: linkToken } : { code: typed }),
  }),
});
const { success, error, attemptsLeft } = await res.json();
```

A right code or link answers `success: true` and trusts the network and the `device` that asked for the code. Otherwise `error` is one of these:

| Error | Meaning |
| --- | --- |
| `wrong_code` | The code is wrong. `attemptsLeft` says how many tries are left. |
| `too_many_attempts` | The code has no tries left. |
| `not_found` | The code is unknown, used or expired. |
| `wrong_account` | The code belongs to a different account from the `account` you sent. |
| `other_browser` | A link was opened in a browser that isn't the one waiting for it. |

A link only passes in the browser that asked for the code, which stops someone with a stolen password from getting in when the owner clicks the link. capd compares the `id` you send with the one the link belongs to, so `{ link }` alone fails with `other_browser`. The link stays usable after that error, and your page should ask the person to type the code in the original tab.

## Code limits

| Code | Digits | Tries | Expires |
| --- | --- | --- | --- |
| Normal code | 6 | 5 | 10 minutes |
| Link | | Works once | 10 minutes |
| From an unproven browser and network, after 20 wrong guesses on the account in a day | 8 | 1 | 10 minutes |

Codes asked for from a trusted browser or network stay at 6 digits and 5 tries so the owner is never locked out, but your code field should still accept 8 digits.

## Code issuance limits {#how-many-codes-capd-makes}

capd limits how much email an attacker can make you send to a victim. When it refuses a code, `/stepup` answers 429 with `too_many_codes` and `retryAfter` in seconds, and a report or siteverify answer has `stepupError` instead of `stepup`. The person can still use the last code they got.

| Limit | Value |
| --- | --- |
| Codes for one account from one network | 5 an hour and 10 a day |
| Unused codes in a row | After 2, each new code waits longer, from 1 minute doubling up to an hour |
| Codes to all untrusted networks together | 30 a day |
| Past any limit above | One code every 15 minutes for each network |
| Past 10 codes a day to untrusted networks | One code an hour to untrusted networks for the whole account |

A network the account already trusts, a trusted browser and an internet provider the account signed in from before never count as untrusted, so someone who stole the password can't keep the owner from getting a code.

## SMS limits

SMS pumping, also called toll fraud, is an attack that makes your site text numbers that earn the attacker a share of each charge. capd limits texts more tightly than email, per account, IP, phone number, network and number range, and every number is a setting under [code limits](./account-settings.md#code-limits).

A refusal answers status 429 with `too_many_codes` or `sms_toll_fraud`. Offer an email code or another factor instead of a retry.

## Second factor trust {#trust-after-your-own-second-factor}

When your site checks its own second factor, such as TOTP, a passkey or an SMS code you made yourself, tell capd once the person passes. Send the `response` token from the login and the `factor` they used, within 15 minutes of siteverify:

```js
await fetch(`https://cap.example.com/${siteKey}/trust`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ secret: process.env.CAP_SECRET, response: token, factor: "totp" }),
});
```

If your login checks the second factor before it reports, skip `/trust` and add `factor` to the successful report instead.

| Error | Meaning |
| --- | --- |
| `factor_required` | You sent neither `factor` nor `amr`. |
| `amr_not_proof` | You sent the `amr` claim from an ID token instead of `factor`, and it has no second factor. |
| `context_expired` | More than 15 minutes passed since siteverify, or siteverify had no `account`. |

## Trust

capd only trusts a network or a browser for an account after proof that the person is the account's owner:

- a correct email or SMS code, or an email link
- your own second factor, passed to `/trust`
- a report that shows a passkey, an `amr` with a second factor, or a `factor`, as described in [owner proof](./account-events.md#reports-that-prove-the-owner)
- a magic link or email code login, but only when **Trust browsers after a magic link or code** is on

| | Trusted browser | Trusted network |
| --- | --- | --- |
| What it is | A [`device` ID](./account-siteverify.md#device-ids) your server sent when the person passed the proof | An ASN, which is the number of an internet provider or hosting company, and a country |
| Skips attack checks | Yes, such as new networks, dormancy and site-wide attacks | No, since a residential proxy can match one |
| Counts toward the untrusted code budget | No | No |
| Proves a sensitive change | Yes | Only with **Let a trusted network prove a sensitive change** on |

Without `device`, passing a code only trusts the network, so the next login goes through every check again.

A client can't claim trust it doesn't have, and an ID copied into a different kind of browser isn't trusted. A trusted browser still gets `account_many_failures` after 10 failed logins from that browser, so a stolen browser ID can't guess passwords without limit.

To stop trusting them, pick **Forget trusted networks and browsers** in a user's profile or use the [account API](./account-api.md#single-accounts). Revoking trust never locks the account.

## Signup email confirmation

For signups, `verify_email` means you should confirm the address before the account can do anything that costs you, so send your normal confirmation link and hold the account until the person clicks it.
