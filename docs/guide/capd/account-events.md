---
description: "The account events capd understands, how sign-in links, codes and sensitive changes are checked, and what to send to /report after each login."
---

# Reports

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

Every siteverify call with an `account` describes one event, such as a login or a password change, and capd treats each kind differently. After your server checks the password, it calls `/report` with the result.

## Event types {#events}

Send the event as `event` in the `account` object, or leave it out for `login`.

| Event | When to send it |
| --- | --- |
| `login` | Someone signs in, by any method |
| `signup` | Someone creates an account |
| `password_reset` | Someone submits the forgotten password form. It gets every login check |
| `magic_link_request` | Before you email a sign-in link. `method` must be `magic_link` |
| `otp_request` | Before you send a sign-in code. `method` is `email_otp` or `sms_otp` |
| `password_reset_request` | Before you email a password reset link, when you want the send limits of `magic_link_request` instead of the login checks. Any `method` works |
| `password_change`, `email_change`, `phone_change`, `mfa_change` | A signed-in user changes their password, email, phone or two-factor settings |
| `recovery` | Someone recovers an account they lost access to |
| `oauth_link` | A signed-in user links a Google, GitHub or other sign-in |
| `transaction` | A signed-in user pays, withdraws or moves something of value |
| `logout` | A user signs out |
| `challenge` | Your own second factor prompt, with the status `requested`, `succeeded` or `failed` |
| `custom` | Anything else, with a `name` |

`transaction`, `logout`, `challenge` and `custom` don't count toward the login and failure counts, so a busy checkout page can't look like credential stuffing.

## Sign-in codes

An attacker who knows someone's email can make your site send them hundreds of sign-in links, and with SMS codes you pay for every message. To stop this, call siteverify with `magic_link_request` or `otp_request` before you send anything, and capd answers `challenge` when the request goes past one of these defaults, each a setting under [code limits](./account-settings.md#code-limits):

| Limit | Default |
| --- | --- |
| Requests for one account from one network, unless the browser is trusted | 5 an hour or 10 a day |
| Requests from one IP | 100 an hour |
| Accounts one IP asks for | 25 an hour |
| Texts to one phone number | 5 an hour |
| SMS toll fraud from an IP or network | See [SMS limits](./account-stepup.md#sms-limits) |

The account limit counts each network on its own, so an attacker can't use up the owner's quota. A request from a network the account hasn't used also counts against the account as a whole, but only when the last request was less than 15 minutes ago and the account has had 4 times the hourly limit or 5 times the daily limit from all networks.

When the answer is `challenge`, don't send another message, and tell the person to use the link or code they already have, with the same wording whether the account exists or not. `methods` lists any passkey, security key, authenticator app or push approval the account has, and `suggest` is the first of them, such as `passkey`, or `wait` when the account has none.

## Sensitive changes

Sensitive changes are the six events that change how someone gets into an account: `password_change`, `email_change`, `phone_change`, `mfa_change`, `recovery` and `oauth_link`. For these, capd's built-in checks only look at proof and leaked credentials:

- If the browser has passed an email code, an SMS code or your own second factor for the account before, the verdict is `allow` and `proven` is `true`.
- If not, the verdict is `challenge` with the `sensitive_unproven` reason.

Only a browser your site identifies with `device` can be proven, so send `device` on these forms too.

When capd suggests `email_code` or `sms_code`, the siteverify answer already has a `stepup` code for you to send, and for `email_change` it goes to the old address.

Sensitive changes give [real verdicts in observe mode](./accounts.md#what-acts-in-observe-mode). You can pick which of the six get the check under [account settings](./account-settings.md#sensitive-changes).

## Reports

After you check the password, call `/report` with the same token:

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

The report takes these fields:

| Field | Meaning |
| --- | --- |
| `response` | The widget token from siteverify. Report within 15 minutes of siteverify. |
| `status` | `succeeded` or `failed`, or `requested` for a [challenge](#challenge-events). |
| `reason` | For a failure, one of `bad_password`, `unknown_account`, `locked`, `mfa_failed` or `other`. Send `unknown_account` only when the account doesn't exist, since the [attack checks](./account-signals.md#attack-reasons) count those. |
| `leaked` | If you check passwords against a breach list, `pair`, `username` or `password` for what matched. |
| `amr` | The `amr` claim from your identity provider's ID token. |
| `factor` | The second factor your own code checked, from `passkey`, `security_key`, `totp`, `push` or `sms`. |
| `account` | The same object as on siteverify. Only needed without `response`. |

### Report response

A failed or requested report answers `{ "success": true }` and nothing else.

A successful report answers with the same `account` object as siteverify, recalculated with the result. A correct password never makes capd trust anything, because a credential stuffing hit has the correct password too. When the verdict is `challenge` and `suggest` is `email_code` or `sms_code`, the answer also carries `stepup` with a code to [send](./account-stepup.md#send-an-email-code-or-link). When capd can't make the code, the answer has `stepupError`, such as `too_many_codes`, and `retryAfter` in seconds.

### Owner proof {#reports-that-prove-the-owner}

Some logins prove that the person is the account's owner, and a successful report for one of them trusts the browser and network the same way [`/trust`](./account-stepup.md#trust-after-your-own-second-factor) does. A report proves the owner when it has one of these:

- `succeeded` for a login siteverify saw with `method: "passkey"`
- an `amr` that has `mfa`, `hwk`, `swk`, `otp`, `sms`, `fpt` or `face`
- a `factor` from your own `passkey`, `security_key`, `totp`, `push` or `sms` check

capd then answers `allow` and adds `trusted`, which is `true` only when the report came with the token within 15 minutes of siteverify. Otherwise it's `false`, because capd has no browser or network to trust. An OAuth or SSO login whose `amr` only has `pwd` proves nothing, because the provider only checked a password.

### Reports without a token

You can send a report without `response` by passing `account` the same way as for siteverify. A report without the token, or one sent more than 15 minutes after siteverify, still counts the failure, but not against the visitor's network. Report each token's outcome only once.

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

Once the person answers, send `$succeeded` or `$failed` the same way. A succeeded challenge with a second factor such as `$authenticator`, `$push`, `$security_key`, `$passkey` or `$phone` proves the owner the same way `/trust` does. The `requested` status is only accepted for `challenge` events.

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
