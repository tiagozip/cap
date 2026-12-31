---
description: "Send capd events, summaries and server notices to your own endpoint with signed JSON, or to Discord, Slack, Telegram, ntfy, email and 17 other services."
---

# Webhooks

Webhooks let capd tell you when something happens, such as a blocked request, a login attack or a new release, without you watching the dashboard. capd can post signed JSON to your own endpoint, or format the message for a chat or push service like Discord, Slack or Telegram.

| Kind | Posts about | Where you add it |
| --- | --- | --- |
| Project webhooks | Traffic on a project's keys | The project's settings, under **Webhooks** |
| Server webhooks | Sign-ins, changes and updates | **Instance settings > Webhooks and email** |

A project and the server can each have up to 10 webhooks.

## Webhook setup {#add-a-webhook}

1. Open the project's settings and go to **Webhooks**, or open **Instance settings > Webhooks and email** for a server webhook.
2. Click **Add webhook**.
3. Under **Send to**, pick **Webhook** for signed JSON to your own **Endpoint URL**, or pick a service and fill in the fields it asks for, like a bot token and chat id for Telegram.
4. Under **Send when**, add one or more [project](#project-webhook-conditions) or [server](#server-webhook-conditions) conditions. The webhook sends when an event matches any of them.
5. For a project webhook, you can also limit it to some keys or countries, and choose under **How often** whether to send each event or a [summary](#summaries).
6. Click **Add webhook**.

A normal webhook shows its signing secret once, so copy it for [signature verification](#verify-signatures).

## Project webhook conditions

| Condition | Sends when |
| --- | --- |
| Every event | Any challenge, solve or token check |
| Every challenge | A browser asks for a puzzle |
| Every passed solve | A visitor solves the puzzle |
| Every token check | Your backend calls siteverify |
| Blocked requests | Rules, lists or detection block a request |
| Failed solves | A wrong answer, or an expired or reused challenge |
| Rate-limited requests | A visitor goes over the rate limit |
| Failed token checks | A token doesn't verify |
| Solves with risk flags | A solve passes, but a detection signal fired |
| Risk score over a value | Behavior scoring rates the solve at or above your score |
| AI agents | A known AI agent or browser solves |
| New signal clusters | A [signal cluster](./index.md#bots) capd hasn't seen on that key in the past 90 days shows up, at most 10 messages an hour |
| Specific reasons | A block or failure has one of the reasons you pick |
| Rule matches | Any rule matches, or only the rules you pick |
| Failed logins | Your site [reported](./account-events.md#reports) a failed login |
| Logins asked for a code | Cap answered `challenge` to an account check |
| Email codes entered | Someone entered a step-up code or opened a step-up link |
| Login attacks | Credential stuffing, a password spray, or one IP or network trying many accounts |
| Sensitive account changes | A password, email, phone or two-factor change, a recovery or a linked sign-in |
| SMS toll fraud | Cap refused SMS codes for an IP or network that texted many accounts or countries |
| Email or SMS bombing | Cap held a sign-in link or code because too many were asked for |
| Owner proved with a second factor | A passkey, security key, authenticator app, push or SMS check passed |
| Blocked, Unblocked, Asked for a code | An entry on the project's lists changes, to [mirror Cap's bans](./feeds-and-syncing.md#mirror-bans) |
| Every change, with who made it | Settings, rules, blocks, lists or webhooks change, as in History |

### Condition filters

Some conditions take a list of values, up to 100. An empty list matches anything.

| Condition | Filter |
| --- | --- |
| Solves with risk flags | Flags |
| AI agents | Agents |
| Risk score over a value | A score from 0.05 to 1, by default 0.75 |
| Specific reasons, Rule matches | Reasons or rules |
| Failed logins | `bad_password`, `unknown_account`, `locked`, `mfa_failed` or `other` |
| Sensitive account changes | `password_change`, `email_change`, `phone_change`, `mfa_change`, `recovery` or `oauth_link`, and optionally only the ones Cap asked to confirm |
| Owner proved with a second factor | `passkey`, `security_key`, `totp`, `push`, `sms` or `email` |

**From** limits every condition to visitors from, or not from, a list of countries. **Keys** appears when the project has more than one key. By default a webhook covers every key in the project, including keys added later. Account and ban conditions always cover the whole project.

### Account conditions

Account conditions need [account checks](./accounts.md) on the key. Their messages carry the account's hash, its label and the action, like `login:failed:bad_password`. The label is the one your site [synced](./feeds-and-syncing.md#user-sync) or the identifier the visitor typed, masked like `j•••@example.com` for an account that doesn't exist.

**Login attacks**, **SMS toll fraud** and **Email or SMS bombing** send at most one message per webhook every 15 minutes, and never as part of a summary.

## Server webhook conditions

| Condition | Sends when |
| --- | --- |
| Dashboard sign-ins | Someone signs in to the dashboard |
| Failed sign-in attempts | Someone tries a wrong admin key or password |
| API keys, MCP apps and share links | One is created, revoked or reset |
| Site key, rule and list changes | Keys, rules, lists or blocks change |
| List entries | A list changes |
| Server setting changes | An instance setting changes |
| Anything MCP apps or API keys change | Any change above made by an MCP app or API key, so you can watch agents without hearing about your own clicks |
| Every change, with who made it | Any entry in History, across the whole server |
| New capd versions | A newer release is out |
| Security advisories | A published advisory affects the capd you run |

The last two conditions need update checks on. **Add webhook** in the **Updates** dialog under **Instance settings > Updates and backup** opens a server webhook with both ticked.

## Summaries

By default a project webhook sends each matching event on its own. With **How often** set to a time from 1 minute to 7 days, capd sends one `cap.digest` per window, with `from`, `to`, `count` and up to 50 of the events. Chat services show the count with the top reasons and countries. **Send the summary** can skip windows with fewer events than a number from 5 to 500.

Server webhooks, and every webhook on [Cloudflare Workers](./workers.md), send each message on its own.

## Signed JSON webhooks {#normal-webhooks}

A normal webhook gets a JSON `POST` with these headers:

| Header | Value |
| --- | --- |
| `cap-webhook-id` | The webhook's id, which starts with `wh_` |
| `cap-signature` | `t=<unix seconds>,v1=<hex HMAC-SHA256>` |
| `user-agent` | `Cap-Webhooks/1` |

Your endpoint should answer with a `2xx` status within 5 seconds, so return `200` before any slow work. capd doesn't follow redirects, so register the final URL.

You can add up to 10 extra headers, for example an `Authorization` header for a gateway in front of your endpoint, but not the headers capd sets itself. Header values are hidden once saved, and a blank value when you edit keeps the saved one. If you change the URL's scheme, host or port, capd drops the saved values and you have to enter them again.

### Signature verification {#verify-signatures}

The signature is an HMAC-SHA256 of `<t>.<raw body>`, keyed with the webhook's whole secret, including the `whsec_` prefix. `t` is the signing time in Unix seconds, and each retry gets a new one.

Read the raw body before your framework parses it, compute the HMAC, and compare it to `v1` in constant time. Reject the request if `t` is more than 5 minutes from your clock, so a captured request can't be replayed. These functions return `true` for a valid request:

::: code-group

```js [Node.js]
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, header, rawBody) {
  const { t, v1 = "" } = Object.fromEntries(
    String(header ?? "").split(",").map((part) => part.split("=")),
  );
  if (!(Math.abs(Date.now() / 1000 - Number(t)) <= 300)) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return v1.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}
```

```python [Python]
import hashlib, hmac, time

def verify(secret: str, header: str, raw_body: bytes) -> bool:
    parts = dict(p.split("=", 1) for p in (header or "").split(",") if "=" in p)
    t, v1 = parts.get("t", ""), parts.get("v1", "")
    if not t.isdigit() or abs(time.time() - int(t)) > 300:
        return False
    expected = hmac.new(secret.encode(), t.encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(v1, expected)
```

:::

If the check fails but these functions pass with the same secret, your framework probably re-serialized the body before you hashed it.

**Rotate secret** in the webhook's menu makes a new secret and shows it once. capd signs with it from the next delivery, so update your server right after you rotate.

### Message types

The body's `type` tells you what it carries:

| `type` | Sent for |
| --- | --- |
| `cap.event` | One event that matched a condition, in `event` |
| `cap.digest` | A [summary](#summaries) of a time window |
| `cap.bot_new` | **New signal clusters**, with `site_key`, `bot`, `checked_days` and the `event` that showed it |
| `cap.account_attack` | **Login attacks** |
| `cap.account_sms_fraud` | **SMS toll fraud** |
| `cap.account_send_held` | **Email or SMS bombing** |
| `cap.entity` | Changes to the project's lists, to [mirror Cap's bans](./feeds-and-syncing.md#mirror-bans) |
| `cap.review` | **Review agent finished**, with the counts and up to 10 users in `run` |
| `cap.config_changed` | **Every change, with who made it** on a project |
| `cap.instance` | Server sign-ins and changes |
| `cap.update` | A newer capd release |
| `cap.security` | A security advisory that affects your capd |
| `cap.test` | **Send test** on a project webhook. Other tests use the real type with `"test": true` |

A `cap.event` body looks like this:

```json
{
  "type": "cap.event",
  "site_key": "c4f1a9e27b",
  "event": {
    "id": "019a7c1e-5b2f-7c4d-9e1a-3f6b8d2c4a10",
    "ts": 1795810155027,
    "site_key": "c4f1a9e27b",
    "type": "redeem",
    "outcome": "block",
    "reason": "rule:test",
    "flags": ["bh_linear_path"],
    "ip": "203.0.113.7",
    "country": "US"
  }
}
```

`event.type` is `challenge`, `redeem`, `siteverify` or `account`, and `outcome` is `pass`, `fail`, `block`, `limit` or `challenge`. Some events also carry `rule`, `agent`, `asn_org`, `origin`, `account`, `account_label` or `action`. The IP follows your IP masking setting.

A `cap.instance` body has `at`, `trigger`, a readable `summary` and an `actor` whose `type` is `dashboard`, `api` or `mcp`. Change messages add `siteKey` and `keyName`, and sign-in messages add `ip`, `ua` and `country`.

## Services

The **Send to** menu has a normal signed webhook and these services: Discord, Slack, Microsoft Teams, Google Chat, Telegram, ntfy, Pushover, Gotify, Matrix, Mattermost, Rocket.Chat, Zulip, Lark, Pushbullet, Bark, Join, IFTTT, Opsgenie, PagerDuty, Twilio, Notifiarr and email. MQTT and XMPP aren't supported.

**Email** shows up once you [set up email](./users.md#email). Enter one address, or several with commas between them.

Tokens and keys are hidden once saved, apart from their last 4 characters. If you change the webhook's scheme, host or port, you have to enter them again.

## Retries

| Case | What capd does |
| --- | --- |
| Timeout after 5 seconds, connection error, `429` or `5xx` | Retries 3 times, after 1, 5 and 30 seconds. On [Workers](./workers.md), the last retry usually doesn't run |
| Redirect or other `4xx` | Fails without a retry |
| 20 failed deliveries in a row | Pauses the webhook until you turn it back on. `429` never counts, and timeouts, connection errors and `5xx` only count after 10 minutes |

| Queue limit per webhook | Value |
| --- | --- |
| Queued `cap.event` deliveries | 1,000 |
| Queued deliveries of other types | 2,000 |
| Deliveries per second | 50 |
| Requests in flight | 4 |

When the queue is full, capd skips new deliveries and the delivery log says how many.

## Delivery log

Click a webhook's last delivery, or **Show deliveries** in its menu, to see the last 50 attempts from the past 7 days with status, time taken and retries. **Send test** sends a sample message and shows your endpoint's answer. Failed event deliveries on a project webhook have a **Resend** button while capd still stores the event.

| Error | Fix |
| --- | --- |
| Couldn't reach the URL | Check that capd can reach the host, and answer within 5 seconds |
| HTTP `3xx` | Use the URL the redirect points to |
| HTTP `401` or `403` | Check the extra headers and your signature check |
| Skipped deliveries because the queue was full | Use a summary or narrow the conditions |

## Private addresses

By default capd refuses to post to private, loopback and link-local addresses, and checks the resolved address on every delivery. Webhook URLs can use `http` or `https` and can't hold a username or password. To post to something on your LAN, like an n8n instance, turn on **Let webhooks and feeds reach private addresses** under **Instance settings > Webhooks and email**.

Webhook secrets, service tokens and header values are encrypted with `ADMIN_KEY`. To keep them when you change it, follow the steps to [change the admin key](./index.md#change-the-admin-key).

## API

Project webhooks live under `/server/keys/:siteKey/webhooks`, and server webhooks under `/server/settings/webhooks`. Only dashboard sessions and API keys that aren't limited to some site keys can manage them. Your server documents every route at `/swagger`.
