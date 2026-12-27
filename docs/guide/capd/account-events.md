---
description: "The account events capd understands, what to send to /report after each login, and how sign-in links, codes and sensitive changes are checked."
---

# Reports

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

Every siteverify call with an `account` describes one event, such as a login or a password change, and capd treats each kind differently. Once your server knows how the event ended, it tells capd with `/report`.

## Event types {#events}

Send the event as `event` in the `account` object, or leave it out for `login`.

| Event | When to send it |
| --- | --- |
| `login` | Someone signs in, by any method |
| `signup` | Someone creates an account |
| `password_reset` | Someone submits the forgotten password form. It gets the login checks |
| `password_reset_request` | The same form, before you email a reset link, when you want the [send limits](#sign-in-codes) instead of the login checks. Any `method` works |
| `magic_link_request` | Before you email a sign-in link. `method` is `magic_link`, the default |
| `otp_request` | Before you send a sign-in code. `method` is `email_otp`, the default, or `sms_otp` |
| `password_change`, `email_change`, `phone_change`, `mfa_change` | A signed-in user changes their password, email, phone or two-factor settings |
| `recovery` | Someone recovers an account they lost access to |
| `oauth_link` | A signed-in user links a Google, GitHub or other sign-in |
| `transaction` | A signed-in user pays, withdraws or moves something of value |
| `logout` | A user signs out |
| `challenge` | Your own second factor prompt, reported as in [challenge events](#challenge-events) |
| `custom` | Anything else, with a `name` |

`transaction`, `logout`, `challenge` and `custom` don't count toward the login and failure counts, so a busy checkout page can't look like credential stuffing.

## Reports

After you check the password, call `POST /<site key>/report` with the same token:

```js
await fetch(`https://cap.example.com/${siteKey}/report`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    secret: process.env.CAP_SECRET,
    response: token,
    status: "failed",
    reason: "bad_password",
  }),
});
```

| Field | Meaning |
| --- | --- |
| `response` | The widget token from siteverify. Report within 15 minutes of siteverify, with one login result for each token. A second factor checked after the login is reported with the same token. |
| `status` | `succeeded` or `failed`, or `requested` for a [challenge](#challenge-events). |
| `reason` | For a failure, one of `bad_password`, `unknown_account`, `locked`, `mfa_failed` or `other`. Send `unknown_account` only when the account doesn't exist, since the [attack checks](./account-signals.md#attack-reasons) count those. |
| `leaked` | If you check passwords against a breach list, `pair`, `username` or `password` for what matched. |
| `factor` | The second factor your own code checked, from `passkey`, `security_key`, `totp`, `push` or `sms`. |
| `amr` | The `amr` claim from your identity provider's ID token. |
| `account` | The same object as on siteverify. Only needed without `response`, or to add fields you didn't know at siteverify. |

### Report response

A failed or requested report answers `{ "success": true }` and nothing else, so use siteverify's verdict there.

A successful report answers with the same [`account` object](./account-siteverify.md#account-response) as siteverify, recalculated with the result. When the verdict is `challenge` and `suggest` is `email_code` or `sms_code`, it also carries `stepup` with a code to [send](./account-stepup.md#send-an-email-code-or-link), or `stepupError` and `retryAfter` when capd can't make one.

### Owner proof {#reports-that-prove-the-owner}

A correct password never makes capd trust anything, because a credential stuffing hit has the correct password too. A successful report proves the owner when it has one of these:

- a login siteverify saw with `method: "passkey"`
- an `amr` that has `mfa`, `hwk`, `swk`, `otp`, `sms`, `fpt` or `face`
- a `factor` from your own `passkey`, `security_key`, `totp`, `push` or `sms` check

capd then answers `allow`, unless one of your rules or an email check set to Block says otherwise, and trusts the browser and network the same way [`/trust`](./account-stepup.md#trust-after-your-own-second-factor) does. The answer has `trusted: true`, or `trusted: false` when the report came without the token or more than 15 minutes after siteverify, because capd then has no browser or network to trust.

An OAuth or SSO login whose `amr` only has `pwd` proves nothing, because the provider only checked a password.

### Reports without a token

You can send a report without `response` by passing `account` the same way as for siteverify. capd still counts the failure, but not against the visitor's network. The same happens when you report more than 15 minutes after siteverify.

## Sign-in codes

An attacker who knows someone's email can make your site send them hundreds of sign-in links, and with SMS codes you pay for every message. To stop this, call siteverify with `magic_link_request` or `otp_request` before you send anything. capd answers `challenge` when one account, IP or phone number asks too often. The defaults, such as 5 requests an hour for one account from one network, are [code limits](./account-settings.md#code-limits) you can change.

On `challenge`, don't send another message. Tell the person to use the link or code they already have, with the same wording whether the account exists or not. `methods` lists any passkey, security key, authenticator app or push approval the account has. `suggest` is the first of them, or `wait` when the account has none.

## Sensitive changes

Sensitive changes are the six events that change how someone gets into an account: `password_change`, `email_change`, `phone_change`, `mfa_change`, `recovery` and `oauth_link`. For these, capd's built-in checks only look at whether the browser has proven itself for the account before, with a code or your own second factor:

| Browser | Answer |
| --- | --- |
| Proven | `allow`, with `proven: true` |
| Not proven | `challenge`, with the `sensitive_unproven` reason. When `suggest` is `email_code` or `sms_code`, siteverify's answer already has a code in `stepup` |

Send [`device`](./account-siteverify.md#device-ids) on these forms, since only a browser your site identifies with it can be proven.

Skip your own code check only when `proven` is `true`. `allow` alone isn't proof, because capd also answers it in these cases:

- account checks are off
- the event isn't ticked in **Ask for proof on these changes**
- **Let a trusted network prove a sensitive change** is on and the request comes from a trusted network

Sensitive changes give [real verdicts in observe mode](./accounts.md#what-acts-in-observe-mode). There's a [recipe](./account-recipes.md#sensitive-changes) with the code.

## Challenge events

When your site asks for its own second factor, you can report the prompt and its result as `challenge` events with the token from the login's siteverify. This report says the prompt was shown:

```js
await fetch(`https://cap.example.com/${siteKey}/report`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    secret: process.env.CAP_SECRET,
    response: token,
    status: "$requested",
    account: {
      event: "$challenge",
      trigger_event: { type: "$login", status: "$attempted" },
      authentication_method: { type: "$authenticator" },
    },
  }),
});
```

Once the person answers, send `$succeeded` or `$failed` the same way. A succeeded challenge with a second factor such as `$authenticator`, `$push`, `$security_key`, `$passkey` or `$phone` proves the owner. capd only accepts the `requested` status for `challenge` events.

## Authentication methods

`authentication_method` is Castle's way to describe how someone signed in. capd maps its `type` onto `method` and a factor:

| `type` | `method` | Factor |
| --- | --- | --- |
| `$password` | `password` | none |
| `$passkey` | `passkey` | `passkey` |
| `$social` | `oauth`, with `variant` as the provider | none |
| `$sso` | `sso`, with `variant` as the provider | none |
| `$email` | `email_otp`, or `magic_link` when `variant` mentions a link | `email` |
| `$phone` | `sms_otp` | `sms` |
| `$authenticator` | none | `totp` |
| `$push` | none | `push` |
| `$security_key` | none | `security_key` |
| `$recovery_code` | none | `recovery_codes` |
| `$biometrics`, `$kba` | none | none |

A `method` you send yourself wins over the one from `authentication_method`.
