---
description: "Sync your users to Cap, and keep a project's block, challenge and allow lists in step with your site through the sync API, a mirror webhook or a signed feed."
---

# Syncing

::: warning Beta feature
User sync, the sync API and list entries for users, emails and devices belong to account protection, an experimental beta that is off for each project until you turn on **Account protection** in its settings.
:::

Your site and Cap each know things the other doesn't, such as which email belongs to which user, a chargeback, or a ban you made in the dashboard. There are four ways to share them:

| To | Use | Direction |
| --- | --- | --- |
| Tell Cap who your users are | [User sync](#user-sync) | Your server sends users to Cap |
| Ban or clear someone the moment your site decides to | [Sync API](#sync-api) | Your server sends bans and clears to Cap |
| Copy bans made in Cap to your database | [Mirror webhook](#mirror-bans) | Cap sends its list changes to your site |
| Give Cap a ban list your site already keeps | [Feed](#feeds) | Cap fetches the list on a schedule |

## User sync

`POST /<site key>/accounts/sync` takes your users in batches of up to 1,000, with the same secret as siteverify. When to call it is part of [setting up accounts](./accounts.md#sync-your-users), and a script for [syncing on a schedule](./account-recipes.md#sync-users-on-a-schedule) handles a whole user table.

```js
await fetch("https://cap.example.com/<site key>/accounts/sync", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    secret: process.env.CAP_SECRET,
    accounts: [
      {
        id: "8812",
        emails: ["jane@example.com"],
        usernames: ["jane"],
        phones: ["+351 912 345 678"],
        label: "jane@example.com",
        name: "Jane Doe",
        avatar: "https://cdn.example.com/avatars/8812.png",
        lastActive: "2026-11-20T10:00:00Z",
        createdAt: "2024-03-01",
        factors: ["passkey", "email"],
        emailVerified: true,
      },
      { id: "4410", deleted: true },
    ],
  }),
});
```

| Field | Meaning | Limit |
| --- | --- | --- |
| `id` | Your user ID, the only required field. capd matches it exactly, so `Bob` and `bob` are two users | |
| `emails`, `usernames`, `phones` | The user's [aliases](#aliases) | 16 of each |
| `label` | What the dashboard shows for the user, usually the email. Without it, capd uses the first email, username or phone | Cut to 120 characters |
| `name` | The display name, shown above the label. `null` clears it | 120 characters |
| `avatar` | An https URL to the user's picture. The dashboard loads it straight from your URL, so it has to work without a login. `null` clears it | 512 characters |
| `lastActive`, `createdAt` | Unix time or an ISO date. A nightly sync is enough for `lastActive` | |
| `factors` | The [factors](./account-siteverify.md#who-the-account-is) the user has enrolled | 8 |
| `traits` | Short facts to show on the user's page, such as `{ "plan": "pro" }`, with text, number or `true`/`false` values. Use a [panel](./account-panels.md) for posts, orders and other lists | 32, 200 characters each and 2,000 in total |
| `emailVerified` | `true` when you confirmed that the email is theirs | |
| `deleted` | `true` erases the user from capd | |

capd hashes the `id`, emails, usernames and phones, and stores only `label`, `name` and `avatar` in readable form. For an account that doesn't exist, it keeps a masked label such as `j•••@example.com`, since what people type is sometimes a password in the wrong field.

The answer counts what worked and lists what didn't, by position in your `accounts` array. `success` is `true` only when nothing failed:

```json
{ "success": false, "synced": 999, "deleted": 0, "failed": [{ "index": 3, "error": "invalid_avatar" }] }
```

The errors are `missing_id`, `unknown_factor`, `invalid_avatar` and `invalid_name`.

### Aliases

An alias is an email, username or phone that points at a synced account, and a login with any of a user's aliases counts against that one account.

- When a sync sends any of `emails`, `usernames` or `phones`, every alias missing from it stops pointing at the account, so always send all three together. A sync without any of the three keeps the aliases.
- An email that already points at another account only moves to this one when the sync says `emailVerified: true`, so someone who signs up with another person's email can't take over that person's history.
- Write phones with `+` and the country code. Spaces, dashes, brackets and a national `0` after the country code don't matter.

## Block, challenge and allow lists

The sync API, mirror webhooks and feeds all work on the project's three lists, and you set them up in **Project settings**, under **Feeds and syncing**.

| List | What Cap does with an entry |
| --- | --- |
| Block list | Denies it |
| Challenge list | Makes siteverify ask your site for a step-up code |
| Allow list | Lets it skip the other account rules, through the "Allow accounts marked safe" rule |

An entry is a user, an email, a device, an IP or an IP range, and it sits on one list at a time, so blocking an account you had marked safe moves it to the block list. The lists act in observe mode too.

## Sync API

Your backend sends `POST /<site key>/sync` with the same secret that siteverify takes, to the URL shown in the **Push endpoint** row under **Feeds and syncing**. This request blocks a user for a day, marks another user safe and removes an IP:

::: code-group

```sh [curl]
curl -X POST "https://cap.example.com/<site key>/sync" \
  -H "content-type: application/json" \
  -d '{
    "secret": "<secret key>",
    "events": [
      { "action": "block", "user": { "id": "user_123", "email": "jane@example.com" }, "expires": 86400, "reason": "Chargeback" },
      { "action": "allow", "user": { "id": "user_456" }, "reason": "Verified business" },
      { "action": "unblock", "ip": "203.0.113.7" }
    ]
  }'
```

```js [Node.js]
const res = await fetch("https://cap.example.com/<site key>/sync", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    secret: process.env.CAP_SECRET,
    events: [
      { action: "block", user: { id: user.id, email: user.email }, expires: 86400, reason: "Chargeback" },
    ],
  }),
});
const { applied, errors } = await res.json();
```

:::

The response is `{ success, applied, errors }`, where each item in `errors` is `{ index, error }` for an event that failed. The other events still apply, and repeating an event changes nothing, so retries are safe.

### Event fields

Each event names an action and at least one of `user`, `ip` or `device`:

| Field | Meaning |
| --- | --- |
| `action` | `block`, `challenge`, `allow`, `unblock` or `unallow` |
| `user` | `{ id, email }`. `id` matches the account you pass to siteverify. Without `id`, `email` matches the identifier you pass to siteverify |
| `ip` | An IP, or a range up to `/8`, or `/16` on IPv6 |
| `device` | A [pawprint](./account-signals.md#device-pawprints), capd's hash of a browser's traits, from the dashboard or from siteverify |
| `expires` | Seconds until the entry expires, up to 315,360,000. Leave it out or send `null` to keep it until you remove it |
| `reason` | A note shown next to the entry in the dashboard, up to 200 characters |

| Action | Does |
| --- | --- |
| `block` | Puts the entry on the block list |
| `challenge` | Puts the entry on the challenge list |
| `allow` | Puts a user or device on the allow list. It doesn't take an IP or range |
| `unblock` | Removes the entry from all three lists |
| `unallow` | Removes the entry from the allow list only |

Sync only changes and removes entries that sync added, so a leaked secret can't undo blocks you made yourself. An event that targets an entry from the dashboard, an API key or a feed leaves it in place and shows up in `errors`.

### Limits

| Limit | Value |
| --- | --- |
| Events per call | 1,000 |
| Calls per key | 120 a minute |
| Requests per IP | 30 every 10 seconds |

| Status | Meaning |
| --- | --- |
| `400` | The body has no `secret` |
| `403` | The secret is wrong, or the error is `Account protection is off for this project` |
| `404` | The site key doesn't exist |
| `429` | You went over a rate limit |

## Ban mirroring {#mirror-bans}

A project webhook can tell your site when the project's lists change, so a ban you make in the dashboard, through an API key or from a feed also reaches your own database.

| Condition | Sends when |
| --- | --- |
| Blocked | A user, email, device, IP or range is blocked |
| Unblocked | An entry is removed with unblock |
| Asked for a code | An entry goes on the challenge list |

Click **Add mirror webhook** in **Feeds and syncing** to open the [webhook dialog](./webhooks.md#add-a-webhook) with the three conditions picked. Allow list changes and changes from the sync API don't send anything, so a site that both pushes and mirrors doesn't get its own bans back.

The body looks like this:

```json
{
  "type": "cap.entity",
  "site_key": "<site key>",
  "trigger": "entity_blocked",
  "at": 1764331200000,
  "entities": [
    {
      "siteKey": "<site key>",
      "action": "block",
      "kind": "user",
      "value": "0ac2e576a0439c38",
      "label": "jane@example.com",
      "expiresAt": null,
      "note": "Card testing",
      "by": "dashboard"
    }
  ]
}
```

`trigger` is `entity_blocked`, `entity_unblocked` or `entity_challenged`. `kind` is `user`, `device`, `ip` or `cidr`, and an email arrives as the `user` it resolves to. For users, `value` is the account hash and `label` is the name you synced, if any. `by` is one of the [entry sources](#entry-sources).

One request carries up to 100 entities and is signed like any other webhook, so [check the `cap-signature` header](./webhooks.md#verify-signatures) before you trust it.

## Feeds

A feed is an https URL on your site that lists users, emails, devices or IPs, which Cap fetches on a schedule to add new entries and remove the ones that left the feed.

### Feed setup

1. In **Project settings**, go to **Feeds and syncing** and click **Add feed**.
2. Enter a **Name**, the **URL** and the settings below.
3. Click **Add feed**. Cap shows the feed's signing secret once, so copy it for the [signature check](#check-the-signature).

| Setting | Options |
| --- | --- |
| Format | One entry per line, CSV or JSON |
| Entries are | User IDs, emails, devices, IPs or IP ranges |
| Action | Block, ask for a code, or mark safe |
| Check | Every 5 minutes to every week, by default every hour |
| Extra headers | Up to 10 request headers |

A project can have up to 10 feeds, and Cap fetches a new feed right away and then on its schedule.

### Feed signatures {#check-the-signature}

A feed is your site's ban list, so check the signature on every fetch before you return it. Each fetch carries a `cap-signature: t=<unix seconds>,v1=<hex>` header, where `v1` is the hex HMAC-SHA256 of `<t>.GET <url>` keyed with the feed's whole secret, and `<url>` is the feed URL as saved. Answer `401` when it doesn't match:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

const FEED_URL = "https://example.com/cap/bans.txt";

function verifyFeed(header, secret) {
  const { t, v1 = "" } = Object.fromEntries(
    String(header ?? "").split(",").map((part) => part.split("=")),
  );
  if (!(Math.abs(Date.now() / 1000 - Number(t)) <= 300)) return false;
  const mac = createHmac("sha256", secret).update(`${t}.GET ${FEED_URL}`).digest("hex");
  return v1.length === mac.length && timingSafeEqual(Buffer.from(v1), Buffer.from(mac));
}

app.get("/cap/bans.txt", (req, res) => {
  if (!verifyFeed(req.get("cap-signature"), process.env.CAP_FEED_SECRET))
    return res.status(401).end();
  res.type("text/plain").send(bannedIps.join("\n"));
});
```

Use the fixed URL rather than rebuilding it from the request, because a proxy in front of your app can change the host or scheme.

**Rotate secret** in the feed's menu makes a new secret and shows it once, and Cap signs with it from the next fetch, so update your server right after you rotate. Feed secrets and header values are encrypted with `ADMIN_KEY`, so follow the steps to [change the admin key](./index.md#change-the-admin-key) when you change it.

### Formats

<Tabs labels="One entry per line, CSV, JSON">
<template #one-entry-per-line>

Cap skips empty lines and lines that start with `#`, and drops anything after a space and `#`.

</template>
<template #csv>

Cap reads the column named `value` or one of the names below, and skips that header row. Without a matching header, it reads the first column of every row.

</template>
<template #json>

A list of strings, or of objects with a `value` field or one of the names below. The list can also sit under `entries`, `items`, `data`, `bans`, `blocks` or `values`.

</template>
</Tabs>

| Entries are | Column and field names |
| --- | --- |
| User IDs | `user`, `user_id`, `userid`, `id`, `account` |
| Emails | `email`, `mail` |
| Devices | `device`, `fingerprint`, `visitor` |
| IPs | `ip`, `address` |
| IP ranges | `cidr`, `range`, `network`, `ip` |

Cap lowercases every value except user IDs. Values longer than 256 characters, and ranges wider than `/8`, or `/16` on IPv6, count as invalid.

### Fetch failures

If your feed sends an `ETag`, a `304` answer keeps the current entries. A run fails, and Cap keeps the entries from the last good run, in these cases:

| Case | Limit |
| --- | --- |
| Slow or failing feed | No answer within 15 seconds, or an error status |
| Redirect | Any redirect. Use the final URL |
| Size | Over 5 MB or 50,000 entries |
| Bad JSON | Doesn't parse, or doesn't hold a list |
| Big drop | The run would remove more than half the entries of a feed that owns 20 or more |

The big drop check stops an error page served with a `200` from clearing the list, and when the shorter list is right, clicking **Run now** in the feed's menu accepts it.

The feeds table shows each feed's last run and any error. On [Cloudflare Workers](./workers.md), a feed runs at most every 30 minutes by default, whatever its **Check** setting.

Feed URLs must use https and can't hold a username or password. Cap also refuses private, loopback and link-local addresses unless you turn on **Let webhooks and feeds reach private addresses** under **Instance settings > Webhooks and email**, which also allows plain http.

### Feed ownership

A feed owns the entries it added, and only removes an entry when it leaves the feed while the feed still owns it. If you block the same IP in the dashboard or over the sync API, whoever added it last owns it. If you unblock an entry the feed still lists, the next run adds it back, so take it off the feed or mark it safe instead.

| Change | Effect |
| --- | --- |
| Delete the feed | Removes the entries it owns |
| Change **Entries are** or **Action** | Removes the feed's entries and fetches again |
| Change the URL, format or headers | Keeps the entries and fetches again. The big drop check still applies |

## Entry sources

Every entry records who added it. Mirror webhooks send it as `by`, and the dashboard shows it next to the entry:

| Value | Added by |
| --- | --- |
| `dashboard` | Someone in the dashboard |
| `api:<key id>` | An API key. The dashboard shows the key's name |
| `mcp` | An MCP app |
| `sync` | The sync API |
| `feed:<id>` | A feed |

## Admin API

The admin API manages feeds under `/server/keys/:siteKey/feeds`. It accepts 60 requests a minute and documents every route at `/swagger` on your server. Responses never include a header value, or the secret after creation, so to keep a saved header when you edit a feed, send its name with an empty value. If the edit changes the URL's scheme, host or port, send the header values again, because Cap drops the saved ones. Edits, deletes and runs answer `409` while the feed is running.
