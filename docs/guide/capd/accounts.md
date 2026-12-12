---
description: "How capd account checks protect logins and signups, the steps to add them to your site, and what the Accounts pages in the dashboard show."
---

# Accounts

::: warning Beta feature
Account protection is an experimental beta. It's off for every project until you turn on **Account protection** in the project's settings, and its fields, signals and API may change between releases.
:::

Account checks let capd watch logins, signups and password resets per account. When an attack hits your logins, capd makes the puzzle harder for the networks the attack comes from, and when one account is under attack it tells your server to ask for an email code. The defaults are permissive, so an attacker who targets one account can't lock its owner out, and you can make any check stricter with [rules](./account-rules.md). The Workers build doesn't support account checks yet.

<DocShot src="/shots/accounts-overview" alt="The Accounts insights page with a credential stuffing attack on logins" />

## Integration overview

1. The widget solves a puzzle in your login form.
2. Your server sends the token and the account to siteverify, and capd answers with a verdict and the signals behind it.
3. After you check the password, your server reports whether the login worked, and if capd wants more proof, its answer includes a one-time code for you to email.
4. Your server checks the code the person types back.

capd never sees passwords, and it counts and matches accounts by a keyed hash of the identifier instead of storing the identifier in readable form. The only readable value it keeps is one label per account for the dashboard, which you choose when you [sync your users](#sync-your-users).

New keys start in observe mode, where the built-in checks answer `allow` and capd records what they would have asked for, so you can compare its verdicts with what really happened before they reach anyone. When those verdicts look right, you [go live](#go-live) and the built-in checks start giving real verdicts. [Your own rules and sensitive changes](#what-acts-in-observe-mode) give real verdicts even in observe mode.

## Coding agent setup {#let-a-coding-agent-do-it}

The **Insights** page has an **Account integration** card with a prompt written for this key. Paste it into Claude Code, Codex or another coding agent, and the agent sets up the integration and checks that capd receives its events.

To do it by hand, follow the steps below. Complete code for React, Next.js, Express and other stacks is in the [account recipes](./account-recipes.md).

## Widget setup {#add-the-widget}

Put the widget in the login form and send its token with the login request. This snippet gets a token when the form is submitted:

```js
const widget = document.querySelector("cap-widget");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { token } = await widget.solve();
  await login({ email: emailInput.value, password: passwordInput.value, token });
  widget.reset();
});
```

- capd consumes a token at siteverify, so reset the widget after each attempt.
- A plain HTML form needs no code, because the widget puts the token in a hidden `cap-token` field.
- Without a widget on the page, `new Cap({ apiEndpoint })` has the same `solve()`.

The widget stores nothing in the visitor's browser. capd recognizes a browser by the `device` ID your server sends or, when you send none, by its own device hash, called a [pawprint](./account-signals.md#device-pawprints). Only a `device` ID can make a browser trusted.

## Siteverify with an account {#check-the-token-with-the-account}

When the login request reaches your server, look the user up by what they typed, then call siteverify with an `account` object:

```js
const user = await db.users.findByEmail(email);

const res = await fetch("https://cap.example.com/siteverify", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    secret: process.env.CAP_SECRET,
    response: token,
    remoteip: request.ip,
    account: {
      identifier: email,
      event: "login",
      ...(user && { id: user.id, lastActive: user.lastActive, createdAt: user.createdAt, factors: user.factors }),
    },
  }),
});
const { success, account } = await res.json();
```

`identifier` is the email, username or phone number exactly as the person typed it. Fill `id`, `lastActive`, `createdAt` and `factors` when the account exists, and leave them out when it doesn't. `lastActive` matters most, because a session can stay signed in for months and only your site knows when the user was last around.

`remoteip` is the IP that sent the login to your server. Without it, capd only knows the IP that solved the puzzle and can't notice an attacker who solves through a clean proxy and logs in from somewhere else.

The answer has an `account` object. Read `account.verdict`, which is `allow`, `challenge` or `deny`:

```json
{
  "success": true,
  "account": {
    "verdict": "challenge",
    "suggest": "email_code",
    "methods": ["email_link", "email_code"],
    "reasons": [{ "id": "account_many_failures", "description": "Many failed logins on this account in the last day" }],
    "scores": { "account_takeover": 0.72, "account_abuse": 0.1, "bot": 0.08 }
  }
}
```

Act on the verdict only after the password check, and show the same error for a wrong password whatever the verdict says. If your login page behaves differently before the password check, an attacker can use it to learn which accounts exist.

Every field you can send and every field that comes back is in the [siteverify account fields](./account-siteverify.md).

## Login reports

After you check the password, tell capd how it went. Reports feed the failure counts that most checks rely on, and without them capd only sees attempts:

```js
const res = await fetch(`https://cap.example.com/${siteKey}/report`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    secret: process.env.CAP_SECRET,
    response: token,
    status: passwordOk ? "succeeded" : "failed",
    reason: passwordOk ? undefined : user ? "bad_password" : "unknown_account",
  }),
});
const { account } = await res.json();
```

Send `unknown_account` when the account doesn't exist and `bad_password` when it does, because capd counts logins to unknown accounts to spot credential stuffing, an attack that replays username and password pairs leaked from other sites.

A successful report answers with the same `account` object as siteverify, recalculated with the login result, and when the verdict is `challenge` with `suggest` set to `email_code`, it also carries `account.stepup` with a code to email. Signups, sign-in links, password changes and the other [events](./account-events.md) are reported the same way.

## Step-up codes

A step-up is an extra check you ask for when capd isn't sure the person is the account's owner. When the verdict is `challenge`, hold the session instead of signing the person in. If `suggest` is `email_code`, email `stepup.code` to the account's address with your own mailer, along with a link to your site that carries `stepup.link`, and keep `stepup.id` in the pending session.

When the person types the code back, check it with capd:

```js
const res = await fetch(`https://cap.example.com/${siteKey}/stepup/verify`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ secret: process.env.CAP_SECRET, id: stepupId, code: typed, account: { id: user.id } }),
});
const { success, error, attemptsLeft } = await res.json();
```

`success: true` means the code was right, and capd then trusts the browser and network that asked for the code. Otherwise `error` says why, such as `wrong_code` with `attemptsLeft`.

If `suggest` is `passkey`, `totp` or another factor your site runs itself, check it yourself and then call `/trust`. Links, SMS codes and `/trust` are under [step-up and trust](./account-stepup.md).

## User sync {#sync-your-users}

Until you sync your users, capd only knows the identifier someone typed, so it can't tell that `jane`, `jane@example.com` and user 8812 are the same person, and an attacker who spreads guesses across the username and the email splits the counts in two. It also only learns `lastActive`, `createdAt` and the account's factors when you send them with a login.

`POST /<site key>/accounts/sync` fixes both. It takes users in batches of up to 1,000, with the same secret as siteverify:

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
    ],
  }),
});
```

The answer counts what worked and lists what didn't, by position in your `accounts` array. `success` is `true` only when nothing failed:

```json
{ "success": false, "synced": 999, "deleted": 0, "failed": [{ "index": 3, "error": "invalid_avatar" }] }
```

The errors are `missing_id`, `unknown_factor`, `invalid_avatar` and `invalid_name`.

Run the sync once for your existing users, then call it for one user whenever they sign up, change their email, username or phone, add or remove a factor, or are deleted. To erase a deleted user from capd, send `{ "id": "8812", "deleted": true }` in `accounts`. For `lastActive`, a nightly batch is enough, and there's a ready script to [sync users on a schedule](./account-recipes.md#sync-users-on-a-schedule).

### Aliases

An alias is an email, username or phone that points at a synced account, and a login with any of a user's aliases counts against that one account. Only `id` is required, and capd matches it exactly as you send it, so `Bob` and `bob` are two users.

- When a sync sends any of `emails`, `usernames` or `phones`, every alias missing from it stops pointing at the account, so always send all three together. A sync without any of the three keeps the aliases.
- An email that already points at another account only moves to this one when the sync says `emailVerified: true`, so someone who signs up with another person's email can't take over that person's history.
- Write phones with `+` and the country code. Spaces, dashes, brackets and a national `0` after the country code don't matter.

### User display fields

capd hashes the `id`, emails, usernames and phones, and stores only `label`, `name` and `avatar` in readable form so the dashboard can show them wherever a user appears:

| Field | What it is | Limit |
| --- | --- | --- |
| `label` | Usually the email | 320 characters |
| `name` | The display name, shown above the label | 120 characters |
| `avatar` | An https URL to the user's picture. The dashboard loads it straight from your URL, so it has to work without a login | 512 characters |

Send `null` to clear `name` or `avatar`. Without a `label`, capd uses the account's first email, username or phone, and for an account that doesn't exist it keeps a masked label such as `j•••@example.com`, since what people type is sometimes a password in the wrong field.

Each of `emails`, `usernames` and `phones` takes up to 16 entries, and `factors` takes up to 8.

## Enforce mode {#go-live}

Watch the **Accounts** pages for a few days in observe mode, and when the verdicts capd would have given look right, turn on **Act on account checks** in **Project settings**, under **Accounts**. From then on capd answers with real verdicts and makes puzzles harder for attacking networks. The other switches are in the [account settings](./account-settings.md).

### Observe mode exceptions {#what-acts-in-observe-mode}

A sensitive change is a password, email, phone or two-factor change, an account recovery or a newly linked sign-in. Your own rules and the sensitive changes ticked under **Ask for proof on these changes** give real verdicts in observe mode, and all six are ticked by default.

Check that `proven` is `true` before you skip your own code check on a sensitive change, because capd also answers `allow` when account checks are off, and `allow` alone doesn't mean the browser proved anything.

## Dashboard pages

Each key has an **Accounts** section in the dashboard whose pages share one time range, the past 7 days by default. A user, device or IP counts as risky when its latest takeover or abuse score reaches the project's risky score, 70 by default.

| Page | What it shows |
| --- | --- |
| **Insights** | Credential stuffing logins, users who look taken over and suspicious signups, logins and signups against the previous period, site-wide attacks, top rules and signals, and the [**Account integration**](#let-a-coding-agent-do-it) card |
| **Clusters** | Groups of accounts that share a device, an IP, aliases of one mailbox or a signup burst. You can block, challenge, list or export a cluster's accounts, devices and IPs together |
| **Explore** | A search over account events, or every event with **All events**, with filters, charts, grouping and saved views |
| **Users** | Tables of users, devices and IPs with their scores, plus the review queue and lists. Tables export up to 5,000 rows as CSV |
| **Signals** | Every signal and reason with its weights, how often it fired and where. You can change its weights there. All of them are in [scores and signals](./account-signals.md) |
| Profiles | A user's scores and the events behind them, synced traits, devices, IPs, locations, trust, lists and events. Device and IP profiles list the users seen on them |

### Clusters

A cluster of 5 or more accounts with a score of 50 or more is marked as a likely ring, and its accounts get the `account_ring` signal.

### Review queue

**Review** lists the users that need a decision, one at a time: users whose latest score reaches the risky score, or who were asked for a code, and that nobody has decided on yet.

| Key | Action |
| --- | --- |
| B | Block |
| C | Ask for a code |
| S | Mark safe, until you undo it or for a time from 1 hour to 30 days |
| U | Undo the last decision |

### Event search

On the **Events** page, type `method:`, `factor:` or `action:` in the search bar to filter account events, such as `method:passkey`, `factor:totp`, `action:email_change` or `action:login:failed`.

### Agents and webhooks

To hand an investigation to an AI agent, connect it to the [MCP server](./options.md#resources-and-prompts). It has prompts for four jobs:

- `investigate_account` for one account
- `find_attack` for a site-wide attack
- `find_rings` for clusters of linked accounts
- `triage_review` for the review queue

The agent proposes what to block or mark and waits for you before it changes anything.

To hear about failed logins, code requests or attacks in Slack, Discord or your own endpoint, add a project webhook with one of the [account conditions](./webhooks.md#project-webhook-conditions). Every route behind these pages is in the [account API](./account-api.md).
