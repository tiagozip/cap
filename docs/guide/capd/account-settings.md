---
description: "Every account check setting in capd with its default and range, the API fields behind them, how long capd keeps account data, and how to export or erase an account."
---

# Settings

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

Account checks are the per-account rules capd runs on logins, signups and other account events. You turn them on for a project under **Project settings**, and every threshold and limit they use is under **Accounts > Settings** in the dashboard, and you can look up, export or erase the account data capd keeps.

## Account settings

**Account protection** is under **Features** in **Project settings**. Once it's on, the other switches are under **Accounts > Settings**:

| Setting | Default | What it does |
| --- | --- | --- |
| **Account protection** | Off | Turns the experimental account checks on for the project. |
| **Act on account checks** | Off | Switches from observe mode to real verdicts and harder puzzles. |
| **Sensitivity** | Balanced | Sets every [check threshold](#check-thresholds) at once. **Relaxed** doubles the counts and adds 10 to the score thresholds, and **Strict** halves the counts and takes 10 off them. |
| **Longest puzzle** | 4x | Caps how much harder the puzzle gets for a visitor from an attacking network, from 1x to 10x. |
| **Slow down attacks on the whole site** | On | Makes every puzzle harder during a [site-wide attack](./account-signals.md#site-wide-attacks). |
| **Ask for proof on these changes** | All six | Which sensitive changes get the `sensitive_unproven` check. |
| **Let a trusted network prove a sensitive change** | Off | Lets a trusted network stand in for a trusted browser. |
| **Trust browsers after a magic link or code** | Off | Lets a magic link or email code login prove the owner. |
| **Ask for a code when account checks time out** | Off | Answers `challenge` instead of `allow` when the checks are slow. |

### Sensitive changes

Under **Ask for proof on these changes** you pick which of the six sensitive events, `password_change`, `email_change`, `phone_change`, `mfa_change`, `recovery` and `oauth_link`, get the `sensitive_unproven` check. For an event you untick, capd answers `allow` for an unproven browser, and your own rules still see it.

By default, only a trusted browser proves a sensitive change. Turning on **Let a trusted network prove a sensitive change** lets a trusted network prove it even from a new browser, which is weaker because a residential proxy on the same ISP and country can match the network.

### Email proof

When **Trust browsers after a magic link or code** is on, a `succeeded` report for a `magic_link` or `email_otp` login proves the owner the same way a passkey does, and capd answers `"trusted": true`, which also means anyone who gets into a user's mailbox can prove the account.

### Slow checks {#when-account-checks-are-slow}

When the account checks take longer than 1.5 seconds, siteverify answers with `error: "assessment_timeout"`. The verdict is `allow`, or `challenge` for a sensitive change, so slow checks can't hold up your logins.

Turn on **Ask for a code when account checks time out** to answer `challenge` for every event instead, so an attacker who slows the checks down gains nothing, at the cost of asking every login for a code while the checks are slow.

## Code limits

Toll fraud, also called SMS pumping, is an attack that makes your site send texts to numbers that earn the attacker a share of each charge. The limits for sign-in links, texts and toll fraud are under **Code limits** in **Accounts > Settings**. Open **Sending limits** to change them:

| Setting | Default | Range |
| --- | --- | --- |
| **Hold sign-in links and codes for one account** | 5 an hour or 10 a day from one network | 2 to 100 an hour, 3 to 1,000 a day |
| **Hold sign-in links and codes from one IP** | 100 an hour, or for 25 accounts | 2 to 10,000 requests, 2 to 1,000 accounts |
| **Most SMS codes an hour** | 5 per account and 30 per IP | 1 to 5 per account, 1 to 1,000 per IP |
| **Hold texts to one phone number after** | 5 codes an hour | 1 to 100 |
| **Refuse texts from an IP that reaches** | 10 accounts or 3 unusual country codes an hour | 2 to 100 accounts, 2 to 20 country codes |
| **Refuse texts from a network that reaches** | 50 accounts or 10 unusual country codes an hour | 5 to 5,000 accounts, 2 to 50 country codes |
| **Refuse texts to a number range after** | 10 numbers in it an hour | 2 to 1,000 |
| **Refuse texts to premium-rate numbers** | Off | |

These limits never stop the owner from getting in:

- A trusted browser still gets its sign-in link when the account limit is reached.
- The account limit counts each network on its own. It applies to the account as a whole only for a network the account hasn't used, within 15 minutes of the last request, after 4 times the hourly limit or 5 times the daily limit.
- A refused text leaves email and the account's other factors working.
- Past every limit, capd still issues a code every 15 minutes for each network, as described in [how many codes capd makes](./account-stepup.md#how-many-codes-capd-makes).

### Premium-rate numbers

Premium-rate, shared-cost and personal numbers, such as `+1 900` or the UK's `070`, bill the sender for each text, so they are the usual target of toll fraud. capd flags texts to them with `phone_paid_number`, and turning on **Refuse texts to premium-rate numbers** refuses them as toll fraud instead.

### Unusual country codes

The toll fraud limits count unusual country calling codes, which are codes that make up less than 1% of the accounts that confirmed a text in the last 30 days, or fewer than 10 of them. Texts to usual country codes don't count toward a network's limits, so a busy mobile carrier in your main country never trips them. A new project has no history, so every country code counts as unusual until people confirm codes.

## Check thresholds

The counts behind the built-in [reasons and signals](./account-signals.md), the scores that ask for a code, and the bot points are under **Fine-tune thresholds** in **Accounts > Settings**. Changing one makes the sensitivity **Custom**. Each row has a **Reset** button, and capd refuses a value outside the row's range.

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

`high_activity_ip` also counts link and code requests per IP, against `ipSendsPerHour` from the code limits.

### Risk scores

| Setting | API field | Default | Range |
| --- | --- | --- | --- |
| Challenge a login from an unknown device at, takeover score | `takeoverScore` | 80 | 30 to 100 |
| Challenge a signup at, abuse score | `abuseScore` | 80 | 30 to 100 |
| Call an account risky at, takeover or abuse score | `riskyScore` | 70 | 10 to 100 |
| Raise the bot score for a puzzle solved under 50 ms by | `fastSolveBot` | 30 | 0 to 100 |
| Raise the bot score for an AI agent by | `agentBot` | 60 | 0 to 100 |
| Raise the bot score for a verified AI agent by | `verifiedAgentBot` | 30 | 0 to 100 |

The dashboard, the review queue and backtests call a user or device risky when its score reaches `riskyScore`.

## Settings API

All of these settings go in the `account` object of `PUT /server/keys/<site key>/config`, and sending a field's default resets it.

| Setting | API field |
| --- | --- |
| **Account protection** | `enabled`, `false` by default |
| **Act on account checks** | `mode`, which is `observe` or `enforce` |
| **Longest puzzle** | `maxFactor` |
| **Slow down attacks on the whole site** | `sitePressure` |
| **Ask for proof on these changes** | `sensitiveEvents`, a list of event names |
| **Let a trusted network prove a sensitive change** | `networkProof` |
| **Trust browsers after a magic link or code** | `mailProof` |
| **Ask for a code when account checks time out** | `challengeWhenSlow` |
| **Refuse texts to premium-rate numbers** | `refusePaidNumbers` |
| Link and code limits | `sendsPerHour`, `sendsPerDay`, `ipSendsPerHour`, `ipSendAccounts` |
| SMS limits | `smsPerHour`, `smsPerIpHour`, `smsPerPhoneHour`, `tollIpAccounts`, `tollIpCountries`, `tollAsnAccounts`, `tollAsnCountries`, `phoneBlockNumbers` |
| Check thresholds | The API fields in the tables above |
| **Sensitivity** | None. The dashboard sets the check threshold fields. |

A signal's weights go through `PUT /server/keys/<site key>/signal-weights/<signal>`, with `takeover`, `abuse` and `bot` from 0 to 100, or `off: true`. `DELETE` on the same path resets them.

### Email check fields {#email-checks-through-the-api}

The [email checks](./account-signals.md#email-checks) are `account.email` on `PUT /server/keys/<site key>/config`, or on `PATCH /server/projects/<project id>` for a project. Fields you leave out keep their current value.

| Field | Values |
| --- | --- |
| `disposable`, `relay`, `subaddress`, `alias`, `generated`, `invalid`, `unreachable`, `fraudulent`, `lowQuality` | `off`, `flag`, `challenge` or `block` |
| `allowDomains`, `blockDomains` | Lists of domains |
| `onLogin` | `true` to apply the actions on logins too |
| `aliasWindow` | `24h`, `7d` or `30d` |

## Data retention

| Data | Kept for |
| --- | --- |
| An account record, created on the first successful login, trust, or profile data from your site | 180 days after its last activity |
| A summary of where and how the account signed in, for the dormancy checks | 2 years |
| Counters for an identifier that never logged in | Up to 26 hours |

::: warning Size Valkey so it never evicts
Give Valkey enough memory that it never evicts keys in normal traffic, and alert on `evicted_keys`, because an evicted replay guard lets a solved puzzle be used twice. Set Valkey's `maxmemory-policy` to `volatile-ttl` so that under memory pressure it drops the short counters before trusted browsers.
:::

## Data requests

You can erase an account from the drawer that opens when you click a user in the dashboard. For an access or deletion request, your server can export or erase an account with the site key's secret and an `account` that has an `identifier`, an `id` or a `user`, the same as siteverify:

| Route | What it does |
| --- | --- |
| `POST /<site key>/privacy/export` | Returns the account's profile, traits, trusted networks and browsers, sign-in history, lists and up to 10,000 account events |
| `POST /<site key>/privacy/delete` | Erases all of that, events included, and answers with how many events it deleted |

The admin routes for the same jobs are under [single accounts](./account-api.md#single-accounts).
