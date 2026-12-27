# Account login example

A small Bun and React site that uses every part of capd's [account checks](../../docs/guide/capd/accounts.md): the widget in the login form, siteverify with `account`, `/report`, step-up with an authenticator app, an email code or link and an SMS code, `/trust`, signup with `verify_email`, magic links, a password change and the profile sync.

The server is `server.ts`, a `Bun.serve` with plain routes and in-memory users. The page is `app.tsx`, which Bun bundles through the HTML import in `index.html`. Emails and text messages go to the server console instead of a real mailer.

## Run it

You need a capd with Valkey or Redis, such as `docker compose up` in `capd/`, which listens on port 3000.

1. In the capd dashboard, create a site key and turn on **Account protection** in **Project settings**. To see step-up screens, turn on **Act on account checks** on its **Accounts** tab too, since observe mode always answers `allow`.
2. Install and start the example:

```sh
bun install
CAP_ENDPOINT=http://localhost:3000 CAP_SITE_KEY=<site key> CAP_SECRET=<secret> bun dev
```

3. Open http://localhost:3001.

The server prints two accounts on startup, `alice@example.com` and `bob@example.com`, both with the password `password123`. Alice has an authenticator app, email and a phone, and the server prints her `otpauth://` URI so you can add it to an authenticator app. Bob only has email.

`PORT` changes the example's port. `bun run check` type-checks the code and `bun run build` bundles it into `dist/`.

## Try each flow

- **Step-up:** sign in as Alice with a wrong password 10 times, then with the right one. Cap answers `challenge`, and the page offers Alice's methods in Cap's order: the authenticator app, then email, then a text message. The email code and its link show in the server console. Open the link in the same browser to finish signing in.
- **Signup:** create an account. When Cap answers `challenge` with `verify_email`, the server holds the account and prints a confirmation link.
- **Magic link:** ask for a link 5 times in an hour for the same address. From then on Cap holds the request, and the page tells you to use the link you already have.
- **Password change:** sign in and change the password from a browser that hasn't passed a code yet. Cap asks for proof with `sensitive_unproven`, and the change waits until you pass a step-up.

Open the project's **Accounts** pages afterwards to see what capd recorded. The **Account integration** card on **Insights** shows which parts of the integration capd has seen.

## Widget version

The example installs the widget from `widget/src` in this repository. To run it anywhere else, replace the `cap-widget` entry in `package.json` with a published version.
