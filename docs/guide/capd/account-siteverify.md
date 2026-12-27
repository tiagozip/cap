---
description: "Every field of the account object you send to capd's siteverify, the account answer that comes back, and what happens when the check fails or times out."
---

# Siteverify fields

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

Add an `account` object to a siteverify call, and capd answers with a verdict for that account. The [login route](./accounts.md#check-the-token-with-the-account) has the full call. `/report`, `/stepup`, `/stepup/verify` and the privacy routes take the same object.

## Account fields

Send an `identifier` or an `id`. Every other field is optional and makes the checks more accurate or describes the event. capd answers `verdict: "challenge"` with an `error` when it doesn't know an `event`, `method` or factor, so a typo can't turn a password change into a login.

### Who the account is

| Field | Meaning |
| --- | --- |
| `identifier` | The email, username or phone number exactly as the person typed it. `email` works as an alias. |
| `id` | Your own user ID, when the account exists. capd counts by it instead of the identifier. |
| `lastActive` | When the user last did anything while signed in, as Unix time or an ISO date. |
| `createdAt` | When the account was created, as Unix time or an ISO date. |
| `factors` | The factors the account has enrolled, from `passkey`, `security_key`, `totp`, `push`, `sms`, `email` and `recovery_codes`. |
| `mfa` | `true` if the account has two-factor authentication. capd works it out from `factors`, so you only need it when you don't send them. |
| `phone` | The number you will text, with `+` and the country code. |
| `label` | What the dashboard shows for the account, usually the email. [User sync](./feeds-and-syncing.md#user-sync) sets it too. |

### What the person is doing

| Field | Meaning |
| --- | --- |
| `event` | `login` by default, or another [event type](./account-events.md#events). `type` works as an alias. |
| `method` | How they sign in: `password`, `passkey`, `oauth`, `sso`, `magic_link`, `email_otp` or `sms_otp`. Logins default to `password`. |
| `provider` | For `oauth` and `sso`, the provider's short name, such as `google`, `github`, `apple` or `okta`. |
| `name` | For `custom` events, a short name such as `checkout`. The event's action becomes `custom:checkout`. |
| `properties` | Up to 32 flat fields of your own, such as `{ "cart_total": 120 }`. Rules read them with the event property field. |
| `password_tag` | For password logins, a short tag for [password spray detection](#password-spray-detection). |
| `trigger_event` | For `challenge` events, the event that caused it, as `{ "type": "$login", "status": "$attempted" }`. |

### Which browser they use

| Field | Meaning |
| --- | --- |
| `device` | Your secret ID for the browser or app install. See [device IDs](#device-ids). |
| `fingerprint` | A browser fingerprint you already compute, such as a FingerprintJS `visitorId`. capd uses it instead of its own [pawprint](./account-signals.md#device-pawprints), a hash of the browser's traits. |
| `device_tokens` | Tokens from device intelligence SDKs on the same page load, keyed by [connector](./account-rules.md#connectors): `fingerprint` is the Fingerprint Pro `requestId`, `stytch` the Stytch `telemetry_id`, `seon` the session string from `seon.getSession()`, and `verisoul` the Verisoul `session_id`. A device connector only runs when its token is here. |

### Castle-compatible fields

capd also takes the fields of Castle's risk API, a commercial account fraud service, so an existing Castle integration works without a rewrite.

| Field | Meaning |
| --- | --- |
| `user` | Castle's user object: `id`, `email`, `phone`, `name`, `avatar`, `registered_at` and `traits`. `email` stands in for `identifier` and `registered_at` for `createdAt`. |
| `authentication_method` | Castle's `{ type, variant }`, mapped onto `method` and a factor as described in [authentication methods](./account-events.md#authentication-methods). |
| `params` | What the person typed, as `email`, `username` or `phone`. capd uses it as the identifier when you send no `identifier`. |

Event names, statuses and method types can carry Castle's leading `$`, so `$login`, `$registration` and `$succeeded` work. `registration` is the same as `signup`.

## Device IDs

`device` is your own ID for the browser or app install, and it is the only thing that lets capd trust a browser. It has to be a secret your server issued, such as the value of an HttpOnly "remember this device" cookie, because anyone who knows it inherits the browser's trust. Never use an ID that shows up in analytics or logs.

Two IDs don't belong in `device`, since anyone can reproduce or fake them:

- the `device.pawprint` from a siteverify answer
- a browser fingerprint such as a FingerprintJS `visitorId`, which goes in `fingerprint`

Without `device`, capd recognizes a browser by its pawprint, but never trusts it.

## Password spray detection

Password spraying is an attack that tries one common password on many accounts. To let capd detect it without seeing passwords, compute an HMAC-SHA256 of the typed password, keyed with a secret only your server knows, and send the first 4 hex characters as `password_tag` on siteverify.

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

A login route only needs `verdict`, `methods` and `stepup`. `scores`, `signals` and `policy` follow Castle's response format.

| Field | Meaning |
| --- | --- |
| `verdict` | `allow`, `challenge` or `deny`. See [verdicts](#verdicts). |
| `methods` | When the verdict is `challenge`, what the person can do to prove themselves, [strongest first](./account-stepup.md#which-methods-capd-offers). |
| `suggest` | The method to use first, such as `passkey` or `email_code`. |
| `stepup` | A code to send, when capd made one. On siteverify this only happens for [sensitive changes](./account-events.md#sensitive-changes). |
| `stepupError`, `retryAfter` | Why capd didn't make a code, such as `too_many_codes`, and when to try again, in seconds. |
| `proven` | `true` when the browser your site identified with `device` passed a proof for the account before. |
| `reasons` | The built-in checks that fired, each with an `id` and a `description`. See [reasons](./account-signals.md#reasons). |
| `scores` | `account_takeover`, `account_abuse` and `bot`, each from 0 to 1. |
| `signals` | The [signals](./account-signals.md#signals) that fired, keyed by name. |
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

| Verdict | What to do after the password check |
| --- | --- |
| `allow` | Let the person in if the password was right. |
| `challenge` | Ask for more proof with one of the `methods` before you let the person in. |
| `deny` | Refuse, with the same error as a wrong password. |

Only your own rules and an [email check](./account-signals.md#email-checks) set to Block return `deny`.

### Observe mode

In observe mode, the built-in checks answer `allow`. When they would have answered something else, `account` adds `mode: "observe"`, with that answer in `wouldBe` and `wouldSuggest`. [Your own rules and sensitive changes](./accounts.md#what-acts-in-observe-mode) still give real verdicts.

## Errors and troubleshooting

When the token is valid, siteverify answers `success: true` even if the account check can't run, and `account` says what happened:

| Situation | Answer |
| --- | --- |
| Account checks are off for the key | `{ "verdict": "allow", "disabled": true }` |
| The server has no Valkey or Redis, such as the Workers build | `{ "verdict": "allow", "available": false }` |
| A bad `account` field from your side | `challenge`, with an `error` that says what's wrong |
| The check takes over 1.5 seconds | `allow` with `error: "assessment_timeout"`, or `challenge` for a sensitive change |
| The check fails inside capd | `allow` with `error: "assessment_failed"`, or `challenge` for a sensitive change |

To answer `challenge` for every event when the check times out or fails, turn on [**Ask every login for a code when Valkey is slow**](./account-settings.md#when-account-checks-are-slow).
