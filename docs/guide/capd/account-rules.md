---
description: "Write rules on account fields, keep lists of accounts, domains and networks, and add connectors that check events with third-party fraud services."
---

# Rules

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

A rule blocks, allows, flags or asks for a code on account events that match conditions you set. capd's built-in checks never deny a login on their own, so anything you want refused outright needs a rule or an email check set to Block. Rules can also read [lists](#lists) and what third-party fraud services say through [connectors](#connectors).

## Account rule fields

You write account rules under **Accounts > Protection**, where the **About the account** group in the rule editor has fields for failures in the last day, whether the network is new, and these:

- the takeover and abuse scores, and the account signals
- event properties, and the [connector values](#connector-values-in-rules)
- accounts and logins per device, logins per account and travel speed
- the login method, the provider, and the number of enrolled factors and passkeys
- the link and code request counts, the SMS counts per IP and network, and the phone calling code
- whether the event is a sensitive change

Account rules run during siteverify and report, so they can block, allow, flag or ask for a code but can't make the puzzle harder, because the puzzle is already solved by then.

The rule that decided the verdict comes back in the account answer as `policy`, and `rules` lists every rule that matched. Your rules give [real verdicts in observe mode](./accounts.md#what-acts-in-observe-mode).

## Rule order {#rule-order}

capd runs a key's rules by action, whatever order you added them in. The rule on the key's own blocklist runs before everything else while its action is Block, then the other rules run in this order:

| Action | When several rules match |
| --- | --- |
| Allow | The first match decides, and capd skips the rules after it |
| Block | The first match decides, and capd skips the rules after it |
| Ask for a code | One match is enough to ask |
| Harder puzzle | The highest factor counts |
| Flag | Every flag is added |

Once an Allow rule matches, your Flag, Ask for a code and Harder puzzle rules no longer apply to that visitor. An Allow rule that needs the result of the solve, such as one on a pawprint, comes too late to stop a harder puzzle. Entries on the key's blocklist stay blocked even when an Allow rule matches them, as long as the blocklist's action is Block.

### Exceptions

An exception leaves some visitors out of a rule, for example an office network that everyone can use except headless browsers. The rule doesn't match when any of its exceptions does, and capd moves on to the next rule. Each exception has up to 12 conditions of its own, all of which have to match unless you set it to any.

In the API, exceptions are the rule's `unless` array:

```json
{
  "name": "Allow the office network",
  "action": "allow",
  "match": "all",
  "conditions": [
    { "field": "ip", "op": "in", "value": ["203.0.113.0/24"] }
  ],
  "unless": [
    {
      "match": "all",
      "conditions": [
        { "field": "browser", "op": "eq", "value": "HeadlessChrome" }
      ]
    }
  ]
}
```

Only account rules can have exceptions on account fields. An exception that needs the result of the solve, such as the interaction score, applies when the visitor redeems the solve but not when capd issues the challenge.

::: tip Upgrading
Older versions ran rules from top to bottom. If running them by action would allow or block different visitors, capd adds exceptions to those rules, so everyone it allowed or blocked before gets the same answer. It does the same for rules you send through the API.
:::

### Rules shared by a project

A rule that checks an account field belongs to the project, so every key in the project runs it, and you'll find it under **Your rules** in **Accounts > Protection**. Every other rule belongs to the key you made it on and is on that key's **Protection** page.

**History** on a key's **Protection** page lists every change to both kinds and marks the ones to account rules, and **History** in **Accounts > Protection** lists only the account ones. Restoring a change to the key's own rules leaves the account rules alone, and restoring a change to the account rules puts them back for every key in the project. You can do the same [through the API](./account-api.md#rules).

## Rule templates

Click **New rule** under **Accounts > Protection**, or on a key's **Protection** page for rules that don't check an account, and pick one under **Presets** to open it in the rule editor, where you can change its numbers, conditions or action before you add it. The account presets are:

| Rule | What it matches | Action |
| --- | --- | --- |
| Disposable email signups | Signups from a disposable email domain | Ask for a code |
| VIP accounts | Accounts on a **VIP accounts** list | Allow |
| New country after failed logins | A login from a new country after 3 failed logins in the last day | Ask for a code |
| New browser after failed logins | A login from a new browser on an account with 5 failed logins in the last hour | Ask for a code |
| One IP trying many accounts | A login from an IP that has tried 10 or more accounts in the last hour | Ask for a code |

Avoid **Block** on the rules that count failed logins, because it lets anyone who knows a username lock that person out.

## Lists

A list is a named set of entries, such as accounts, networks or countries, that belongs to one project, so only rules and custom signals in that project can use it. You find lists under **Lists** in the sidebar. A list does nothing until a rule checks it, so each list has an action you can pick when you create it or change later, and capd keeps the rule for you. The project's keys share the entries, and a list of users or email domains has one action for the whole project. For any other list, each key picks its own. The project's blocklist works the same way, so you can turn it into a list that only flags.

When you create a list you choose what goes on it, or **Anything** to mix kinds. A list holds up to 100,000 entries of these kinds:

| Kind | Matches |
| --- | --- |
| `account` | The 16-character account hash the dashboard shows for each user |
| `visitor` | A device's [pawprint](./account-signals.md#device-pawprints), which capd knows only once the widget has solved |
| `ip`, `cidr` | One IP or a range |
| `asn`, `org` | A network by number or by name |
| `country` | A two-letter country code |
| `ua` | Any user agent that contains the text |
| `email_domain` | The domain after the `@` and every subdomain under it, so `example.com` also matches `mail.example.com` |
| `origin` | The website the widget runs on and every subdomain under it, without a port |
| `lang` | The first language the browser asks for. `pt` also matches `pt-BR` |

When you paste entries as text, write an account as `account:3fa2c1d4e5f60718`, since capd reads a bare 16-character hash as a device, and write an email domain as a bare domain, `@example.com` or `domain:example.com`. Websites start with `site:` and languages with `lang:`. On a list made for one kind you don't need the prefix. If your site synced a label for an account, the list shows it next to the hash.

Each entry can carry a note saying why it's there and an expiry, and you can manage lists from a script with the [list routes](./account-api.md#lists).

### Lists from a URL

A list can download its entries from a web address, such as the IP ranges a search engine publishes for its crawlers, so you don't have to paste them again when they change. Set **Entries** to **Downloaded from a URL** when you create or edit a list, and pick how often capd downloads it, which is once a day unless you change it.

capd reads a text file with one entry per line, or the JSON format search engines use for their crawlers:

| Crawler | Address |
| --- | --- |
| Google | `https://developers.google.com/static/crawling/ipranges/common-crawlers.json` |
| Bing | `https://www.bing.com/toolbox/bingbot.json` |
| DuckDuckGo | `https://duckduckgo.com/duckduckbot.json` |

Each download replaces only the entries that came from the address, so anything you add by hand stays, and so does a downloaded entry you change through the API. If a download fails or has no usable entries, capd keeps the old ones, shows the reason on the list and tries again an hour later. It skips ranges wider than `/8` for IPv4 and `/19` for IPv6, since one bad line could otherwise match most of the internet.

The address must use HTTPS and can't be private or local, unless you turn on **Let webhooks and feeds reach private addresses** under **Instance settings > General**. When you switch a list back to **Added by hand**, its entries stay and become yours to edit.

When a project's only key moves to another project, its lists move with it. When one of several keys moves, the project keeps its lists, and the key takes a copy of each one its own rules check. Deleting a project deletes its lists.

capd 4.1.5 and earlier shared every list across the server. The first start after you update gives each list to the project that uses it, and makes a copy for each project when several do.

## Disposable email domains

capd knows about 10,000 throwaway email providers from the [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) project and downloads them again every week. You can change how often, use your own list or turn the downloads off under **Instance settings > Data**. An address from one of them counts as **Temporary** in the [email checks](./account-signals.md#email-checks) and adds the `disposable_email_domain` signal, which a rule can check. You can add your own domains under **Treat as temporary** in the same place. To update the domains right away, call `POST /server/lists/disposable`.

The downloaded domains can't keep up with temp-mail services that rotate them, so capd also counts a domain as temporary when its mail server belongs to a known temp-mail service or already handles 3 or more listed domains, though shared mail hosts such as Google, Microsoft, Cloudflare and Mailgun never count.

## Connectors

A connector sends account events to a third-party fraud service and turns its answer into signals and values your rules can use. You add connectors per project in the **Connectors** section of **Accounts > Protection**, or through the [connector routes](./account-api.md#connectors), and each one needs its own API key, which capd stores encrypted with `ADMIN_KEY` and never shows again.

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

MaxMind needs your account ID next to the license key.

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

These signals only come from connectors. They raise the scores like capd's own signals, and you can change their weights or turn them off under **Checks** in **Accounts > Protection**.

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
