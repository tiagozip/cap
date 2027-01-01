---
description: "Give people their own capd dashboard users with per-project roles, passwords, passkeys, two-factor codes, Google, GitHub or OpenID Connect sign-in, and email links or codes."
---

# Users and sign-in

A new capd server has one login, the admin key. If other people use your dashboard, you can give each of them a user with their own sign-in and choose which projects they reach and what they can change there.

## Ways to sign in

Under **Instance settings > Users**, toggle whichever sign-in methods you want: **Admin key**, **Password**, **Passkey**, **Email link or code**, OAuth providers, or a [sign-in proxy](./options.md#proxy-sign-in).

While only **Admin key** is on, the sign-in page asks for your `ADMIN_KEY`. As soon as you turn on any user sign-in method, the sign-in page switches to those methods and you can select **Log in with admin key** on the same page. The audit log records each use. Once your own user works, you can switch **Admin key** off. Turn off all user methods to go back to the admin key screen, or use **Sign out all users** in the Users menu to end active user sessions. Keep `ADMIN_KEY` in your configuration either way, since capd encrypts its stored secrets with it.

## Your account

Click your name in the sidebar, then choose **Account > Update profile**. You can change your display name, email address or photo here.

If you signed in at least 15 minutes ago, Cap asks for your current password before you change your email. If you have no password, sign out and back in first. To change your address, click **Send code**. Enter the eight digits from the new inbox in the same browser and click **Confirm and save**. The code expires in 10 minutes. **Resend code** replaces the previous code. Until you confirm, you still sign in with your old address. Cap cancels outstanding sign-in and reset links when the change takes effect.

An instance admin needs to [set up email](#email) before users can change their own address. Instance admins can still correct another user's address in **Users** without an email sender.

To add a photo, choose a PNG, JPEG or WebP up to 5 MB and click **Save changes**. Your browser crops the center to a 96 by 96 pixel square before uploading it. People who can see you in the Users list can see your photo. Choose **Remove** and save to show your initials again.

You can also update your password, add or rename passkeys, and connect or disconnect Google, GitHub and OpenID Connect accounts here. Connecting one works even if it uses a different email address than your Cap user. Changing your password signs out your other browsers. If you use passkeys or connect an account, open the dashboard at the address configured under **Email**.

**Email me about new browsers** under **Signed-in browsers** sends you an email the first time a browser, operating system and country you haven't used before signs in to your user. It needs [email](#email).

## Two-factor codes {#two-factor}

With two-factor codes on, capd asks for a 6-digit code from an authenticator app or an email after your password, email link or code, Google, GitHub or OpenID Connect account, or sign-in proxy. It doesn't ask after a passkey, because your device already checks your fingerprint, face or PIN. If you want a code there too, turn on **Ask after a passkey too** under **Account > Two-factor codes**.

Under **Account > Two-factor codes**, switch on **Authenticator app**, scan the QR code with your app and enter the code it shows. For codes by email, switch on **Email** and enter the code capd sends you, which needs [email](#email) on the server. You can use both and pick one each time you sign in. When you turn on the first one, capd gives you 10 recovery codes. Each one signs you in once without the app or the email, and capd can't show them again, so save them somewhere other than your phone. **Make new codes** replaces the whole set.

An emailed code works once, for 10 minutes, and only in the sign-in that asked for it. If you signed in with an email link or code, capd doesn't send a second code to the same inbox. It asks for your app, or signs you in if email is your only second step.

If you sign in with the admin key, you can set up codes for it too, next to **Admin key** under **Instance settings > Users**.

If someone loses their app or inbox and their recovery codes, another instance admin can choose **Turn off two-factor codes** in their menu under **Users**. Resetting their sign-in isn't enough, because the reset link also asks for a code from the app. It doesn't if they only get codes by email. The admin key can do it too. If the admin key's own codes are lost, [delete them on the server](#recovery).

To make everyone use them, turn on **Require two-factor codes** under **Instance settings > Users**. Only an authenticator app counts, since codes by email are no help once someone else can read the inbox. A user without one then sees only the setup page until they add it, unless they signed in with a passkey. Set up your own codes first, since capd won't turn the rule on without them. API keys, connected apps and the admin key keep working.

After 10 tries in 15 minutes, capd stops taking 6-digit codes for that user until the 15 minutes are over. Recovery codes still work.

## Signed-in browsers

Open **Account > Signed-in browsers** to see where you're signed in. **Sign out other browsers** ends only your other sessions, even if you're an instance admin.

Instance admins can choose **View sessions** in a user's menu under **Instance settings > Users** to see where that user is signed in. **View all sessions**, in the menu next to **Invite to Cap**, also lists admin key and proxy sessions. **Sign out** on a row ends just that session, while **Sign out everywhere** in a user's menu ends all of theirs.

**Stay signed in for** under **Instance settings > Users** sets how long a new session lasts, 30 days by default. Sessions that already exist keep their end date.

## Sign-in history

**Instance settings > Audit log** records each sign-in, sign-out and failed attempt, along with changes to the server. Open a row to see the IP address, location, network and browser it came from, and why an attempt failed. Choose **Failed sign-ins** to see only those.

capd keeps the log for 90 days by default. Instance admins can pick another time next to the date range, from a day to forever, and capd then deletes older entries everywhere, project audit logs included. Each log also stops at 100,000 entries, or 10,000 for failed attempts. Only instance admins can see it. In a project's own audit log, other users see who made a change but not their IP address.

## User pages

Click someone under **Instance settings > Users** to open their page. It shows when they were last active, what they can reach, how they sign in, their sessions, API keys and connected apps, and their latest entries in the audit log. Instance admins can delete the keys and disconnect the apps there.

## Inviting people

In **Instance settings > Users**, choose **Invite to Cap** to grant access to selected projects, all projects or the whole instance as an admin.

For one project, open **Project settings > Who has access** and choose **Add to project**. Enter their email and pick a project role. If they already have a Cap account, they keep their other roles. Use **Change project role** in their menu to edit just this project. If they haven't joined yet, changing their role invalidates the invite. Choose **New invite link** to replace it.

Without [email](#email) set up, capd gives you a link to send yourself. It works once, for 7 days, and lets them set a password or passkey. Whoever opens the link becomes that user, so send it privately.

If someone can't sign in any more, choose **Reset sign-in** in their menu to get a new link, which works for an hour.

## Roles

Instance admins can do everything on the server, including managing users, sign-in, updates and backups. Everyone else gets a role in each project, or one role for all projects:

| Role | Can do |
| --- | --- |
| Admin | Change everything in the project and invite people to it |
| Editor | Change rules, lists, accounts, site keys, webhooks and connectors |
| Viewer | Look at events, rules, accounts and keys, with visitor emails, IPs and secret keys hidden |

You can change each part of a role, such as an editor who can't see visitor emails and IPs, or limit someone to single site keys. capd leaves hidden details out of its answers, so they don't show up in the API or exports either. Webhooks send out events, accounts and visitor details, so only someone who can see all three for the whole project can add one.

API keys and MCP connections belong to the person who made them. They can't do more than that person can, and they stop working when you remove the user.

## Google, GitHub and OpenID Connect {#providers}

Set **Dashboard address in links** under **Instance settings > Users** first. Cap uses that address for callback URLs.

Under **Instance settings > Users**, turn on Google or GitHub and choose **Set up**. Register the callback URL with the provider and paste the client ID and secret into Cap.

For OpenID Connect, choose **Add with OpenID Connect**. Enter a name people will recognize on the sign-in page, the issuer URL, the client ID and the secret. Save the provider, then copy its callback URL into the provider's app settings. Repeat for each provider. Each has its own callback URL and access rules. Switching a provider off keeps its settings.

By default, the first sign-in needs a verified email that matches an existing user. Someone whose Google or GitHub account has another email can sign in to Cap first and choose **Connect** under **Account**. To let people join without an invite, add your company domain under **Let in everyone from** and pick their starting role.

For OpenID Connect, **Trust emails it doesn't mark as verified** accepts an address when the provider omits `email_verified`. Cap still rejects an explicit `false`. Only enable this if your provider checks who owns each address.

Changing your profile email keeps linked providers connected. To remove one, open **Account** and disconnect it. Make sure you have another way to sign in first.

## Email

capd can send invites, password resets, sign-in links and codes, and [webhook alerts](./webhooks.md#services) by email. Click **Set up email** under **Instance settings > Users** and pick SMTP, Resend, Postmark, Cloudflare Email Service or your own webhook, then check it with **Send test**. On Cloudflare Workers, use port 465 or 587 for SMTP, since Workers can't connect to port 25.

Once email and the dashboard address are set, you can switch on **Email link or code** under **Ways to sign in**. Each email has a link and a 6-digit code, and using one cancels the other. They last 15 minutes, and the code only works in the browser that asked for it, for up to 5 tries.

Your own webhook gets a `POST` with this body, signed the same way as [capd's other webhooks](./webhooks.md#verify-signatures):

```json
{
  "type": "email",
  "from": "Cap <cap@example.com>",
  "to": "ana@example.com",
  "subject": "Sign in to Cap",
  "text": "…",
  "html": "…"
}
```

::: warning
Sign-in links and codes are inside these messages, so whoever receives them can sign in as anyone on your dashboard.
:::

## Getting back in {#recovery}

If nobody can sign in and the admin key is off, delete the sign-in setting on the server. The sign-in page then takes the admin key again. Your users are kept for when you turn them back on, but you have to add Google, GitHub and OpenID Connect again.

::: code-group

```bash [Docker]
docker compose exec valkey valkey-cli DEL settings:sign-in
```

```bash [Cloudflare Workers]
npx wrangler d1 execute cap-workers --remote --command "DELETE FROM kv WHERE k = 'settings:sign-in'"
```

:::

To remove the two-factor codes of the admin key, delete `two-factor:admin-key` the same way:

::: code-group

```bash [Docker]
docker compose exec valkey valkey-cli DEL two-factor:admin-key
```

```bash [Cloudflare Workers]
npx wrangler d1 execute cap-workers --remote --command "DELETE FROM kv WHERE k = 'two-factor:admin-key'"
```

:::

If you set a `REDIS_PREFIX`, put it in front of the key.
