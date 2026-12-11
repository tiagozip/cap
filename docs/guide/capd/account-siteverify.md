---
description: "Every field of the account object you send to capd's siteverify, the account answer that comes back, and what happens when the check fails or times out."
---

# Siteverify fields

::: warning Experimental beta
Account protection is an experimental beta and is off for each project until you turn on **Account protection** in its settings.
:::

Add an `account` object to a siteverify call, and capd answers with a verdict for that account. For the call itself, see [check the token with the account](./accounts.md#check-the-token-with-the-account). The same `account` object works on `/report`, `/stepup` and the privacy routes.

## Account fields

Only `identifier` is needed. The other fields make the checks more accurate or describe the event.

| Field | Meaning |
| --- | --- |
| `identifier` | The email, username or phone number the person typed. `email` works as an alias. |
| `id` | Your own user ID, if you have one. capd uses it instead of the identifier for per-account counts. |
| `event` | What the person is doing, `login` by default. See [events](./account-events.md#events). `type` works as an alias. |
| `method` | How they sign in: `password`, `passkey`, `oauth`, `sso`, `magic_link`, `email_otp` or `sms_otp`. Logins default to `password`. |
| `provider` | For `oauth` and `sso`, the provider's short name, such as `google`, `github`, `apple` or `okta`. |
| `device` | Your secret ID for the browser or app install. See [device IDs](#device-ids). |
| `fingerprint` | A browser fingerprint you already compute, such as a FingerprintJS `visitorId`. capd uses it instead of its own pawprint. |
| `device_tokens` | Tokens from device intelligence SDKs on the same page load, keyed by [connector](./account-rules.md#connectors): `fingerprint` is the Fingerprint Pro `requestId`, `stytch` the Stytch `telemetry_id`, `seon` the session string from `seon.getSession()`, and `verisoul` the Verisoul `session_id`. A device connector only runs when its token is here. |
| `password_tag` | For password logins, the first 4 hex characters of an HMAC-SHA256 of the typed password. See [password spray detection](#password-spray-detection). |
| `label` | What the dashboard shows for the account, usually the email. See [sync your users](./accounts.md#sync-your-users). |
| `phone` | The number you will text, with `+` and the country code. |
| `lastActive` | When the user last did anything while signed in, as Unix time or an ISO date. |
| `createdAt` | When the account was created. |
| `factors` | The factors the account has enrolled, from `passkey`, `security_key`, `totp`, `push`, `sms`, `email` and `recovery_codes`. |
| `mfa` | `true` if the account has two-factor authentication. capd works this out from `factors`, so you only need it when you don't send them. |
| `name` | For `custom` events, a short name such as `checkout`. The event's action becomes `custom:checkout`. |
| `properties` | Up to 32 flat fields of your own, such as `{ "cart_total": 120 }`. Rules read them with the event property field. |
| `trigger_event` | For `challenge` events, the event that caused it, as `{ "type": "$login", "status": "$attempted" }`. |

Fill `id`, `lastActive`, `createdAt` and `factors` only when the account exists, as in [check the token with the account](./accounts.md#check-the-token-with-the-account).

capd answers `verdict: "challenge"` with an `error` when it doesn't know an `event`, `method` or factor, so a typo can't turn a password change into a login.

### Castle-compatible fields

capd also takes the fields of Castle's risk API, so an existing Castle integration works without a rewrite.

| Field | Meaning |
| --- | --- |
| `user` | Castle's user object: `id`, `email`, `phone`, `name`, `avatar`, `registered_at` and `traits`. `email` stands in for `identifier` and `registered_at` for `createdAt`. |
| `authentication_method` | Castle's `{ type, variant }`, mapped onto `method` and a factor as described in [authentication methods](./account-events.md#authentication-methods). |
| `params` | What the person typed, as `email`, `username` or `phone`. capd uses it as the identifier when you send no `identifier`. |

Event names, statuses and method types can carry Castle's leading `$`, so `$login`, `$registration` and `$succeeded` work. `registration` is the same as `signup`.

## Device IDs

`device` is your own ID for the browser or app install, and it is the only thing that lets capd trust a browser. It has to be a secret your server issued, such as the value of an HttpOnly "remember this device" cookie, because anyone who knows it inherits the browser's trust. Never use an ID that shows up in analytics or logs.

Don't send these as `device`, since anyone can reproduce or fake them:

- the `device.pawprint` from a siteverify answer
- a browser fingerprint such as a FingerprintJS `visitorId`, which belongs in `fingerprint`

Without `device`, capd falls back to its own [pawprint](./account-signals.md#device-pawprints).

## Password spray detection

A password spray tries one common password on many accounts. To let capd spot it without seeing the password, compute an HMAC-SHA256 of the typed password, keyed with a secret only your server knows, and send the first 4 hex characters as `password_tag`.

Send the tag on siteverify. A report without the `response` token needs the tag in `account` again. 4 hex characters match thousands of passwords, so the tag doesn't reveal the password.

## Account response

siteverify adds an `account` object to its answer:

```json
{
  "success": true,
  "account": {
    "verdict": "challenge",
    "suggest": "email_code",
    "methods": ["email_link", "email_code"],
    "reasons": [
      { "id": "account_many_failures", "description": "Many failed logins on this account in the last day" }
    ],
    "policy": { "id": "risky-logins", "name": "Risky logins", "action": "challenge" },
    "rules": ["risky-logins"],
    "scores": { "account_takeover": 0.72, "account_abuse": 0.1, "bot": 0.08 },
    "signals": { "new_device": {}, "high_activity_account": {} },
    "device": { "pawprint": "9c1f0e4b7a2d3e58" },
    "metrics": { "account_failures_24h": 12, "account_known_network": true }
  }
}
```

`scores`, `signals` and `policy` follow Castle's response format:

| Field | Meaning |
| --- | --- |
| `verdict` | `allow`, `challenge` or `deny`. See [verdicts](#verdicts). |
| `suggest` | When the verdict is `challenge`, the first entry of `methods`. |
| `methods` | What the person can do to prove themselves, strongest first. See [which methods capd offers](./account-stepup.md#which-methods-capd-offers). |
| `stepup` | A code to send, when capd made one. On siteverify this only happens for sensitive changes. |
| `stepupError`, `retryAfter` | Why capd didn't make a code, such as `too_many_codes`, and when to try again, in seconds. |
| `proven` | `true` when the browser your site identified with `device` passed a proof for the account before. |
| `reasons` | The built-in checks that fired, each with an `id` and a `description`. See [reasons](./account-signals.md#reasons). |
| `scores` | `account_takeover`, `account_abuse` and `bot`, each from 0 to 1. |
| `signals` | The signals that fired, keyed by name. |
| `policy` | The rule that decided the verdict, with its `id`, `name` and `action`. Only there when one of your rules matched. |
| `rules` | The IDs of every rule that matched. |
| `flags` | What flag rules and metrics added. |
| `metrics` | The raw counts behind the checks, which rules can also use. |
| `connectors` | When a [connector](./account-rules.md#connectors) answered, which ones ran under `ran` and the numbers they returned under `values`, such as `"ipqs.fraud_score": 91`. |
| `device` | `pawprint` is capd's own device hash. Don't send it back as `device`. |
| `mode`, `wouldBe`, `wouldSuggest` | In observe mode, what capd would have answered. See [observe mode](#observe-mode). |
| `disabled` | `true` when account checks are off for the key. |
| `error` | Why the check couldn't run normally. See [errors and troubleshooting](#errors-and-troubleshooting). |

### Verdicts

`allow` means let the login through, as long as the password was right.

`challenge` means ask for more proof before you let the person in. `methods` lists what they can do, and `suggest` is the first of them.

`deny` means refuse. Only your own rules and an [email check](./account-signals.md#email-checks) set to Block return `deny`. By default, capd's other built-in checks don't deny, so an attacker can't lock a targeted user out of their own account.

Act on the verdict only [after the password check](./accounts.md#check-the-token-with-the-account), with the same error for a wrong password whatever the verdict says.

### Observe mode

In observe mode, the built-in checks answer `allow`. When they would have answered something else, `account` adds `mode: "observe"`, with `wouldBe` and `wouldSuggest` saying what capd would have answered. [Your own rules and sensitive changes](./accounts.md#what-acts-in-observe-mode) still give real verdicts.

## Errors and troubleshooting

capd answers every siteverify, even when the account check can't run:

| Situation | Answer |
| --- | --- |
| Account checks are off for the key | `{ "verdict": "allow", "disabled": true }` |
| The server has no Valkey or Redis, such as the Workers build | `available: false`, and no checks run |
| A bad `account` field from your side | `challenge`, with an `error` that says what's wrong |
| The check takes over 1.5 seconds | `allow` with `error: "assessment_timeout"`, or `challenge` for a sensitive change |
| The check fails inside capd | `allow` with an `error`, or `challenge` for a sensitive change |

An outage on capd's side never blocks your logins. To answer `challenge` for every event when the check times out, turn on [**Ask for a code when account checks time out**](./account-settings.md#when-account-checks-are-slow).
