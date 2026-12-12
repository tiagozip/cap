---
description: "Copy-paste recipes for capd account checks: password logins in React, Next.js and Express, passkeys, OAuth, magic links, SMS with Twilio, TOTP, sensitive changes, recovery and a user sync cron."
---

# Account recipes

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

These recipes show the Cap calls for common login flows, with as little framework code around them as possible. Each field is described in [siteverify account fields](./account-siteverify.md), and a complete app you can run is in [`examples/account-login`](https://github.com/tiagozip/cap/tree/main/examples/account-login) in the repository.

| Flow | `event` | `method` | Also send |
| --- | --- | --- | --- |
| [Password login](#password-login) | `login` | `password` | `reason` on failed reports |
| [Passkeys](#passkeys) | `login` | `passkey` | |
| [OAuth and OIDC](#oauth-and-oidc) | `login` | `oauth` or `sso` | `provider`, and `amr` on the report |
| [Magic links](#magic-links) | `magic_link_request` | `magic_link` | |
| [SMS codes](#sms-codes-with-twilio) | `otp_request` | `sms_otp` | `phone` |
| [TOTP](#totp) | `login` | `password` | `factor: "totp"` on `/trust` |
| [Sensitive changes](#sensitive-changes) | `email_change` and the other changes | | `device` |
| [Recovery](#recovery) | `recovery` | | |
| [User sync](#sync-users-on-a-schedule) | | | `accounts` on `/accounts/sync` |

Every server recipe uses a small `cap()` helper that posts to capd with your secret, and `profileOf()`, which adds the existing user's fields to `account`. `db`, `sendEmail`, `createSession` and the other lowercase helpers stand for your own code.

::: details The `cap()` and `profileOf()` helpers

```js
const cap = (path, body) =>
  fetch(`${process.env.CAP_ENDPOINT}/${process.env.CAP_SITE_KEY}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: process.env.CAP_SECRET, ...body }),
  }).then((r) => r.json());

const profileOf = (user) =>
  user && {
    id: user.id,
    lastActive: user.lastActive,
    createdAt: user.createdAt,
    factors: user.factors,
  };
```

:::

## Password login

The form gets a token from [`solve()`](./accounts.md#add-the-widget). The server checks the token, then the password, then reports the result, and acts on the verdict only after the password check.

::: code-group

```jsx [React]
import "cap-widget";
import { useRef } from "react";

export function LoginForm({ onChallenge, onSignedIn, onError }) {
  const widget = useRef(null);

  const onSubmit = async (e) => {
    e.preventDefault();
    const { email, password } = Object.fromEntries(new FormData(e.currentTarget));
    const { token } = await widget.current.solve();
    widget.current.reset();
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, token }),
    }).then((r) => r.json());
    if (res.error) return onError(res.error);
    if (res.challenge) return onChallenge(res.challenge);
    onSignedIn();
  };

  return (
    <form onSubmit={onSubmit}>
      <input name="email" type="email" autoComplete="username" required />
      <input name="password" type="password" autoComplete="current-password" required />
      <cap-widget ref={widget} data-cap-api-endpoint="https://cap.example.com/<site key>/" />
      <button type="submit">Sign in</button>
    </form>
  );
}
```

```js [Next.js]
export async function POST(request) {
  const { email, password, token } = await request.json();
  const user = await db.users.findByEmail(email);
  const sv = await cap("siteverify", {
    response: token,
    account: { identifier: email, event: "login", method: "password", ...profileOf(user) },
  });
  if (!sv.success) return Response.json({ error: "Captcha failed" }, { status: 400 });

  const ok = user && (await checkPassword(user, password));
  const report = await cap("report", {
    response: token,
    status: ok ? "succeeded" : "failed",
    ...(!ok && { reason: user ? "bad_password" : "unknown_account" }),
  });
  const account = report.account ?? sv.account;
  if (!ok || account?.verdict === "deny")
    return Response.json({ error: "Wrong email or password" }, { status: 401 });

  if (account?.verdict === "challenge") {
    const { stepup } = account;
    if (stepup?.channel === "email")
      await sendEmail(user.email, `Your code is ${stepup.code}: https://shop.example/verify?t=${stepup.link}`);
    if (stepup?.channel === "sms") await sendSms(user.phone, `Your code is ${stepup.code}`);
    const pendingId = await db.pending.create({ userId: user.id, token, stepupId: stepup?.id });
    return Response.json({ challenge: { id: pendingId, methods: account.methods } });
  }

  await createSession(user);
  return Response.json({ ok: true });
}
```

```js [Express]
app.post("/login", async (req, res) => {
  const { email, password, token } = req.body;
  const user = await db.users.findByEmail(email);
  const sv = await cap("siteverify", {
    response: token,
    account: { identifier: email, event: "login", method: "password", ...profileOf(user) },
  });
  if (!sv.success) return res.status(400).json({ error: "Captcha failed" });

  const ok = user && (await checkPassword(user, password));
  const report = await cap("report", {
    response: token,
    status: ok ? "succeeded" : "failed",
    ...(!ok && { reason: user ? "bad_password" : "unknown_account" }),
  });
  const account = report.account ?? sv.account;
  if (!ok || account?.verdict === "deny") return res.status(401).json({ error: "Wrong email or password" });
  if (account?.verdict === "challenge") return startStepup(req, res, account);
  await createSession(req, user);
  res.json({ ok: true });
});
```

:::

- A failed report answers without `account`, so the handler falls back to siteverify's verdict.
- When `account.stepupError` is set instead of `stepup`, capd refused to make another code, so tell the person to use the one they already have.
- `startStepup` in the Express version sends `account.stepup` the same way as the Next.js handler.
- React 19 and later pass `ref` and events to the custom element.

### Step-up verification

A step-up is the extra code capd asks for when it answers `challenge`. This route checks the code the person typed, and for factors you run yourself, such as [TOTP](#totp), you check the code yourself and call `/trust` instead.

```js
export async function POST(request) {
  const { id, code } = await request.json();
  const pending = await db.pending.find(id);
  if (!pending) return Response.json({ error: "Start again" }, { status: 404 });
  const res = await cap("stepup/verify", { id: pending.stepupId, code, account: { id: pending.userId } });
  if (!res.success) return Response.json({ error: res.error, attemptsLeft: res.attemptsLeft }, { status: 401 });
  await db.pending.delete(id);
  await createSession(await db.users.find(pending.userId));
  return Response.json({ ok: true });
}
```

The emailed link lands on your `/verify` page with the link token in `t`:

| Browser state | What to do |
| --- | --- |
| Has a pending login | Send `{ link, id: pending.stepupId }` to `/stepup/verify` |
| Has no pending login | Ask the person to type the code in the tab where they started |

The errors are the same as for a typed code, and a link only passes in the [browser that asked for it](./account-stepup.md#check-the-code-or-link).

## Passkeys

Send the widget's token with the email and `method: "passkey"`. A successful passkey report proves the owner, so capd trusts the browser and network.

::: code-group

```js [Browser]
import { startAuthentication } from "@simplewebauthn/browser";

const { token } = await widget.solve();
const optionsJSON = await post("/passkey/options", { email });
const assertion = await startAuthentication({ optionsJSON });
await post("/passkey/verify", { email, token, assertion });
```

```js [Server]
import { verifyAuthenticationResponse } from "@simplewebauthn/server";

app.post("/passkey/verify", async (req, res) => {
  const { email, token, assertion } = req.body;
  const user = await db.users.findByEmail(email);
  const sv = await cap("siteverify", {
    response: token,
    account: { identifier: email, event: "login", method: "passkey", ...profileOf(user) },
  });
  if (!sv.success) return res.status(400).json({ error: "Captcha failed" });

  const passkey = user && (await db.passkeys.find(user.id, assertion.id));
  const { verified } = passkey
    ? await verifyAuthenticationResponse({ response: assertion, credential: passkey, ...webauthnExpectations(req) })
    : { verified: false };

  await cap("report", {
    response: token,
    status: verified ? "succeeded" : "failed",
    ...(!verified && { reason: user ? "mfa_failed" : "unknown_account" }),
  });
  if (!verified) return res.status(401).json({ error: "That passkey didn't work" });
  await createSession(req, user);
  res.json({ ok: true });
});
```

:::

When a password login gets `challenge` with `passkey` first in `methods`, run the same passkey check as the second step and report it with `factor: "passkey"`, or call `/trust` with `factor: "passkey"`.

## OAuth and OIDC

Solve the widget before the redirect and keep the token in a short-lived cookie. In the callback, send siteverify the provider's email with `method: "oauth"` and `provider`, then report with the ID token's `amr` claim, which lists the ways the provider authenticated the user.

::: code-group

```js [openid-client]
import * as client from "openid-client";

app.get("/auth/callback", async (req, res) => {
  const tokens = await client.authorizationCodeGrant(config, new URL(req.url, "https://shop.example"), {
    pkceCodeVerifier: req.session.verifier,
    expectedState: req.session.state,
  });
  const claims = tokens.claims();
  const user = await db.users.findByEmail(claims.email);
  const token = req.cookies.cap_token;

  const sv = await cap("siteverify", {
    response: token,
    account: { identifier: claims.email, event: "login", method: "oauth", provider: "google", ...profileOf(user) },
  });
  const report = await cap("report", {
    response: token,
    status: user ? "succeeded" : "failed",
    ...(!user && { reason: "unknown_account" }),
    ...(claims.amr && { amr: claims.amr }),
  });
  const account = report.account ?? sv.account;
  if (account?.verdict === "challenge") return startStepup(req, res, account);
  if (user) await createSession(req, user);
  res.redirect("/");
});
```

```js [Auth.js]
import { decodeJwt } from "jose";
import { cookies } from "next/headers";

export const { handlers, auth } = NextAuth({
  providers: [Google],
  callbacks: {
    async signIn({ account, profile }) {
      const token = (await cookies()).get("cap_token")?.value;
      const user = await db.users.findByEmail(profile.email);
      const sv = await cap("siteverify", {
        response: token,
        account: { identifier: profile.email, event: "login", method: "oauth", provider: account.provider, ...profileOf(user) },
      });
      const amr = account.id_token ? decodeJwt(account.id_token).amr : undefined;
      const report = await cap("report", { response: token, status: "succeeded", ...(amr && { amr }) });
      const risk = report.account ?? sv.account;
      if (risk?.verdict === "deny") return false;
      if (risk?.verdict === "challenge") {
        const pending = await db.pending.create({ userId: user?.id, token, stepupId: risk.stepup?.id });
        (await cookies()).set("pending", pending, { httpOnly: true });
        return "/stepup";
      }
      return true;
    },
  },
});
```

:::

- An `amr` with a second factor, such as `mfa` or `hwk`, proves the owner, while one with only `pwd` proves nothing.
- Use `method: "sso"` for a company identity provider such as Okta, with its short name as `provider`.
- In Auth.js, returning `false` from `signIn` stops the sign-in.

## Magic links

Call siteverify with `magic_link_request` before you email anything. When capd answers `challenge`, the request is [held](./account-events.md#sign-in-codes) and you send nothing.

```js
app.post("/magic", async (req, res) => {
  const { email, token } = req.body;
  const user = await db.users.findByEmail(email);
  const sv = await cap("siteverify", {
    response: token,
    account: { identifier: email, event: "magic_link_request", method: "magic_link", ...profileOf(user) },
  });
  if (!sv.success) return res.status(400).json({ error: "Captcha failed" });
  if (sv.account?.verdict === "challenge") return res.json({ held: true, methods: sv.account.methods });
  if (user) await sendEmail(user.email, `Sign in: https://shop.example/magic?t=${await db.magicLinks.create(user.id)}`);
  res.json({ sent: true });
});
```

## SMS codes with Twilio

Check the request with `otp_request`, then let capd make the code and use Twilio only to deliver it.

```js
import twilio from "twilio";

const sms = twilio(process.env.TWILIO_SID, process.env.TWILIO_TOKEN);

app.post("/sms/send", async (req, res) => {
  const { phone, token } = req.body;
  const user = await db.users.findByPhone(phone);
  const sv = await cap("siteverify", {
    response: token,
    account: { identifier: phone, event: "otp_request", method: "sms_otp", phone, ...profileOf(user) },
  });
  if (!sv.success) return res.status(400).json({ error: "Captcha failed" });
  if (sv.account?.verdict === "challenge") return res.status(429).json({ error: "Use the code we already sent, or sign in with email" });
  if (!user) return res.json({ sent: true });

  const code = await cap("stepup", { response: token, channel: "sms", phone });
  if (!code.success) return res.status(429).json({ error: "Sign in with email instead" });
  await sms.messages.create({ to: phone, from: process.env.TWILIO_FROM, body: `Your code is ${code.stepup.code}` });
  req.session.stepupId = code.stepup.id;
  req.session.userId = user.id;
  res.json({ sent: true });
});
```

- Check the code with `cap("stepup/verify", { id: req.session.stepupId, code, account: { id: req.session.userId } })`.
- `/stepup` refuses with `sms_toll_fraud` or `too_many_codes` and status 429 when the IP, the network or the account asks for too many texts, so offer an email code or another factor instead of a retry.
- When a password login gets `challenge` with `sms_code`, the report already carries the code in `account.stepup`, so call `/stepup` only when the person asks for a new one, within 15 minutes of siteverify.

## TOTP

TOTP is the rotating code from an authenticator app. When the account has one, capd lists `totp` before email and SMS and makes no code of its own, so check the code yourself and then call `/trust` with the login's token.

```js
import * as OTPAuth from "otpauth";

app.post("/stepup/totp", async (req, res) => {
  const pending = await db.pending.find(req.body.id);
  const user = await db.users.find(pending.userId);
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(user.totpSecret) });
  if (totp.validate({ token: req.body.code, window: 1 }) === null) {
    await cap("report", { response: pending.token, status: "failed", reason: "mfa_failed" });
    return res.status(401).json({ error: "Wrong code" });
  }
  await cap("trust", { response: pending.token, factor: "totp" });
  await createSession(req, user);
  res.json({ ok: true });
});
```

- `/trust` only works within 15 minutes of siteverify.
- If your login asks for TOTP before it reports, skip `/trust` and add `factor: "totp"` to the successful report instead.

## Sensitive changes

A sensitive change is an edit to the account's email, password, phone, second factor or linked logins. Put the widget on the form, send the change as its event with the signed-in user's email, and skip the code only when the answer has `proven: true`.

```js
app.post("/settings/email", requireSession, async (req, res) => {
  const { user } = req;
  const account = { identifier: user.email, event: "email_change", ...profileOf(user) };
  const sv = await cap("siteverify", { response: req.body.token, account });
  if (!sv.success) return res.status(400).json({ error: "Captcha failed" });
  const { verdict, proven, stepup, methods } = sv.account ?? {};
  if (verdict === "deny") return res.status(403).json({ error: "You can't change this right now" });
  if (!proven) {
    const code = stepup ?? (await cap("stepup", { response: req.body.token, account })).stepup;
    if (code) await sendEmail(user.email, `Your code is ${code.code}`);
    req.session.change = { email: req.body.email, token: req.body.token, stepupId: code?.id };
    return res.json({ challenge: { methods: methods ?? ["email_code"] } });
  }
  await db.users.update(user.id, { email: req.body.email });
  res.json({ ok: true });
});
```

- For `email_change`, send the code to the old address.
- `password_change`, `phone_change`, `mfa_change` and `oauth_link` work the same way.
- After the change, [sync that user](#sync-users-on-a-schedule) so capd knows the new email or factors.

## Recovery

`recovery` is a sensitive event for a person who can't sign in, so siteverify gets the email they type, and you email them the code that comes back.

```js
app.post("/recover", async (req, res) => {
  const { email, token } = req.body;
  const user = await db.users.findByEmail(email);
  const account = { identifier: email, event: "recovery", ...profileOf(user) };
  const sv = await cap("siteverify", { response: token, account });
  if (!sv.success) return res.status(400).json({ error: "Captcha failed" });
  const { verdict, proven, stepup } = sv.account ?? {};
  if (verdict === "deny") return res.status(403).json({ error: "You can't recover this account right now" });
  const code = user && !proven ? (stepup ?? (await cap("stepup", { response: token, account })).stepup) : null;
  if (code) await sendEmail(user.email, `Your recovery code is ${code.code}`);
  req.session.recovery = { userId: user?.id, token, stepupId: code?.id, allowed: proven === true };
  res.json({ next: "code" });
});
```

Let the person reset their password or second factor once `/stepup/verify` accepts the code, with `account` passed too, or when `proven` was `true`. Check `proven`, not `verdict`, because capd answers `allow` without proof in these cases:

- account checks are off
- `recovery` isn't ticked in **Ask for proof on these changes**
- **Let a trusted network prove a sensitive change** is on and the request comes from a trusted network

A forgotten password form works like a login with `event: "password_reset"`.

## Scheduled user sync {#sync-users-on-a-schedule}

A user sync copies your user table into capd so its checks know each account's emails, factors and activity. Run this script once as a backfill and then nightly from cron. Each run sends the users that changed since the last run in batches of 1,000 and erases deleted users from capd.

::: code-group

```js [sync-cap.js]
import { sql } from "bun";

const since = (await Bun.file("last-sync.txt").text().catch(() => "1970-01-01")).trim();
const started = new Date().toISOString();
let after = "";

while (true) {
  const rows = await sql`
    select id, email, username, phone, display_name, avatar_url, last_active, created_at, factors, email_verified, deleted_at
    from users where updated_at >= ${since} and id > ${after}
    order by id limit 1000`;
  if (!rows.length) break;
  const res = await cap("accounts/sync", {
    accounts: rows.map((u) =>
      u.deleted_at
        ? { id: u.id, deleted: true }
        : {
            id: u.id,
            emails: [u.email],
            usernames: u.username ? [u.username] : [],
            phones: u.phone ? [u.phone] : [],
            label: u.email,
            name: u.display_name,
            avatar: u.avatar_url,
            lastActive: u.last_active,
            createdAt: u.created_at,
            factors: u.factors,
            emailVerified: u.email_verified,
          },
    ),
  });
  console.log(`synced ${res.synced}, deleted ${res.deleted}`, res.failed ?? "");
  after = rows.at(-1).id;
}

await Bun.write("last-sync.txt", started);
```

```sh [crontab]
0 3 * * * cd /srv/shop && bun sync-cap.js >> /var/log/sync-cap.log 2>&1
```

:::

Call the same `accounts/sync` with one user when they sign up, change their email, username or phone, or add or remove a factor.
