---
description: "Write rules on account fields, keep shared lists of accounts, domains and networks, and add connectors that check events with third-party fraud services."
---

# Rules

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

A rule tells capd what to do with account events that match conditions you set. Apart from email checks set to Block, capd's built-in checks never deny, so rules are how you block, allow or ask for a code on your own terms. Rules can read shared lists, and connectors add what other fraud services know about an IP, an email or a device.

## Account rule fields

You write rules on a key's **Protection** page, where the **About the account** group in the rule editor has fields for failures in the last day, whether the network is new, and these:

- the takeover and abuse scores, and the account signals
- event properties, and the [connector values](#connector-values-in-rules)
- accounts and logins per device, logins per account and travel speed
- the login method, the provider, and the number of enrolled factors and passkeys
- the link and code request counts, the SMS counts per IP and network, and the phone calling code
- whether the event is a sensitive change

Account rules run during siteverify and report, so they can block, allow, flag or ask for a code but can't make the puzzle harder, because the puzzle is already solved by then.

The rule that decided the verdict comes back in the account answer as `policy`, and `rules` lists every rule that matched. Your rules give [real verdicts in observe mode](./accounts.md#what-acts-in-observe-mode).

## Rule templates

Pick **Start from a template** in a key's rules to open a ready rule in the rule editor, where you can change its numbers or conditions before you add it. The account templates are:

| Template | What it does |
| --- | --- |
| Ask for a code on throwaway signups | Asks for a code on signups from a disposable email domain |
| Always allow VIP accounts | Allows accounts on a **VIP accounts** list, before your other rules |
| Ask for a code from a new country after failures | Asks when a login comes from a new country after 3 failed logins in the last day |
| Ask for a code on a new browser after failures | Asks when a login comes from a new browser on an account with 5 failed logins in the last hour |
| Ask for a code when one IP tries many accounts | Asks when one IP has tried 10 or more accounts in the last hour |

None of the templates block, because a block on a per-account counter lets anyone who knows a username lock that person out.

## Lists

A list is a named set of accounts, devices, networks or email domains that every key on the server shares. A list does nothing until a rule checks it with the **Account, email domain or network list** field, and it can hold these kinds of entries:

| Kind | Matches |
| --- | --- |
| `account` | The 16-character account hash the dashboard shows for each user |
| `visitor` | A device's [pawprint](./account-signals.md#device-pawprints), which capd knows only once the widget has solved |
| `ip`, `cidr` | One IP or a range |
| `asn`, `org` | A network by number or by name |
| `country` | A two-letter country code |
| `ua` | Any user agent that contains the text |
| `email_domain` | The domain after the `@` and every subdomain under it, so `example.com` also matches `mail.example.com` |

When you paste entries as text, write an account as `account:3fa2c1d4e5f60718`, since capd reads a bare 16-character hash as a device, and write an email domain as a bare domain, `@example.com` or `domain:example.com`. If your site synced a label for an account, the list shows it next to the hash.

Each entry can carry a note saying why it's there and an expiry, and you can manage lists from a script with the [list routes](./account-api.md#lists).

## Disposable email domains

capd keeps about 10,000 throwaway email providers from the [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) project as the **Disposable email domains** list, and updates it every week. To update it right away, click **Refresh** next to it under **Instance settings**, in **Shared lists**, or call `POST /server/lists/disposable`.

::: warning
A refresh replaces the whole list, so any edits you made to it go away. Keep your own domains on a separate list, or under **Blocked domains** in the [email checks](./account-signals.md#email-checks).
:::

The list can't keep up with temp-mail services that rotate domains, so capd also counts a domain as temporary when its mail server belongs to a known temp-mail service or already handles 3 or more listed domains, though shared mail hosts such as Google, Microsoft, Cloudflare and Mailgun never count.

## Connectors

A connector sends account events to a third-party fraud service and turns its answer into signals and values your rules can use. You add connectors per project under **Project settings**, in **Connectors**, or through the [connector routes](./account-api.md#connectors), and each one needs its own API key, which capd stores encrypted with `ADMIN_KEY` and never shows again.

### Available connectors

<Tabs labels="Device, IP, Email, Webhook">
<template #device>

Device connectors look up the token your page passes in `device_tokens`.

| Connector | Token | Signals it can add | Values |
| --- | --- | --- | --- |
| Fingerprint Pro | `device_tokens.fingerprint` | `bot_behavior`, `browser_tampering`, `private_browsing`, `virtual_machine`, `emulated_device`, `rooted_device`, `vpn_access`, `proxy_ip`, `tor_ip`, `abuse_ip`, `fingerprint_mismatch`, `replayed_device_data` | `fingerprint.suspect_score`, `fingerprint.confidence` |
| Stytch Device Fingerprinting | `device_tokens.stytch` | `headless_browser`, `bot_behavior`, `spoofed_device`, `virtual_machine`, `datacenter_ip`, `invalid_device_data`, `replayed_device_data`, `device_flagged` | `stytch.verdict`, `stytch.reasons` |
| SEON | `device_tokens.seon` | `private_browsing`, `vpn_access`, `proxy_ip`, `bot_behavior`, `invalid_device_data`, `replayed_device_data`, `device_flagged` | `seon.fraud_score`, `seon.state` |
| Verisoul | `device_tokens.verisoul` | `bot_behavior`, `multiple_accounts_per_device`, `spoofed_device`, `proxy_ip`, `vpn_access`, `tor_ip`, `datacenter_ip`, `impossible_travel`, `invalid_device_data`, `replayed_device_data`, `device_flagged` | `verisoul.decision`, `verisoul.account_score`, `verisoul.bot`, `verisoul.multiple_accounts` |

Stytch needs your project ID next to the secret.

</template>
<template #ip>

IP connectors look up the visitor's IP.

| Connector | Signals it can add | Values |
| --- | --- | --- |
| IPQualityScore | `ip_high_fraud_score`, `proxy_ip`, `vpn_access`, `tor_ip`, `datacenter_ip`, `abuse_ip`, `bot_behavior` | `ipqs.fraud_score` |
| MaxMind GeoIP Insights | `vpn_access`, `proxy_ip`, `tor_ip`, `residential_proxy`, `datacenter_ip` | `maxmind.users`, `maxmind.static_score` |
| AbuseIPDB | `abuse_ip`, `tor_ip`, `datacenter_ip` | `abuseipdb.score`, `abuseipdb.reports` |
| Spur | `vpn_access`, `proxy_ip`, `tor_ip`, `residential_proxy`, `datacenter_ip`, `abuse_ip` |  |
| GreyNoise | `abuse_ip` |  |
| IPinfo privacy | `vpn_access`, `proxy_ip`, `tor_ip`, `datacenter_ip` |  |
| ipdata | `vpn_access`, `proxy_ip`, `tor_ip`, `datacenter_ip`, `abuse_ip` | `ipdata.trust_score`, `ipdata.threat_score` |
| proxycheck.io | `vpn_access`, `proxy_ip`, `tor_ip`, `ip_high_fraud_score` | `proxycheck.risk` |
| ipapi.is | `vpn_access`, `proxy_ip`, `tor_ip`, `datacenter_ip`, `abuse_ip` |  |
| IP2Location.io | `vpn_access`, `proxy_ip`, `tor_ip`, `residential_proxy`, `datacenter_ip`, `abuse_ip`, `ip_high_fraud_score` | `ip2location.fraud_score` |
| VPNDetection | `vpn_access`, `tor_ip` |  |

MaxMind needs your account ID next to the license key. VPNDetection's free key covers both of its signals.

</template>
<template #email>

Email connectors look up the address.

| Connector | Signals it can add | Values |
| --- | --- | --- |
| IPQualityScore email | `disposable_email_domain`, `invalid_email`, `unreachable_email`, `risky_email` | `ipqs_email.fraud_score` |
| Kickbox | `disposable_email_domain`, `invalid_email`, `unreachable_email`, `risky_email` | `kickbox.sendex` |
| ZeroBounce | `disposable_email_domain`, `invalid_email`, `unreachable_email`, `risky_email` |  |
| NeverBounce | `disposable_email_domain`, `invalid_email`, `unreachable_email` |  |
| Emailable | `disposable_email_domain`, `invalid_email`, `unreachable_email`, `risky_email` | `emailable.score` |

</template>
<template #webhook>

The webhook connector sends each event to your own service, which has to be on a public https URL, and turns its answer into signals. capd POSTs JSON with `event`, `method`, `account`, `ip`, `country`, `asn`, `fingerprint` and `properties`, plus `email` when you turn that on, and with a signing secret it adds a `cap-signature` header signed the same way as [normal webhooks](./webhooks.md#normal-webhooks).

Your service answers with JSON like this:

```json
{
  "signals": ["known_fraudster", { "id": "chargeback", "takeover": 5, "abuse": 80 }],
  "score": 77,
  "values": { "plan": "free" }
}
```

| Field | Becomes |
| --- | --- |
| `signals` | Up to 16 signals named `hook_<id>`, with IDs of up to 32 lowercase letters, digits or underscores. Each takes `takeover` and `abuse` weights from 0 to 100, 20 by default |
| `score` | `webhook.score`, from 0 to 100 |
| `values` | Up to 16 numbers, strings or booleans as `webhook.<name>` |

Any answer other than a 2xx with JSON counts as a failed lookup and adds nothing.

</template>
</Tabs>

### Connector signals

These signals only come from connectors. They raise the scores like capd's own signals, and you can change their weights or turn them off on the **Signals** page.

| Signal | When it fires | Takeover | Abuse |
| --- | --- | --- | --- |
| `ip_high_fraud_score` | An IP reputation score reached the connector's threshold | 25 | 30 |
| `abuse_ip` | A service has reports of attacks, spam or scanning from the IP | 25 | 30 |
| `residential_proxy` | The IP is a home or phone connection rented out as a proxy | 25 | 30 |
| `browser_tampering` | Fingerprint saw an anti-detect browser or a changed fingerprint | 25 | 30 |
| `private_browsing` | The browser was in incognito or private mode | 5 | 10 |
| `virtual_machine` | The browser ran inside a virtual machine | 10 | 20 |
| `rooted_device` | The phone was rooted or jailbroken | 10 | 20 |
| `fingerprint_mismatch` | The visitor ID Fingerprint saw differs from the `fingerprint` you sent, the identification is more than 10 minutes old, or Fingerprint doesn't know the `requestId` | 30 | 20 |
| `device_flagged` | The service itself recommends blocking: a Stytch `BLOCK` verdict, a SEON `DECLINE` or a SEON fraud score at the threshold, or a Verisoul `Fake` decision | 30 | 30 |
| `risky_email` | An email service rated the address risky | 5 | 40 |

The scored connectors add their signal when the score reaches a threshold you can set from 1 to 100:

| Connector | Signal | Default threshold |
| --- | --- | --- |
| IPQualityScore | `ip_high_fraud_score` | 85 |
| IP2Location.io | `ip_high_fraud_score` | 85 |
| proxycheck.io | `ip_high_fraud_score` | 67 |
| AbuseIPDB | `abuse_ip` | 50 |
| SEON | `device_flagged` | 90 |
| IPQualityScore email | `risky_email` | 85 |

`replayed_device_data` also fires when the same device token comes back within an hour.

### Connector timeouts

| | Default |
| --- | --- |
| Events | Every event for IP, device and webhook connectors, signups for email connectors. You can pick the events for each one |
| Timeout | 1 second, settable from 200 ms to 1 second. The whole account check gets 1.5 seconds |
| Cache | 6 hours for IP answers and 7 days for email answers, per project. Device lookups aren't cached |

A connector that times out, rejects the key or hits its rate limit adds nothing and never blocks anyone, and its settings show the last error.

### Data sent to each service

| Service | Receives |
| --- | --- |
| IP connectors | The IP |
| Email connectors | The address |
| Fingerprint | The `requestId` |
| Stytch | The token and the account hash |
| SEON | The token, the account hash, the IP and the event |
| Verisoul | The token, the account hash, and the email address when the identifier is one |

### Connector values in rules

Rules check connector numbers with the **Connector value** field, such as `ipqs.fraud_score` greater than 90 or `webhook.plan` equal to `free`.
