---
description: "Every account check setting in capd with its default, range and API field, how long capd keeps account data, and how to export or erase an account."
---

# Account protection settings

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

You turn on **Account protection** for a project in **Project settings**. After that, every setting here is under **Accounts > Protection** in the sidebar, or in the `account` object of [the settings API](#settings-api) under the name in the **API field** column. The settings apply to every key in the project, whichever key you open them from.

## Account settings

| Setting | API field | Default | What it does |
| --- | --- | --- | --- |
| **Protection mode** | `enabled`, and `mode` as `observe` or `enforce` | Off, then Only record once you turn it on | **Only record** is observe mode, where capd answers `allow` for logins and signups unless one of your own rules decides otherwise. **Act** answers with real verdicts and makes puzzles harder. |
| **Sensitivity to attacks** | None, it sets the threshold fields | Medium | Sets every [check threshold](#check-thresholds) at once. **Low** doubles the counts, adds 10 to the score thresholds and halves the bot points. **High** halves the counts, takes 10 off the score thresholds and raises the bot points by half. |
| **Longest puzzle** | `maxFactor` | 4x | Caps how much harder the puzzle gets for a visitor from an attacking network, from 1x to 10x. |
| **Slow down attacks on the whole site** | `sitePressure` | On | Makes every puzzle harder during a [site-wide attack](./account-signals.md#site-wide-attacks). |
| **Ask for proof on these changes** | `sensitiveEvents`, a list of events | All six | Which [sensitive changes](#sensitive-changes) need a proven browser. |
| **Let a trusted network prove a sensitive change** | `networkProof` | Off | Lets a trusted network stand in for a trusted browser. |
| **Trust browsers after a magic link or code** | `mailProof` | Off | Lets a magic link or email code login prove the owner. |
| **Ask every login for a code when Valkey is slow** | `challengeWhenSlow` | Off | Answers `challenge` instead of `allow` when the checks are slow. |

### Sensitive changes

For a [sensitive change](./account-events.md#sensitive-changes) you untick, capd answers `allow` for an unproven browser, and your own rules still see it.

By default, only a trusted browser proves a change. A trusted network is weaker proof, because a residential proxy on the same ISP and country can match it.

### Email proof

With **Trust browsers after a magic link or code** on, a `succeeded` report for a `magic_link` or `email_otp` login proves the owner the same way a passkey does. Anyone who gets into a user's mailbox can then prove the account.

### Slow checks {#when-account-checks-are-slow}

When the account checks take longer than 1.5 seconds or fail, siteverify answers `allow`, or `challenge` for a sensitive change, so slow checks can't hold up your logins. An attacker who slows the checks down could use that. With **Ask every login for a code when Valkey is slow** on, capd answers `challenge` for every event instead, which asks every login for a code while the checks are slow.

## Code limits

These limit sign-in links, texts and toll fraud, an attack that makes your site text numbers that earn the attacker a share of each charge. They're under **Code limits** in **Accounts > Protection**. Open **Sending limits** to change the numbers.

| Setting | API field | Default | Range |
| --- | --- | --- | --- |
| **Hold sign-in links and codes for one account** | `sendsPerHour`<br>`sendsPerDay` | 5 an hour or<br>10 a day from one network | 2 to 100<br>3 to 1,000 |
| **Hold sign-in links and codes from one IP** | `ipSendsPerHour`<br>`ipSendAccounts` | 100 an hour, or<br>for 25 accounts an hour | 2 to 10,000<br>2 to 1,000 |
| **Most SMS codes an hour** | `smsPerHour`<br>`smsPerIpHour` | 5 per account<br>30 per IP | 1 to 5<br>1 to 1,000 |
| **Hold texts to one phone number after** | `smsPerPhoneHour` | 5 codes an hour | 1 to 100 |
| **Refuse texts from an IP that reaches** | `tollIpAccounts`<br>`tollIpCountries` | 10 accounts or<br>3 unusual country codes an hour | 2 to 100<br>2 to 20 |
| **Refuse texts from a network that reaches** | `tollAsnAccounts`<br>`tollAsnCountries` | 50 accounts or<br>10 unusual country codes an hour | 5 to 5,000<br>2 to 50 |
| **Refuse texts to a number range after** | `phoneBlockNumbers` | 10 numbers in it an hour. A range is every digit but the last 4 | 2 to 1,000 |
| **Refuse texts to premium-rate numbers** | `refusePaidNumbers` | Off | |

These limits never stop the owner from getting in:

- A trusted browser still gets its sign-in link when the account limit is reached.
- The account limit counts each network on its own. Requests from all networks together only hold back a network the account hasn't used, once they reach 4 times the hourly limit or 5 times the daily one, and only within 15 minutes of the last request.
- The SMS limit per account counts untrusted networks separately from the owner's, and the limit per phone number only applies to untrusted networks.
- A refused text leaves email and the account's other factors working.
- Past every limit, capd still [makes a code](./account-stepup.md#how-many-codes-capd-makes) every 15 minutes for each network.

### Premium-rate numbers

Premium-rate, shared-cost and personal numbers, such as `+1 900` or the UK's `070`, bill the sender for each text, so they are the usual target of toll fraud. capd flags texts to them with `phone_paid_number`, and turning on **Refuse texts to premium-rate numbers** refuses them as toll fraud instead.

### Unusual country codes

A country calling code is unusual when it makes up less than 1% of the accounts that confirmed a text in the last 30 days, or fewer than 10 of them. A network's account limit only counts texts to unusual codes, so a busy mobile carrier in your main country never trips it. A new project has no history, so every country code counts as unusual until people confirm codes.

## Check thresholds

The counts behind the built-in [reasons and signals](./account-signals.md), the scores that ask for a code, and the bot points are under **Thresholds** in the **Sensitivity** section. Changing one makes the sensitivity **Custom**, each row has a **Reset** button, and capd refuses a value outside the row's range.

### Login checks

| Setting | API field | Default | Range |
| --- | --- | --- | --- |
| Challenge an account after, failed logins in a day | `accountFailures` | 10 | 2 to 1,000 |
| Challenge an account tried from, networks in an hour | `accountNetworks` | 4 | 2 to 100 |
| Challenge a new network after, failed logins in a day | `newNetworkFailures` | 3 | 1 to 100 |
| Challenge an account that signs in from, networks in a day | `successNetworks` | 5 | 2 to 100 |
| Challenge an IP that tries, accounts | `ipAccounts` | 10 | 2 to 10,000 |
| Challenge an IP that tries, failures | `ipFailures` | 5 | 1 to 10,000 |
| Challenge an IP that tries, percent failing | `ipFailurePercent` | 50 | 1 to 100 |
| Challenge a network that guesses, unknown accounts per IP | `ipUnknownAccounts` | 3 | 1 to 1,000 |
| Challenge a network that guesses, unknown accounts per range | `rangeUnknownAccounts` | 10 | 2 to 10,000 |
| Challenge a provider that tries, accounts in an hour | `asnAccounts` | 20 | 5 to 100,000 |
| Challenge one password tried on, accounts in an hour | `sprayAccounts` | 30 | 5 to 10,000 |
| Treat the site as under attack after, failed logins in an hour | `siteFailures` | 20 | 5 to 100,000 |
| Challenge a dormant account from a new country after, days inactive | `dormantDays` | 90 | 7 to 3,650 |
| Flag travel between logins over, km | `travelKm` | 500 | 100 to 20,000 |

### Signup checks

| Setting | API field | Default | Range |
| --- | --- | --- | --- |
| Challenge an IP after, signups in an hour | `ipSignups` | 3 | 1 to 1,000 |
| Challenge an email domain after, signups in an hour | `domainSignups` | 20 | 2 to 10,000 |
| Flag a signup surge after, signups in 5 minutes | `signupSurge` | 20 | 5 to 100,000 |
| Flag one mailbox behind, accounts in a day | `emailAliases` | 2 | 2 to 100 |

### Activity signals

| Setting | API field | Default | Range |
| --- | --- | --- | --- |
| Flag a device used by, accounts in a day | `deviceAccounts` | 3 | 2 to 100 |
| Flag a device after, attempts in an hour | `deviceAttempts` | 20 | 2 to 10,000 |
| Flag an account after, attempts or codes in an hour | `accountAttempts` | 10 | 2 to 1,000 |
| Flag a network and browser pair used by, accounts in a day | `networkBrowserAccounts` | 10 | 2 to 1,000 |
| Flag an IP used by, accounts in a day | `ipDayAccounts` | 25 | 2 to 256 |

`high_activity_ip` also counts link and code requests per IP, against `ipSendsPerHour` from the code limits.

### Risk scores

| Setting | API field | Default | Range |
| --- | --- | --- | --- |
| Challenge a login from an unknown device at, takeover score | `takeoverScore` | 80 | 30 to 100 |
| Challenge a signup at, abuse score | `abuseScore` | 80 | 30 to 100 |
| Call an account risky at, takeover, abuse or bot score | `riskyScore` | 70 | 10 to 100 |
| Raise the bot score for a puzzle solved under 50 ms by | `fastSolveBot` | 30 | 0 to 100 |
| Raise the bot score for an AI agent by | `agentBot` | 60 | 0 to 100 |
| Raise the bot score for a verified AI agent by | `verifiedAgentBot` | 30 | 0 to 100 |

The dashboard, the review queue and backtests call a user or device risky when its score reaches `riskyScore`.

## Settings API

Send the fields to change in the `account` object of `PUT /server/keys/<site key>/config`, with an [API key](./options.md#api). Fields you leave out keep their value, and sending a field's default resets it. This makes the project enforce its checks and sets one threshold:

```sh
curl -X PUT "https://cap.example.com/server/keys/<site key>/config" \
  -H "authorization: Bot <api key>" \
  -H "content-type: application/json" \
  -d '{ "account": { "mode": "enforce", "accountFailures": 15 } }'
```

A signal's weights have their [own routes](./account-api.md#signals).

### Email check fields {#email-checks-through-the-api}

The [email checks](./account-signals.md#email-checks) are `account.email` on the same route, or on `PATCH /server/projects/<project id>` for a project. Fields you leave out keep their current value.

| Field | Values |
| --- | --- |
| `disposable`, `relay`, `subaddress`, `alias`, `generated`, `invalid`, `unreachable`, `fraudulent`, `lowQuality` | `off`, `flag`, `challenge` or `block` |
| `allowDomains`, `blockDomains` | Lists of up to 200 domains |
| `onLogin` | `true` to apply the actions on logins too |
| `aliasWindow` | Hours or days up to 30 days, such as `24h` or `7d` |

## Data retention

| Data | Kept for |
| --- | --- |
| An account record, created on the first successful login, trust, or profile data from your site | 180 days after its last activity |
| A summary of where and how the account signed in, for the dormancy checks | 2 years |
| Failure and attempt counters for an identifier that never logged in | Up to 26 hours |
| The masked label of an identifier that never logged in | 2 days |
| The hashed mailbox of a signup, used to spot a [mailbox already used](./account-signals.md#email-checks) | 31 days |

::: warning Size Valkey so it never evicts
Give Valkey enough memory that it never evicts keys in normal traffic, and alert on `evicted_keys`, because an evicted replay guard lets a solved puzzle be used twice. Set Valkey's `maxmemory-policy` to `volatile-ttl` so that under memory pressure it drops the short counters before trusted browsers.
:::

## Data requests

To erase an account by hand, open the user's profile in the dashboard. For an access or deletion request, your server can export or erase an account with the site key's secret and an `account` that has an `identifier`, an `id` or a `user`, the same as siteverify:

| Route | What it does |
| --- | --- |
| `POST /<site key>/privacy/export` | Returns the account's profile, traits, trusted networks and browsers, sign-in history, lists and up to 10,000 account events |
| `POST /<site key>/privacy/delete` | Erases all of that, events included, and answers with how many events it deleted |

The admin routes for the same jobs are under [single accounts](./account-api.md#single-accounts).
