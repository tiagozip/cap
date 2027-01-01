---
description: "What capd checks on each account event: the takeover, abuse and bot scores, every reason and signal, email and IP checks, and harder puzzles."
---

# Signals

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

capd checks every account event, such as a login or a signup, and the answer tells you what it found in two ways. A reason is a check that fired, and any reason makes the built-in verdict `challenge`. A signal describes the event, such as a new device or a datacenter IP. Signals and reasons add up to three risk scores.

To find out why capd asked for a code, look up the `id` from `reasons` in the [reasons](#reasons) below.

## Risk scores

Every account event gets three scores, one for each kind of risk:

| Score | What it measures |
| --- | --- |
| Takeover | Someone other than the owner is getting into the account |
| Abuse | The account is fake or used for fraud, such as signup farms and SMS pumping |
| Bot | A script sent the event instead of a person |

siteverify and `/report` return them from 0 to 1 as `account_takeover`, `account_abuse` and `bot`, while the dashboard and rules use 0 to 100.

By default, capd asks for a code on a login from an unproven browser at a takeover score of 80 and on a signup at an abuse score of 80, and both thresholds are [settings](./account-settings.md#check-thresholds). Scores never deny on their own, so to block on one, write a rule on `risk_ato` or `risk_abuse`.

### Weights

Each reason and signal adds a takeover, abuse and bot weight from 0 to 100, combined so a score never passes 100: a new device at 15 and a new country at 20 give 32, not 35. The **Checks** section of **Accounts > Protection** lists every signal with its weights. You can change the weights there, turn a signal off, or have it block, allow or ask for a code by itself.

When a passkey, an `amr` with a second factor or your own `factor` proved the login, the takeover score drops to a quarter of its value.

### Bot score

The bot score starts from the widget's interaction score, or from 0 without interaction checks, and signals with a bot weight raise it. A solve under 50 ms adds 30 points, an AI agent adds 60 and a verified AI agent adds 30, and each of these numbers is a [setting](./account-settings.md#check-thresholds).

## Checks per event

Only your own rules and an [email check](#email-checks) set to Block can answer `deny`. Every event gets the leaked credential check, and the other checks depend on the event type:

| Event | Checks |
| --- | --- |
| `transaction`, `logout`, `challenge`, `custom` | No others |
| Sensitive changes | `sensitive_unproven` |
| Link and code requests | The send and SMS checks |
| Signups | The [email checks](#email-checks), the domain burst check and the IP check |
| Logins and resets from a trusted browser | `account_many_success_networks`, and `account_many_failures` after 10 failures from that browser |
| Other logins and resets | Every login check, on trusted networks too |
| Logins proven by a passkey or second factor | No reasons, though an [email check](#email-checks) set to Block still denies |

## Reasons

The counts below are the defaults, and you can change each one under [check thresholds](./account-settings.md#check-thresholds), with the send and SMS numbers under [code limits](./account-settings.md#code-limits).

### Login reasons

| Reason | When it fires |
| --- | --- |
| `leaked_credentials` | Your report sent `leaked` |
| `account_many_failures` | 10 or more failed logins on the account in 24 hours |
| `account_many_networks` | The account was tried from 4 or more networks in the last hour |
| `new_network_after_failures` | A network the account hasn't used, after 3 or more failed logins in 24 hours |
| `account_many_success_networks` | Successful logins from 5 or more networks in 24 hours |
| `dormant_new_country` | The account was inactive for 90 days or more and logs in from a new country |
| `dormant_new_network` | The account was inactive for 365 days or more and logs in from a new network in a country it used before |
| `unfamiliar_login` | An unproven browser on a new network provider, and in a new country, operating system or device type |
| `new_device_login` | A password login from a browser the account has neither trusted nor seen |
| `high_takeover_risk` | A login from an unproven browser reached the takeover threshold |
| `sensitive_unproven` | A sensitive change from a browser that hasn't proven itself for the account |

### Attack reasons

Attack reasons look at many accounts at once. In these checks, a network means one ASN, the number that identifies an internet provider or hosting company, in one country.

| Reason | When it fires |
| --- | --- |
| `site_under_attack` | The site is under a [site-wide attack](#site-wide-attacks) |
| `site_stuffing` | 20 or more failed logins on the site in the last hour, 4 times its average, many for accounts that don't exist |
| `network_many_accounts` | The network tried 20 or more accounts in the last hour, at least 10 times its usual count |
| `network_unknown_accounts` | The IP tried 3 or more accounts that don't exist in the last hour, or its range tried 10 or more, and half or more of that IP's or range's logins failed. Needs `reason: unknown_account` on failed reports |
| `password_spray` | The login's `password_tag` failed on 30 or more accounts in the last hour. Above 60,000 failed logins an hour on the site, the count needed is 1 for every 2,000 of them |
| `ip_many_accounts` | The IP tried 10 or more accounts in the last hour, with at least 5 failures and half or more failing |

### Signup reasons

| Reason | When it fires |
| --- | --- |
| `email_<class>`, such as `email_disposable` | An [email check](#email-checks) set to ask for a code matched |
| `email_alias_reuse` | Another address of the [same mailbox](#mailbox-matching) signed up within the time set by **Remember used mailboxes for** |
| `email_domain_burst` | 20 or more signups from one email domain in the last hour. Doesn't apply to `gmail.com`, `outlook.com`, `hotmail.com`, `yahoo.com` and `icloud.com` |
| `ip_many_signups` | 3 or more signups from the IP in the last hour |
| `high_abuse_risk` | A signup reached the abuse threshold |

### Step-up reasons

| Reason | When it fires |
| --- | --- |
| `account_many_sends` | An untrusted browser asked for a link or code after 5 requests for the account in the last hour or 10 in a day from the same network |
| `ip_many_sends` | The IP made 100 or more link or code requests in the last hour |
| `ip_many_send_accounts` | The IP asked for links or codes for 25 or more accounts in the last hour |
| `sms_toll_fraud` | An `sms_otp` request past the toll fraud [code limits](./account-settings.md#code-limits), or to a premium-rate number when **Refuse texts to premium-rate numbers** is on |
| `phone_paid_number` | An `sms_otp` request to a premium-rate, shared-cost or personal number |
| `phone_many_sms` | The phone number already got 5 or more texts in the last hour |

These limits are built so that someone who only knows an email [can't stop the owner](./account-settings.md#code-limits) from getting a link or code.

## Signals

Signals show up in the siteverify answer as `signals`, under the same names Castle uses. Each [email check](#email-checks) adds its own signal, such as `disposable_email_domain`, and [connectors](./account-rules.md#connectors) can add more, such as `residential_proxy`.

### Account history

capd only adds to an account's history on successful logins, so failed tries never count as the account's normal behavior.

| Signal | When it fires |
| --- | --- |
| `new_device` | A browser the account has neither trusted nor seen |
| `new_country` | A country where the account has no trusted network, or never succeeded from |
| `new_isp` | A network provider the account never succeeded from |
| `new_os` | An operating system the account never succeeded with |
| `new_language` | A browser language the account never succeeded with |
| `new_device_type` | A kind of device, such as phone or desktop, the account never succeeded with |
| `impossible_travel` | The last successful login was 500 km or more away and getting here takes over 1,000 km/h. Doesn't fire for datacenter, VPN, Tor or proxy IPs |

### Activity

The device signals need your own `device` ID, a `fingerprint` you send, or the widget's [pawprint](#device-pawprints).

| Signal | When it fires |
| --- | --- |
| `credential_stuffing` | One of the [attack reasons](#attack-reasons) fired, except `ip_many_accounts`, which turns on `high_activity_ip` |
| `high_activity_account` | 10 or more attempts or link and code requests on the account in the last hour |
| `high_activity_ip` | The IP tried 10 or more accounts with most failing, or made 100 or more link and code requests, in the last hour |
| `high_activity_device` | 20 or more attempts from the device in the last hour |
| `multiple_accounts_per_device` | 3 or more accounts used this device today or yesterday |
| `multiple_aliases_per_email` | Two other accounts used an alias of this mailbox in the last 24 hours, or the mailbox check matched |
| `account_ring` | The account is in a likely ring under [clusters](./account-dashboard.md#clusters) |
| `signup_surge` | 20 or more signups on the site in the last 5 minutes, at least 5 times its usual rate |
| `busy_network_browser` | 10 or more accounts on one IP with the same browser and language in a day, without a pawprint |
| `busy_ip` | 25 or more accounts on one IP in the last 24 hours, whether or not they failed |
| `blocked_user_ip` | A user on the block list tried this IP in the last 7 days, and fewer than 25 accounts share the IP |

### Browser

| Signal | When it fires |
| --- | --- |
| `headless_browser` | A headless browser, webdriver or automation tool |
| `bot_behavior` | Automated interaction, such as script-dispatched clicks or superhuman typing |
| `spoofed_device` | Stealth patches, or a browser that contradicts itself |
| `emulated_device` | An emulated viewport or a window larger than the screen |
| `replayed_device_data` | The interaction trace was recorded earlier and sent again |
| `missing_device_data` | The interaction trace or a browser probe never arrived |
| `invalid_device_data` | The interaction trace was malformed |
| `solver_browser_changed` | One browser asked for the puzzle and another one solved it |
| `http_client_library` | The user agent belongs to a script or HTTP library |

### Network

| Signal | When it fires |
| --- | --- |
| `datacenter_ip` | The IP belongs to a hosting or cloud provider |
| `tor_ip` | The IP is a Tor exit |
| `vpn_access` | The IP belongs to a VPN service |
| `proxy_ip` | The IP is a known proxy, or the request carried a proxy header |
| `solver_network_changed` | The puzzle was asked for on one network and solved on another, which also happens when a phone leaves Wi-Fi |
| `login_ip_mismatch` | The `remoteip` is on a different network from the one that solved the puzzle |

An IP can be several of these at once, such as a VPN that runs in a datacenter. Each score only counts the one worth the most points.

## Device pawprints

To tell whether a login comes from a browser the account has used before, capd checks these in order:

1. The `device` ID your server sends, the only one that can make a browser trusted
2. A `fingerprint` you send, such as a FingerprintJS `visitorId`
3. The pawprint, a device hash the widget builds from its [browser signals](../instrumentation.md#automated-browser-detection)
4. The IP range, operating system and browser

A pawprint only tells capd that it has seen a browser before, which is enough to skip `new_device_login`. It never makes a browser trusted, because many phones of one model on one carrier share the same pawprint. The dashboard shows each device as a three-word name such as `puffy scarlet mole`.

A browser update can change one of the traits behind a pawprint, which gives the same browser a new one. When a login's pawprint is new to the account, capd compares its traits with the browsers that account used before, and counts it as seen when the operating system, browser and country match, the graphics card, graphics limits and fonts are unchanged, and no more than 2 other traits differ. capd only compares a pawprint with the account's own browsers, never with other visitors, so a laptop of the same model as the owner's stays a new device.

## Email checks

**Email checks** under **Accounts > Protection** gives each class of address one action: **Allow**, **Do nothing**, **Flag** to add its signal to the scores, **Ask for a code**, or **Block**. The actions apply to signups, and also to logins when **Also check logins** is on. In observe mode, capd records Ask for a code and Block but answers `allow`.

| Class | Matches | Default |
| --- | --- | --- |
| Temporary | One of the [disposable email domains](./account-rules.md#disposable-email-domains), one of your blocked domains, or served by a temp-mail server | Ask for a code |
| Relay or masked | Hide My Email, DuckDuckGo, Firefox Relay, SimpleLogin, Proton Pass, addy.io, 33mail or Blur | Flag |
| Plus tag or dots | `jane+shop@example.com`, dots in a Gmail address, or `shop@jane.fastmail.com` | Do nothing |
| Mailbox already used | Another address of the same mailbox signed up within the time set by **Remember used mailboxes for** | Ask for a code |
| Looks generated | The part before the `@` looks machine-made | Flag |
| Invalid | The address breaks email syntax or uses a reserved domain | Flag |
| No mail server | The domain has no MX, A or AAAA record | Flag |
| Fraudulent domain | On the project's **Fraudulent email domains** list, where capd adds a domain for 30 days when most of its recent signups were bad | Ask for a code |
| Role or low quality | A role address such as `noreply`, or a throwaway-looking free-mail address | Flag |

The section also has these fields:

| Field | Meaning |
| --- | --- |
| **Always allow these domains** | Skip every email check, with their subdomains. Up to 200 domains |
| **Treat these domains as temporary** | Count as temporary. Up to 200 domains |
| **Remember used mailboxes for** | 24 hours, 7 days or 30 days |

The API fields are under [email checks through the API](./account-settings.md#email-checks-through-the-api).

### Mailbox matching

Two addresses are the same mailbox when they differ only by a plus tag, dots in a Gmail address, or Fastmail subdomain addressing. Plus tags don't count on `yahoo`, `ymail`, `rocketmail` and `aol` domains. capd also treats these domains as one:

- `googlemail.com` and `gmail.com`
- `me.com`, `mac.com` and `icloud.com`
- `protonmail.com`, `protonmail.ch`, `pm.me` and `proton.me`

## IP types

capd downloads the VPN and datacenter ranges from [X4BNet/lists_vpn](https://github.com/X4BNet/lists_vpn) and the Tor Project's [exit list](https://check.torproject.org/torbulkexitlist) every day, and recognizes other networks by their number and name. iCloud Private Relay never counts as a datacenter because of these lists. Under **Instance settings > Data**, you can change how often it downloads them, use your own list for any of the three, or turn the downloads off. Your own list is a text file with one IP address or range per line. capd on Cloudflare Workers doesn't download them.

To add your own entries, put one or both of these files in capd's data directory. capd reloads them within 10 minutes of a change:

| File | Format |
| --- | --- |
| `ip-intel.txt` | One kind and value per line, such as `vpn 203.0.113.7`, `datacenter 198.51.100.0/24` or `proxy AS64500`. The kind is `datacenter`, `tor`, `vpn` or `proxy` |
| `tor-exits.txt` | One Tor exit IP or range per line |

Lines that start with `#` are comments in both files.

## Harder puzzles

In enforce mode, capd multiplies the puzzle's difficulty by a factor for visitors from networks that attack your logins:

| Cause | Factor |
| --- | --- |
| An IP, range or ASN where most reported logins in the last hour failed | Rises with the failures |
| A Tor exit | 2x |
| A hosting provider | 1.5x |
| A proxy | 1.25x |
| A [site-wide attack](#site-wide-attacks) | 1.5x or 2x |
| A rule with the **Harder puzzle** action | The rule's factor |

When several causes apply, the highest factor wins, up to the **Longest puzzle** setting, which is 4x by default. Consumer VPNs get no penalty, and because capd looks at the share of failed logins rather than their volume, a busy office or mobile carrier IP isn't punished for its traffic. In observe mode, capd serves the normal puzzle.

### Site-wide attacks

capd treats the site as under attack when the last 5 minutes had at least 20 failed logins and one of these held:

- 4 times its usual failures, with a failure rate at least 1.5 times the daily rate and 5 points above it
- 20% or more of logins for accounts that don't exist, and at least 3 times the daily share of them

capd then makes every new puzzle on the site 1.5 times harder, or 2 times when failures are 10 times the average or 90% or more fail, unless you turn off **Slow down attacks on the whole site**.

### Stale challenges

A stale challenge is one whose difficulty rose by half or more between the time capd issued it and the time the widget redeemed it. capd refuses stale challenges and the widget fetches a harder one without showing an error, so an attacker can't collect cheap challenges before an attack and spend them during it.
