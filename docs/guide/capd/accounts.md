---
description: "Protect logins and signups with capd account checks: the widget, siteverify with an account, login reports, email codes, signups, testing and going live."
---

# Accounts

::: warning Beta feature
Account protection is an experimental beta. It's off for every project until you turn on **Account protection** in the project's settings, and its fields, signals and API may change between releases.
:::

Account checks let capd watch logins, signups and password resets per account. When an attack hits your logins, capd makes the puzzle harder for the networks the attack comes from, and when one account is under attack it tells your server to ask for an email code. capd never locks an account, so an attacker who targets someone can't shut the owner out, and you can make any check stricter with [rules](./account-rules.md).

<DocShot src="/shots/accounts-overview" alt="The Accounts insights page with a credential stuffing attack on logins" />

<span id="integration-overview"></span>

A protected login goes through capd up to three times:

1. **siteverify** takes the widget's token and the account, and answers with a verdict.
2. **`/report`** takes the result of your password check. If capd wants more proof, the answer has a one-time code for you to email.
3. **`/stepup/verify`** checks the code the person types back.

capd never sees passwords. It counts accounts by a keyed hash of the email or username, and the only readable details it keeps are the ones you send for the dashboard, such as a label and a name.

## Before you start

You need a [running capd](../index.md) with Valkey or Redis, since the Workers build doesn't support account checks yet, and a form that already has the widget and checks its token.

1. In **Project settings**, turn on **Account protection** under **Project**. The project starts in observe mode, where capd records what the built-in checks would have done and answers `allow`, so nobody notices while you build.
2. If capd is behind a proxy, set the [client IP header](./options.md#client-ips-behind-a-proxy). Otherwise every visitor seems to come from the proxy's address.

### Coding agent setup {#let-a-coding-agent-do-it}

The **Insights** page under **Accounts** has an **Account integration** card with a prompt written for your key. Paste it into Claude Code, Codex or another coding agent, and the agent adds the steps below, adds [panels](./account-panels.md) for your site's own content and checks that capd receives its events.

## Widget setup {#add-the-widget}

Send the widget's token along with the login request:

```js
const widget = document.querySelector("cap-widget");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { token } = await widget.solve();
  await login({ email: emailInput.value, password: passwordInput.value, token });
  widget.reset();
});
```

siteverify consumes the token, so reset the widget after each attempt. A plain HTML form needs none of this code, because the widget puts the token in a hidden `cap-token` field.

## Login route {#check-the-token-with-the-account}

<span id="login-reports"></span>

These steps use Express. The same calls for Next.js and for passkeys, OAuth and SMS are in the [recipes](./account-recipes.md). Start with a helper that posts to capd with your secret:

```js
const cap = async (path, body) => {
  const res = await fetch(`https://cap.example.com/${process.env.CAP_SITE_KEY}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: process.env.CAP_SECRET, ...body }),
  });
  return res.json();
};
```

The login route calls siteverify, checks the password, reports the result and only then acts on the verdict:

```js
app.post("/login", async (req, res) => {
  const { email, password, token } = req.body;
  const user = await db.users.findByEmail(email);

  const check = await cap("siteverify", {
    response: token,
    remoteip: req.ip,
    account: {
      identifier: email,
      event: "login",
      ...(user && { id: user.id, lastActive: user.lastActive, createdAt: user.createdAt }),
    },
  });
  if (!check.success) return res.status(400).json({ error: "Captcha failed" });

  const passwordOk = user && (await checkPassword(user, password));
  const report = await cap("report", {
    response: token,
    status: passwordOk ? "succeeded" : "failed",
    reason: passwordOk ? undefined : user ? "bad_password" : "unknown_account",
  });

  const account = report.account ?? check.account;
  if (!passwordOk || account.verdict === "deny")
    return res.status(401).json({ error: "Wrong email or password" });
  if (account.verdict === "challenge") return askForCode(req, res, user, account);

  await createSession(req, user);
  res.json({ ok: true });
});
```

- `identifier` is what the person typed. Leave out `id`, `lastActive` and `createdAt` when the account doesn't exist.
- `lastActive` is when the user last did anything while signed in. It lets capd notice an account that wakes up after months in a new country.
- `remoteip` is the IP that sent the login to your server. Without it, capd only knows the IP that solved the puzzle and can't notice an attacker who solves in one place and logs in from another. In Express, `req.ip` needs the `trust proxy` setting behind a proxy.
- Report every attempt, with `unknown_account` when the account doesn't exist. capd counts those to spot credential stuffing, an attack that replays username and password pairs leaked from other sites.
- Show the same error for a wrong password whatever the verdict says. A page that behaves differently before the password check tells an attacker which accounts exist.

## Step-up codes

A step-up is the extra proof you ask for when capd answers `challenge`. The report's answer already has a code, so email it with your own mailer and hold the session until it comes back:

```js
async function askForCode(req, res, user, account) {
  const { stepup } = account;
  if (stepup) await sendEmail(user.email, `Your code is ${stepup.code}`);
  req.session.pending = {
    userId: user.id,
    stepupId: stepup?.id ?? req.session.pending?.stepupId,
  };
  res.json({ needsCode: true });
}

app.post("/login/code", async (req, res) => {
  const { pending } = req.session;
  if (!pending) return res.status(400).json({ error: "Sign in again" });

  const { success, error, attemptsLeft } = await cap("stepup/verify", {
    id: pending.stepupId,
    code: req.body.code,
    account: { id: pending.userId },
  });
  if (!success) return res.status(401).json({ error, attemptsLeft });

  delete req.session.pending;
  await createSession(req, await db.users.find(pending.userId));
  res.json({ ok: true });
});
```

When there's no `stepup`, capd has already made several codes for the account and `stepupError` is `too_many_codes`, so the person has to use the last one they got.

If your users have passkeys, an authenticator app or SMS, send their `factors` in `account`, and capd [suggests the strongest one](./account-stepup.md#which-methods-capd-offers) instead of an email code.

If your server already sets a secret "remember this device" cookie, send its value as [`device`](./account-siteverify.md#device-ids). Once a person passes a code, capd trusts that browser. Without `device`, capd can't trust any browser, so the owner of an account under attack gets asked for a code at every login until the attack's failures are a day old.

## Signups

A signup uses the same two calls. Here `challenge` means you should confirm the email address before the account can do anything that costs you:

```js
app.post("/signup", async (req, res) => {
  const { email, password, token } = req.body;
  const check = await cap("siteverify", {
    response: token,
    remoteip: req.ip,
    account: { identifier: email, event: "signup" },
  });
  if (!check.success) return res.status(400).json({ error: "Captcha failed" });
  if (check.account.verdict === "deny")
    return res.status(403).json({ error: "We can't create this account" });

  const user = await createUser({ email, password });
  const report = await cap("report", { response: token, status: "succeeded" });
  await syncUser(user);

  const { verdict } = report.account ?? check.account;
  if (verdict === "challenge") {
    await sendConfirmationEmail(user);
    return res.json({ confirmEmail: true });
  }
  await createSession(req, user);
  res.json({ ok: true });
});
```

## User sync {#sync-your-users}

<span id="aliases"></span><span id="user-display-fields"></span>

A user sync tells capd which emails, usernames and phones belong to each of your users. Without it, capd can't tell that `jane` and `jane@example.com` are the same person, and an attacker who guesses against both splits the counts in two. This is the `syncUser` from the signup route:

```js
const syncUser = (user) =>
  cap("accounts/sync", {
    accounts: [
      {
        id: user.id,
        emails: [user.email],
        usernames: user.username ? [user.username] : [],
        phones: user.phone ? [user.phone] : [],
        label: user.email,
        createdAt: user.createdAt,
      },
    ],
  });
```

Call it whenever a user signs up, changes their email, username or phone, or adds or removes a factor, and send `{ id, deleted: true }` when a user is deleted. For the users you already have, run the [sync script](./account-recipes.md#sync-users-on-a-schedule) once, which sends up to 1,000 at a time. The names and pictures the dashboard can show, and how capd treats an email that two accounts claim, are under [syncing users](./feeds-and-syncing.md#user-sync).

## Test the login

Sign in once with the right password, once with a wrong one and once with an email that has no account. The **Account integration** card on **Insights** then shows which calls arrived and how to fix the ones that didn't.

To see a code request, use a test project with the protection mode set to **Act** under **Accounts > Protection**, enter a wrong password 10 times, then the right one. In observe mode the same login gets this answer, where `wouldBe` is the verdict capd held back:

```json
{
  "success": true,
  "account": {
    "verdict": "allow",
    "mode": "observe",
    "wouldBe": "challenge",
    "wouldSuggest": "email_code",
    "reasons": [{ "id": "account_many_failures", "description": "Many failed logins on this account in the last day" }]
  }
}
```

Test with an address on a real mail domain. `example.com` accepts no mail, so a signup with it reaches the abuse threshold. 20 or more wrong passwords within 5 minutes can also make capd treat your test as an attack on the site.

## Enforce mode {#go-live}

Watch the **Accounts** pages for a few days, and when the verdicts capd would have given look right, set the protection mode to **Act** under **Accounts > Protection**. From then on capd answers with real verdicts and makes puzzles harder for attacking networks.

### Observe mode exceptions {#what-acts-in-observe-mode}

Two things give real verdicts even in observe mode:

- your own rules, including the ones behind the project's block and challenge lists
- the sensitive changes ticked under **Ask for proof on these changes**, which are all ticked by default. They are a password, email, phone or two-factor change, an account recovery and a newly linked sign-in

## Other forms and login methods

Each of these is one more `event` or `method` on the same calls:

| To protect | Start from |
| --- | --- |
| Email, password, phone and two-factor changes | [Sensitive changes](./account-recipes.md#sensitive-changes) |
| Forgotten passwords and account recovery | [Recovery](./account-recipes.md#recovery) |
| Sign-in links | [Magic links](./account-recipes.md#magic-links) |
| Texted codes | [SMS codes with Twilio](./account-recipes.md#sms-codes-with-twilio) |
| Passkeys | [Passkeys](./account-recipes.md#passkeys) |
| Google, GitHub, Okta and other providers | [OAuth and OIDC](./account-recipes.md#oauth-and-oidc) |

## Server endpoints

Your server calls these with the site key's secret, as JSON `POST` requests. Each IP can make 1,000 requests every 10 seconds to the ones under `/<site key>`, apart from siteverify, which has no limit, and `/sync`, which has [its own](./feeds-and-syncing.md#limits).

| Endpoint | What it does |
| --- | --- |
| [`/siteverify`](./account-siteverify.md) | Checks a token and an account event. `/<site key>/siteverify` is the same |
| [`/<site key>/report`](./account-events.md#reports) | Takes the result of a login, signup or challenge |
| [`/<site key>/stepup`](./account-stepup.md#send-an-email-code-or-link) | Makes an email or SMS code |
| [`/<site key>/stepup/verify`](./account-stepup.md#check-the-code-or-link) | Checks a code or link |
| [`/<site key>/trust`](./account-stepup.md#trust-after-your-own-second-factor) | Trusts the browser and network after your own second factor |
| [`/<site key>/accounts/sync`](./feeds-and-syncing.md#user-sync) | Syncs your users |
| [`/<site key>/sync`](./feeds-and-syncing.md#sync-api) | Blocks, challenges or allows users, devices and IPs |
| [`/<site key>/privacy/export`, `/privacy/delete`](./account-settings.md#data-requests) | Exports or erases an account |

<span id="dashboard-pages"></span><span id="clusters"></span><span id="review-queue"></span><span id="event-search"></span><span id="agents-and-webhooks"></span>

The dashboard's own [account pages](./account-dashboard.md) cover risky users, linked accounts and the review queue, and scripts can reach the same data through the [account API](./account-api.md).
