---
description: "How capd step-up works: which methods it offers, sending and checking email and SMS codes, the limits on codes, and how browsers and networks become trusted."
---

# Step-up

::: warning Experimental beta
Account protection is an experimental beta and is off for each project until you turn on **Account protection** in its settings.
:::

When capd answers `challenge`, your site asks the person for more proof before it lets them in. capd can make the email or SMS code for you, and once the person passes, it trusts their browser and network so they aren't asked again.

## Step-up methods {#which-methods-capd-offers}

`methods` in the account answer comes from the account's `factors`, strongest first:

1. `passkey`, `security_key`, `totp` and `push`
2. `email_link` and `email_code`
3. `sms_code`

SMS goes last because an attacker can take over a phone number with a SIM swap. The email methods appear when the account lists `email`, or when you never sent `factors`. If you only sent `mfa: true`, the list starts with `mfa`. Signups always get `verify_email`.

`suggest` is the first entry. When it is `email_code` or `sms_code`, the report includes a code for you to send. For any other suggestion, run your own two-factor step and then [call `/trust`](#trust-after-your-own-second-factor). If the account has a factor stronger than email, capd doesn't make a code.

## Code delivery {#send-an-email-code-or-link}

A report or a sensitive change's siteverify answer carries `account.stepup` when capd wants a code sent. To make a code at any other time, such as to confirm a password reset, call `POST /<site key>/stepup` with `secret` and `response` or `account`. The answer has the same `stepup` object.

<Tabs labels="Email, SMS">
<template #email>

Email the account's address with your own mailer. The `stepup` object looks like this:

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

- Put `code` in the message, and a link to your own site with `link` in it, such as `https://shop.example/verify?t=<link>`.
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

- Send `stepup.code` with your own SMS provider. SMS codes have no link.
- SMS needs `response`, so capd can check the visitor's IP and network. Without it, `/stepup` refuses with `sms_needs_visitor`.
- There's a full example for [SMS codes with Twilio](./account-recipes.md#sms-codes-with-twilio).

</template>
</Tabs>

## Code verification {#check-the-code-or-link}

Send what came back to `/stepup/verify`. A typed code goes with `id` and `code`, and a clicked link goes with `link` and the `id` from this browser's pending session:

```js
const res = await fetch(`https://cap.example.com/${siteKey}/stepup/verify`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(
    linkToken
      ? { secret: process.env.CAP_SECRET, link: linkToken, id: stepupId, account: { id: userId } }
      : { secret: process.env.CAP_SECRET, id: stepupId, code: typed, account: { id: userId } },
  ),
});
const { success, error, attemptsLeft } = await res.json();
```

A right code or link answers `success: true` and trusts the browser and network that asked for the code. Otherwise `error` is one of these:

| Error | Meaning |
| --- | --- |
| `wrong_code` | The code is wrong. `attemptsLeft` says how many tries are left. |
| `too_many_attempts` | The code has no tries left. |
| `not_found` | The code is unknown or expired. |
| `wrong_account` | The code belongs to a different account from the `account` you sent. |
| `other_browser` | A link was opened in a browser that isn't the one waiting for it. |

A link only passes in the browser that asked for the code, so someone with a stolen password can't get in when the owner clicks the link. capd compares the step-up `id` you send with the one the link belongs to, so `{ link }` alone fails with `other_browser`. Opened anywhere else, the link stays usable and your page should ask the person to type the code in the original tab.

## Code limits

| Code | Digits | Tries | Expires |
| --- | --- | --- | --- |
| Normal code | 6 | 5 | 10 minutes |
| Link | | Works once | 10 minutes |
| From an unproven browser and network, after 20 wrong guesses on the account in a day | 8 | 1 | 10 minutes |

Codes asked for from a trusted browser or network stay at 6 digits and 5 tries, so the owner is never locked out. Let your code field take 8 digits.

## Code issuance limits {#how-many-codes-capd-makes}

capd limits how much email an attacker can make you send to a victim:

| Limit | Default |
| --- | --- |
| Codes per account | 5 an hour and 10 a day |
| Unused codes in a row | After 2, each new code waits longer, from 1 minute doubling up to an hour |
| Codes to all untrusted networks together | 30 a day, each network with its own budget |
| Past any limit | One code every 15 minutes for each network |
| Past 200 codes a day to untrusted networks | One code every 15 minutes for the whole account, though a network's first code of the day still goes out |

Someone who stole the password can't keep the owner from getting a code. A network the account already trusts never counts toward the untrusted budget. When capd refuses, the answer is `too_many_codes` with `retryAfter` in seconds, or `stepupError` in a report.

## SMS limits

SMS costs you money, and SMS pumping fraud sends codes to premium numbers an attacker profits from. capd limits SMS codes more than email:

| Limit | Default |
| --- | --- |
| Texts per account | 5 an hour, on top of the email limits |
| Texts per IP | 30 an hour |
| Texts per phone number | 5 an hour |
| An IP that asks for texts to many accounts | Refused at 10 accounts, or 3 unusual country calling codes, in an hour |
| A network that asks for texts to many accounts | Refused at 50 accounts with unusual country codes, or 10 unusual country codes, in an hour |
| Texts to one number range | Refused after 10 numbers in it in an hour. The range is every digit but the last 4 |

A refusal answers `too_many_codes` or `sms_toll_fraud` with status 429. Offer an email code or another factor instead, never a retry. Each limit is a setting, including which [country codes count as unusual](./account-settings.md#unusual-country-codes).

## Second factor trust {#trust-after-your-own-second-factor}

When your site checks its own second factor, such as TOTP, a passkey or an SMS code you made yourself, tell capd once the person passes. Call `POST /<site key>/trust` with `secret`, the same `response` token from the login and `factor`, the one they used:

```js
await fetch(`https://cap.example.com/${siteKey}/trust`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ secret: process.env.CAP_SECRET, response: token, factor: "totp" }),
});
```

- `/trust` only works within 15 minutes of siteverify.
- It also takes `amr` instead of `factor`, and refuses with `amr_not_proof` when the `amr` has no second factor.
- If your login checks the second factor before it reports, skip `/trust` and add `factor` to the successful report instead.

## Trust

capd only trusts a network or a browser for an account after proof that the person is the account's owner:

- a correct email code or link
- your own second factor, passed to `/trust`
- a report that shows a passkey, an `amr` with a second factor, or a `factor`, as described in [owner proof](./account-events.md#reports-that-prove-the-owner)
- a magic link or email code login, but only when **Trust browsers after a magic link or code** is on

| | Trusted browser | Trusted network |
| --- | --- | --- |
| What it is | A `device` ID your server sent when the person passed the proof | An ASN and a country |
| Skips attack checks | Yes, such as new networks, dormancy and site-wide attacks | No, since a residential proxy can match one |
| Counts toward the untrusted code budget | No | No |
| Proves a sensitive change | Yes | Only with **Let a trusted network prove a sensitive change** on |

A client can't claim trust it doesn't have, and an ID copied into a different browser isn't trusted. A trusted browser still gets `account_many_failures` after 10 failed logins from that browser, so a stolen browser ID can't guess passwords without limit.

To stop trusting them, pick **Forget trusted networks and browsers** in a user's profile, or use the [account API](./account-api.md#single-accounts). Revoking trust never locks the account.

## Signup email confirmation

For signups, `verify_email` means the address should be confirmed before the account can do anything that costs you. Send your normal confirmation link and hold the account until it's clicked.
