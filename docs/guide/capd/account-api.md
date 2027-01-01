---
description: "The capd admin API for account protection: insights, users, devices, IPs, reviews, clusters, blocks, signals and lists, with each route's parameters and response."
---

# Account API

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

These admin routes read and manage the account data behind the dashboard's [**Accounts** pages](./account-dashboard.md). Your login code doesn't need them, because it calls the [endpoints that take the site key's secret](./accounts.md#server-endpoints).

Send an [API key](./options.md#api) as `Authorization: Bot <api key>`, or an admin session. This lists the riskiest users of the last week:

```sh
curl "https://cap.example.com/server/keys/<site key>/entities/user?preset=risky&sort=risk" \
  -H "authorization: Bot <api key>"
```

| To | Routes |
| --- | --- |
| Check that a site's login code reaches capd | [Integration check](#integration-check) |
| Follow attacks and totals | [Insights](#insights) |
| Find and open users, devices and IPs | [Users, devices and IPs](#users-devices-and-ips), [profiles](#profiles), [email domains](#email-domains), [networks and countries](#networks-countries-browsers-and-operating-systems) and [clusters](#clusters) |
| Decide on risky users | [Review queue](#review-queue) and [blocks](#blocks) |
| Look up, untrust, export or erase one account | [Single accounts](#single-accounts) |
| Tune what counts as risky | [Signals](#signals), [signal weights](#signal-weights), [custom signals and metrics](#custom-signals-and-metrics) and [connectors](#connectors) |

Every route apart from the CSV exports is also an operation on capd's [MCP server](./options.md#mcp-server), which agents run with the `run_operation` tool. Each table names the operation in its last column, and the profile routes also have their own `lookup_profile` tool.

Except for lists and metrics, routes answer 403 when account protection is off for the project, and routes that read account events answer 501 on an analytics backend that doesn't keep them. In the paths below, an account hash is the 16-character `account` value the lists return.

## Time ranges

Routes that read a range take `range` as `1h`, `24h`, `7d`, `30d`, `90d`, `1y` or `all`, or `from` and `to` as Unix times in milliseconds, and each table below lists the route's default. Each response echoes the `from` and `to` it used in `range`, and routes with a time series add the `bucket` size in milliseconds.

When a route compares against the previous period, that period has the same length as the range and ends where the range starts.

## Scores in responses

siteverify and `/report` give scores from 0 to 1, while the admin routes give them from 0 to 100 to match the dashboard. A list row has one set of scores, taken from its latest event:

```json
{ "ato": 72, "abuse": 10, "bot": 8 }
```

A profile has the latest and the highest score in the range for each:

```json
{
  "account_takeover": { "latest": 72, "max": 85 },
  "account_abuse": { "latest": 10, "max": 30 },
  "bot": { "latest": 8, "max": 8 }
}
```

capd works out each score from [scores and signals](./account-signals.md), and a score is `null` when no event in the range had one. A user, device or IP counts as risky when the highest of its latest takeover, abuse and bot scores reaches the project's `riskyScore`, which is 70 by default.

Lists in responses come as `{ "id": "l_8f2a", "name": "Blocked devices" }`, and only include entries that haven't expired.

## Insights

| Route | Default range | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/accounts/insight` | 24h | `get_account_insight` |
| `GET /server/keys/<site key>/accounts/overview` | 24h | `get_account_activity` |

`accounts/insight` takes `event` as `login`, the default, or `signup`, and answers with these fields:

| Field | Meaning |
| --- | --- |
| `current`, `previous` | Totals of attempts, failures, passed step-ups and how often Cap allowed, challenged or denied them, for the range and the previous period |
| `series` | Those totals over time |
| `actions` | Allow, challenge and deny over time |
| `rules` | The most matched rules |
| `signals` | The most common signals, each with its `kind` and `id` |
| `reasons` | Failure reasons |
| `methods` | Login methods |
| `attack` | The logins Cap flagged with `site_under_attack` or `site_stuffing`: `n` in the range, `previous`, `now` for the last 15 minutes, `last` for the latest one and a `series` |

`accounts/overview` takes the same `f` filters and `q` search as the events list and answers with these fields, or with `risk` alone when you send `only=risk`:

| Field | Meaning |
| --- | --- |
| `totals` | Totals for the range |
| `accounts` | The accounts with the most failures |
| `networks` | The networks trying the most accounts |
| `reasons`, `failures`, `countries`, `ips`, `verdicts`, `methods`, `factors` | Counts by each of these |
| `series` | Activity over time |
| `recent` | The 25 latest account events that were challenged, denied or failed, or would have been in observe mode |
| `stepups` | The last 7 days whatever the range: codes issued and confirmed, wrong codes, codes locked after too many tries, browsers and networks trusted, and tokens that carried a browser ID |
| `risk` | `current` and `previous` counts of logins, successful and failed logins, challenges, denials, active users, new users and risky users and devices, plus up to 8 risky `users` and `devices` with their scores |

## Integration check

| Route | MCP operation |
| --- | --- |
| `GET /server/keys/<site key>/accounts/integration` | `check_account_integration` |

The integration check says which parts of the account flow capd has seen from the site in the last 7 days, and how to fix each gap. Call it before and after you change a site's login code.

```json
{
  "success": true,
  "ready": false,
  "mode": "observe",
  "counts": { "sv": 120, "rep_ok": 80, "rep_fail": 12 },
  "checks": [
    { "id": "siteverify", "status": "ok", "title": "siteverify received an account 120 times" },
    { "id": "device", "status": "recommended", "title": "siteverify hasn't got a device ID yet", "fix": "Send account.device with a secret ID your server already issues..." }
  ],
  "prompt": "..."
}
```

| Field | Meaning |
| --- | --- |
| `ready` | `true` once both siteverify and reports arrive |
| `mode` | `observe` or `enforce` |
| `counts` | The raw counts behind the checks |
| `checks` | One entry per part of the integration, with `id`, `status`, `title` and, when it isn't `ok`, a `fix` |
| `prompt` | Setup instructions for a coding agent, the same as the **Account integration** card |

`status` is `ok`, `missing`, `warning`, `recommended`, `waiting` or `info`, and the check ids are `siteverify`, `device`, `report`, `report_coverage`, `fail_reasons`, `unknown_accounts`, `context`, `last_active`, `created`, `factors`, `methods`, `sends`, `sensitive`, `profiles`, `panels`, `network`, `stepup`, `sms`, `trust` and `mode`. The route answers 404 for a site key capd doesn't know.

## Users, devices and IPs

| Route | Default range | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/entities/<kind>` | 7d | `list_entities` |
| `GET /server/keys/<site key>/entities/<kind>/export` | 7d | none |
| `GET /server/keys/<site key>/entity-lists` | | `list_entity_lists` |

`kind` is `user`, `device` or `ip`, and the list takes these parameters:

| Parameter | Meaning |
| --- | --- |
| `preset` | `all`, `risky`, `new` for first seen in the range, `challenged`, `denied` or `failed` for ones with a failed login |
| `search` | For users, part of a synced label or the start of a hash. For devices and IPs, the start of a pawprint or an IP |
| `sort` | `last`, `first`, `risk`, `ato`, `abuse`, `bot`, `events`, `users`, `devices` or `ips` |
| `list` | A list ID to show only its entries, or `none` for entries on no list |
| `f` | An event filter such as `country:US`, `browser:Chrome` or `action:login:failed`, repeatable. A minus in front, like `-country:US`, leaves out everyone with a matching event |
| `page`, `limit` | Page from 1, and up to 100 rows, 50 by default |

::: details Example response

```json
{
  "kind": "user",
  "page": 1,
  "limit": 50,
  "total": 1204,
  "counts": { "all": 1204, "risky": 12, "new": 87, "challenged": 40, "denied": 2, "failed": 310 },
  "threshold": 70,
  "rows": [
    {
      "v": "3fa2c1d4e5f60718",
      "events": 14,
      "first": 1795000000000,
      "last": 1795810000000,
      "scores": { "ato": 72, "abuse": 10, "bot": 8 },
      "users": 1,
      "devices": 3,
      "ips": 4,
      "countries": 2,
      "outcomes": { "pass": 9, "challenge": 5, "block": 0 },
      "failed": 6,
      "succeeded": 3,
      "latest": { "ts": 1795810000000, "account": "3fa2c1d4e5f60718", "country": "PT", "city": "Lisbon", "ip": "203.0.113.7", "asn": 64500, "org": "Example ISP", "fp": "9c1f0e4b7a2d3e58", "browser": "Firefox", "os": "macOS", "platform": "desktop" },
      "people": ["3fa2c1d4e5f60718"],
      "signals": ["new_device", "account:account_many_failures"],
      "lists": []
    }
  ],
  "labels": { "3fa2c1d4e5f60718": "jane@example.com" }
}
```

:::

`v` is the account hash for a user, the address for an IP, and for a device its pawprint, the device hash the widget builds. `people` holds up to 3 accounts seen on the row, most frequent first, and `labels` maps the accounts in the page to the labels your site synced. `signals` lists signal names unchanged and built-in reasons with an `account:` prefix.

The export takes the same parameters apart from `page` and `limit` and returns up to 5,000 rows as CSV, with a limit of 6 requests a minute that it shares with the event export.

`entity-lists` returns the operator lists that hold at least one user, device or IP, each with `id`, `name`, the `kind` it mostly holds, `count` and `counts` per kind.

## Profiles

| Route | Default range | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/users/<account hash>` | 30d | `get_user_profile` |
| `GET /server/keys/<site key>/devices/<pawprint>` | 30d | `get_device` |
| `GET /server/keys/<site key>/ips/<ip>` | 30d | `get_ip_profile` |

All three answer 404 when capd has no events for them in the range, except that a user profile still answers when capd holds the account from a sync or earlier logins. They take these parameters:

| Parameter | Meaning |
| --- | --- |
| `cursor`, `limit` | The next page of events, from the previous page's `next`, and up to 100 events, 25 by default |
| `only` | `events` to get only the page of events, for paging |
| `event` | Users and devices only. One event name such as `login` or `custom:checkout`, or a source such as `type:redeem` |
| `status` | Users and devices only. `attempt`, `succeeded`, `failed` or `requested` |
| `outcome` | Users and devices only. `pass`, `challenge` or `block` |
| `changes` | Users and devices only. `1` keeps the events with a new device, country, ISP or operating system, or impossible travel |

Each profile has `scores` with the latest and highest values, `totals`, `countries`, `locations` for a map, `activity` with a time series and the reasons seen, and `events`, a page of events with their bot score, lists and label.

A user profile also has:

- `label` and `traits`: the email domain, name, registration date, first and last seen, last login, last activity, two-factor status, factors, email verification, alias count and the custom traits your site sent
- `linked`: the `devices`, `ips` and `networks` the account used, each with its own event counts and lists, and each device with its latest scores and whether the account trusts it
- `trust`: the trusted `networks` and `browsers`, with when each was first and last trusted
- `lists`: the lists the account is on
- `explain`: for each score, the event behind the `latest` and the `peak` value, with its outcome, place, network, device and the signals in `factors` that raised that score, by weight
- `takeover`: when any event in the range had a takeover score at or above `riskyScore`, a summary of those events with attempts, challenges, denials, failures, successes, how many times the owner proved themselves since, and the countries, networks, devices, accounts and IPs involved
- `facets`: event counts by name, outcome and status, for the filters

A device profile has `device` with its browser, operating system, platform and first and last seen, plus `explain`, `takeover` and `facets` like a user's. `accounts` lists the users seen on it with their latest scores, their lists, an `outcome` of `denied`, `challenged`, `failed`, `succeeded` or `checked`, and `trusted` when the account proved itself from this device. `trustedBy` lists the accounts that trust it, and `multipleAccounts` is true when more than one account used it.

An IP profile has `network` with the ASN, organization, country, city and the lists the network is on, and `intel` with its `kinds` from `datacenter`, `tor`, `vpn` and `proxy`, plus `residential`, which is true when none of those apply and the IP has a known network. `accounts` lists the users seen on it with their scores, outcome and whether they trust its network, `sharedByUsers` is true when more than one did, and `signals` counts each signal and reason that fired on it.

## Email domains

| Route | Default range | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/email-domains` | 7d | `list_email_domains` |

The list groups accounts by the domain of their email, or by its ending, such as `.com` or `.co.uk`, with `by=ending`. It takes the same `f` filters as [users](#users-devices-and-ips), `search`, `sort` as `users`, `signups`, `blocked` or `last`, `page`, and `limit` up to 100, 50 by default.

Each row has a `name`, its `users`, successful `signups` and `logins`, the time of its `last` event, and `blocked`, which counts the users Cap blocked at least once in the range. Sorting by `blocked` puts the highest share of blocked users first. A domain's `kind` is `disposable`, `relay`, `free` or `null`.

Accounts without a synced email are left out. `truncated` is true when the range has more than 20,000 accounts, and the rows then cover the 20,000 seen most recently.

## Networks, countries, browsers and operating systems

| Route | Default range | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/user-groups` | 7d | `list_user_groups` |

`by` is `network`, `country`, `browser` or `os`. The route takes the same `f`, `search`, `sort`, `page` and `limit` as [email domains](#email-domains).

Each row has a `value` to filter by, such as `DE` or an ASN, a readable `name`, and the same counts as an email domain. `trend` splits the range into about 24 equal parts and counts the users seen in each.

## Clusters

| Route | Default range | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/clusters` | 7d | `list_account_clusters` |
| `GET /server/keys/<site key>/clusters/<account hash>` | 7d | `get_account_cluster` |

A cluster is a group of [linked accounts](./account-dashboard.md#clusters). The list takes `sort` as `risk`, `size` or `recent`, `min` for the smallest number of accounts, 2 by default, `limit` up to 200, 50 by default, and `offset`. Each row has a `score` from 0 to 100, and `ring` is true for a likely ring.

The second route answers with the cluster that holds an account: `nodes` with its users, shared devices, IPs and email patterns, `edges` with each link between them, and a `timeline` of signups and logins. It answers 404 when the account isn't in a cluster in that range.

## Review queue

| Route | What it does | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/review` | The users waiting for a decision, 7 days by default, highest score first | `list_review_queue` |
| `POST /server/keys/<site key>/review` | Decides on up to 500 accounts in `accounts`, each with an `account` hash and optional `note` | `decide_review_accounts` |
| `POST /server/keys/<site key>/review/undo` | Undoes the latest decision for up to 500 hashes in `accounts` | `undo_review_decisions` |
| `POST /server/keys/<site key>/review/<account hash>` | Decides on one account | `decide_review_account` |
| `POST /server/keys/<site key>/review/<account hash>/undo` | Puts the account back to how it was before the latest decision | `undo_review_decision` |
| `GET /server/keys/<site key>/review/quality` | For each signal and rule, how many accounts decided as fraud and as legitimate it fired on, 90 days by default | `get_review_quality` |

The queue takes `page`, `limit` up to 50, and `skip`, a comma-separated list of account hashes to leave out. A decision looks like this:

```json
{ "decision": "challenge", "note": "Shares a device with a banned user", "expires": 86400 }
```

`decision` is `block`, `challenge` or `allow`, and puts the account on that list. The optional `note` takes up to 200 characters, and `expires` is in seconds, or `null` for forever.

## Blocks

| Route | What it does | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/blocks` | Blocked and challenged users, devices and IPs, with expiry, note and who added them. `action=allow` lists the accounts marked safe | `list_blocks` |
| `POST /server/keys/<site key>/blocks` | Blocks, challenges, allows or unblocks up to 10,000 entries at once | `block_entities` |
| `POST /server/keys/<site key>/flags` | Flags users, devices and IPs with `"flagged": true`, or removes their flag with `false`. They go on the project's **Flagged** list, which doesn't affect visitors unless a rule uses it | `flag_entities` |

```json
{
  "action": "block",
  "targets": [
    { "kind": "user", "value": "3fa2c1d4e5f60718" },
    { "kind": "cidr", "value": "203.0.113.0/24" }
  ],
  "expires": 86400,
  "dryRun": true
}
```

`action` is `block`, `challenge`, `allow` or `unblock`, and `kind` is `user`, `email`, `device`, `ip` or `cidr`. A target can carry its own `expires`, such as a day for an IP next to users blocked for good. With `dryRun`, capd answers with the count and a sample and changes nothing. To ban from your own backend with the site key's secret instead, use the [sync API](./feeds-and-syncing.md#sync-api).

## Signals

| Route | Default range | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/signals` | 7d | `list_account_signals` |
| `GET /server/keys/<site key>/signals/<name>` | 7d | `get_account_signal` |

`signals` lists every signal and built-in reason, including ones that never fired.

::: details Example response

```json
{
  "range": { "from": 1795200000000, "to": 1795810000000, "bucket": 21600000, "start": 1795190400000 },
  "previous": { "from": 1794590000000, "to": 1795200000000 },
  "categories": [{ "id": "device", "label": "Device" }],
  "signals": [
    {
      "flag": "signal:datacenter_ip",
      "id": "datacenter_ip",
      "kind": "signal",
      "category": "network",
      "name": "Datacenter IP",
      "description": "The IP belongs to a hosting or cloud provider",
      "weights": { "takeover": 20, "abuse": 30, "bot": 35 },
      "adds": null,
      "events": 41,
      "previous": 12,
      "users": 9,
      "devices": 11,
      "last": 1795809000000,
      "series": [0, 2, 5]
    }
  ]
}
```

:::

`kind` is `signal` for a signal and `account` for a built-in reason, and `adds` names the signal a reason also turns on, such as `credential_stuffing` for `site_stuffing`. The categories are `device`, `network`, `behavior`, `email`, `history` and `custom`, the last for signals you define yourself. `series` has one count per bucket from `range.start`.

`signals/<name>` takes a signal name such as `datacenter_ip` or a reason such as `site_stuffing`, plus the same `cursor`, `limit` and `only` as a profile, and it answers 404 for a name capd doesn't know.

::: details Response fields

With `only=events` the response holds only `id` and `events`. Otherwise it has the `flag`, `id`, `kind`, `category`, `name`, `description`, `weights` and `adds` fields from the list without the list's counts, and adds:

- `tunable`, and for a built-in signal whose weights you can change, `defaults` and `override`
- `range`: `from`, `to` and `bucket`
- `countries` and `networks`: where it fired most, with event, user and last seen counts
- `totals`: `events`, `previous`, `users`, `devices`, `ips`, `allowed`, `challenged`, `denied`, `failed`, `first` and `last`
- `average`: the average `ato`, `abuse` and `bot` score of those events, each `null` when it never fired
- `series`: one row per bucket, with `b` for the bucket and its `allowed`, `challenged` and `denied` counts
- `turnsOn` for a reason, the signal it turns on, and `turnedOnBy` for a signal, the reasons that turn it on, each with its `events` count
- `together`: up to 12 other signals and reasons seen on the same events
- `policies`: `using`, the rules whose conditions name it, and `matched`, the rules that matched on the same events, with how many they challenged and denied
- `eventTypes`: the events it fired on, such as login or signup, with counts
- `users`, `devices` and `ips`: where it fired most, with latest scores and lists
- `events`: the first page of events

:::

## Signal weights

| Route | What it does | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/signal-weights` | The weights you changed, keyed by signal or reason | `list_signal_weights` |
| `PUT /server/keys/<site key>/signal-weights/<name>` | Changes `takeover`, `abuse` or `bot`, each from 0 to 100, or turns the signal off with `off: true` | `set_signal_weights` |
| `DELETE /server/keys/<site key>/signal-weights/<name>` | Puts the default weights back | `reset_signal_weights` |
| `GET /server/keys/<site key>/signals/<name>/backtest` | Counts the accounts that would become risky, or stop being risky, with the `takeover` and `abuse` weights in the query or with `off=true`. Covers 7 days by default and saves nothing | `backtest_signal_weights` |

## Custom signals and metrics

A custom signal is a set of up to 12 rule conditions with takeover and abuse weights of its own. It adds `signal:custom_<id>` to the events it matches and never denies. A metric counts account events, or distinct values of a field, per account, device (`fp`), IP, ASN, country or email domain over `5m`, `1h`, `24h` or `7d`, and rules compare against it with the field `metric:<id>`.

| Route | MCP operation |
| --- | --- |
| `GET /server/keys/<site key>/custom-signals` | `list_custom_signals` |
| `POST /server/keys/<site key>/custom-signals` | `create_custom_signal` |
| `PUT /server/keys/<site key>/custom-signals/<id>` | `update_custom_signal` |
| `DELETE /server/keys/<site key>/custom-signals/<id>` | `delete_custom_signal` |
| `GET /server/keys/<site key>/metrics` | `list_account_metrics` |
| `GET /server/keys/<site key>/metrics/<id>` | `get_account_metric` |
| `POST /server/keys/<site key>/metrics` | `create_account_metric` |
| `PUT /server/keys/<site key>/metrics/<id>` | `update_account_metric` |
| `DELETE /server/keys/<site key>/metrics/<id>` | `delete_account_metric` |

This metric counts the accounts each IP failed to log in to in the last hour:

```json
{ "name": "Accounts failed per IP", "count": "distinct", "of": "account", "per": "ip", "event": "login:failed", "window": "1h" }
```

## Connectors

| Route | MCP operation |
| --- | --- |
| `GET /server/keys/<site key>/connectors` | `list_connectors` |
| `PUT /server/keys/<site key>/connectors/<id>` | `set_connector` |
| `DELETE /server/keys/<site key>/connectors/<id>` | `remove_connector` |
| `POST /server/keys/<site key>/connectors/<id>/test` | `test_connector` |

The ids are `fingerprint`, `stytch`, `seon`, `verisoul`, `ipqs`, `maxmind`, `ipinfo`, `abuseipdb`, `spur`, `greynoise`, `ipdata`, `proxycheck`, `ipapi_is`, `ip2location`, `ipqs_email`, `kickbox`, `zerobounce`, `neverbounce`, `emailable` and `webhook`. The list answers with the catalog and one entry per connector:

```json
{
  "id": "ipqs",
  "enabled": true,
  "configured": true,
  "secret": "set",
  "options": { "threshold": 85, "timeout": 1000 },
  "events": "all",
  "status": { "ok": 1284, "failed": 3, "lastOk": 1795809000000, "lastError": null }
}
```

`secret` is `set` or `null` because capd never returns the key, and `status` counts today's lookups.

The `PUT` body takes `enabled`, `secret`, `options` and `events`. Leave `secret` out to keep the stored key, or send an empty string to remove it. `events` is `all` or a list such as `["signup"]` drawn from these [event types](./account-events.md#events): `login`, `signup`, `password_reset`, `transaction`, `logout`, `challenge`, `custom`, `magic_link_request`, `otp_request`, `password_reset_request`, `password_change`, `email_change`, `phone_change`, `mfa_change`, `recovery` and `oauth_link`. The options depend on the connector:

| Option | Connectors | Meaning |
| --- | --- | --- |
| `region` | `fingerprint`, `seon`, `verisoul` | The service's region. For `verisoul` it is `prod` or `sandbox` |
| `account` | `stytch`, `maxmind` | The Stytch project ID or the MaxMind account ID |
| `threshold` | `ipqs`, `seon`, `abuseipdb`, `proxycheck`, `ip2location`, `ipqs_email` | The score that counts, from 1 to 100 |
| `url`, `email` | `webhook` | Where to send events, and whether to include the email address |
| `timeout` | all | How long to wait, from 200 to 1,000 ms |

The test route runs one lookup of the `ip`, `email` or `device_token` in the body, with the stored key or with a `secret` and `options` from the body that it doesn't save. Device connectors need a real `device_token` from a page load. See [connectors](./account-rules.md#connectors) for what each one adds.

## Rules

| Route | What it does | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/rules` | The key's rules in the order capd checks them | `get_rules` |
| `PUT /server/keys/<site key>/rules` | Replaces the rules with the ones in `rules` | `set_rules` |
| `GET /server/keys/<site key>/rules/revisions` | Every change to the rules, newest first | `list_rule_revisions` |
| `GET /server/keys/<site key>/rules/revisions/<n>` | The rules in one revision, compared with the live ones | `get_rule_revision` |
| `POST /server/keys/<site key>/rules/revisions/<n>/restore` | Puts the rules from a revision back | `restore_rule_revision` |

Each rule you read has a `scope`. `key` means the rule belongs to this key, and `project` means it is an account rule that [every key in the project shares](./account-rules.md#rules-shared-by-a-project). capd ignores `scope` when you send a rule back.

`PUT` deletes the rules you leave out, with one exception. If `rules` has no account rule at all, capd keeps the project's account rules and returns how many it kept in `keptAccountRules`. To delete them all, send `"clearAccountRules": true` as well.

You can also send `base`, the rules as you read them before editing. capd then keeps other people's changes to the kind of rules you didn't edit, the key's own or the account ones. If someone changed the same kind of rules as you since you read them, capd saves nothing and answers 409.

The three revision routes work on the key's own rules. Add `?scope=project` for the account rules, which have their own history.

## Lists

A list belongs to one project, and its entries can be [several kinds](./account-rules.md#lists). Rules answer 400 when they use another project's list. The [disposable email domains](./account-rules.md#disposable-email-domains) come back as a list too, `l_disposable`, which every project shares, so its `project` is `null`. An API key limited to some site keys can only read and change a project's lists when it covers every key in that project.

| Route | What it does | MCP operation |
| --- | --- | --- |
| `GET /server/lists` | Every list with its `project`. Add `?project=<project id or site key>` for the lists one project can use | `list_lists` |
| `POST /server/lists` | Creates a list from `name`, `project` as a project ID or a site key, an optional `description`, optional `items` and an optional `kind`, which is what the list mostly holds: `user`, `device`, `ip`, `asn`, `country`, `ua`, `email_domain`, `origin`, `lang` or `mixed`. You can leave `project` out when the server has one project. Send `url` to [download the entries](./account-rules.md#lists-from-a-url), with `hours` between downloads from 1 to 8760, 24 by default. It answers 400 when the download fails and 409 when the project already has a list with that name | `create_list` |
| `GET /server/lists/<id>` | A list and its entries | `get_list` |
| `PUT /server/lists/<id>` | Changes a list's `name`, `description`, `url` or `hours`. An empty `url` stops the downloads and keeps the entries | `update_list` |
| `POST /server/lists/<id>/refresh` | Downloads the list's `url` now and answers with how many entries it `added` and `removed` | `refresh_list` |
| `DELETE /server/lists/<id>` | Deletes a list and the rules that only check it. It answers 409 while a rule with other conditions or a custom signal still uses it | `delete_list` |
| `POST /server/lists/<id>/items` | Adds up to 10,000 entries | `add_list_items` |
| `PATCH /server/lists/<id>/items` | Changes the note or expiry of up to 1,000 entries | `update_list_items` |
| `DELETE /server/lists/<id>/items` | Removes up to 10,000 entries | `remove_list_items` |
| `GET /server/lists/<id>/hits` | How many events across the project's keys matched each IP, ASN, network, country, device, website and language entry, over `24h`, `7d` or `30d`. `entries` counts only the ones it names, one `kind:value` per line | `get_list_hits` |
| `GET /server/keys/<site key>/lists` | The lists this key can use, with what each one holds and the rules on this key that use it | `list_key_lists` |
| `GET /server/keys/<site key>/lists/<id>` | A page of one list's entries for this key, newest first | `get_key_list` |
| `POST /server/lists/disposable` | Creates or refreshes the disposable email domains list | `refresh_disposable_domains` |

An entry is `{ "kind": "visitor", "value": "9c1f0e4b7a2d3e58", "ttl": 86400, "note": "Signup farm" }`, where the optional `ttl` is in seconds and the optional `note` is up to 200 characters. To change an entry, `PATCH` takes the same `kind` and `value` plus either `ttl` in seconds from now or `expires` as a Unix time in milliseconds. `0` in either one clears the expiry, and an empty `note` clears the note. Entries that aren't on the list come back in `missing`.

## Single accounts

| Route | What it does | MCP operation |
| --- | --- | --- |
| `GET /server/keys/<site key>/accounts/<account hash>` | The account's label, first and last seen, last successful login, last activity, creation date, two-factor status, factors, email verification, alias count, trusted networks, trusted browser count and live counters | `get_account` |
| `GET /server/keys/<site key>/accounts/<account hash>/activity` | Totals, a time series and the countries, networks, user agents and reasons seen, 30 days by default | `get_account_activity_history` |
| `GET /server/keys/<site key>/accounts/<account hash>/timeline` | The account's events grouped by token into sessions, 30 days by default | `get_account_timeline` |
| `GET /server/keys/<site key>/accounts/<account hash>/trust` | The trusted networks and browsers, and the lists the account is on | `get_account_trust` |
| `DELETE /server/keys/<site key>/accounts/<account hash>/trust` | Stops trusting one network, one browser or all of them | `revoke_account_trust` |
| `GET /server/keys/<site key>/accounts/directory` | Accounts with account events in the range, with label, last login, failures in the last 24 hours, trust, login methods, second factors and a risk state. `GET .../accounts/export` returns it as CSV | `list_accounts` |
| `GET /server/keys/<site key>/accounts/network` | One IP or ASN behind account attacks. Send exactly one of `ip` or `asn` | `investigate_account_network` |
| `POST /server/keys/<site key>/accounts/lookup` | Hashes an `identifier` or `id` the way siteverify does and returns the account's live counters | `lookup_account` |
| `DELETE /server/keys/<site key>/accounts` | Erases an account's counters, known networks and events, by `identifier`, `id` or `account` hash | `erase_account` |
| `GET /server/keys/<site key>/users/<account hash>/export` | Everything capd holds about the account, for an access request | `export_account_data` |
| `DELETE /server/keys/<site key>/users/<account hash>` | Erases everything capd holds about the account, events included | `delete_account_data` |

`DELETE .../trust` takes `kind` as `network`, `browser` or `all`, and a `value`, which is `asn:country` for a network, such as `64500:PT`, and the value from the trust list for a browser. Revoking trust never locks the account, so its next login from that network or browser gets checked like any other and may be asked for a code.
