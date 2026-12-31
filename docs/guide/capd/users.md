---
description: "Give people their own capd dashboard users with per-project roles, passwords, passkeys, Google, GitHub or OpenID Connect sign-in, and email links."
---

# Users and sign-in

A new capd server has one login, the admin key. If other people use your dashboard, you can give each of them a user with their own sign-in and choose which projects they reach and what they can change there.

## Ways to sign in

Under **Instance settings > Users and sign-in**, toggle whichever sign-in methods you want: **Admin key**, **Password**, **Passkey**, **Email link**, OAuth providers, or a [sign-in proxy](./options.md#proxy-sign-in).

While only **Admin key** is on, the sign-in page asks for your `ADMIN_KEY`. As soon as you turn on any user sign-in method, the sign-in page switches to those methods and you can select **Log in with admin key** on the same page. History records each use. Once your own user works, you can switch **Admin key** off. Turn off all user methods to go back to the admin key screen, or use **Sign out all users** in the Users menu to end active user sessions. Keep `ADMIN_KEY` in your configuration either way, since capd encrypts its stored secrets with it.

## Your account

Click your name in the sidebar, then choose **Your account > Update profile**. You can change your display name, email address or photo here.

If you signed in at least 15 minutes ago, Cap asks for your current password before you change your email. If you have no password, sign out and back in first. To change your address, click **Send code**. Enter the eight digits from the new inbox in the same browser and click **Confirm and save**. The code expires in 10 minutes. **Resend code** replaces the previous code. Until you confirm, you still sign in with your old address. Cap cancels outstanding sign-in and reset links when the change takes effect.

An instance admin needs to [set up email](#email) before users can change their own address. Instance admins can still correct another user's address in **Users** without an email sender.

To add a photo, choose a PNG, JPEG or WebP up to 5 MB and click **Save changes**. Your browser crops the center to a 96 by 96 pixel square before uploading it. People who can see you in the Users list can see your photo. Choose **Remove** and save to show your initials again.

You can also update your password, add or rename passkeys, and disconnect linked OAuth providers here. Changing your password signs out your other browsers. If you use passkeys, open the dashboard at the address configured under **Webhooks and email**.

## Signed-in browsers

Open **Your account > Signed-in browsers** to see where you're signed in. **Sign out other browsers** ends only your other sessions, even if you're an instance admin.

Instance admins can open **Active sessions** to see all signed-in browsers, including admin key and proxy sessions. Filter by user or choose **View sessions** in a user's menu. **Sign out** on a row ends just that session. To end every session for one user, choose **Sign out everywhere** in their menu.

## Inviting people

In **Instance settings > Users and sign-in**, choose **Invite to Cap** to grant access to selected projects, all projects or the whole instance as an admin.

For one project, open **Project settings > Project access** and choose **Add to project**. Enter their email and pick a project role. If they already have a Cap account, they keep their other roles. Use **Change project role** in their menu to edit just this project. If they haven't joined yet, changing their role invalidates the invite. Choose **New invite link** to replace it.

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

Set **Dashboard address in links** under **Instance settings > Webhooks and email** first. Cap uses that address for callback URLs.

Under **Ways to sign in**, choose **Set up** next to Google or GitHub. Register the callback URL with the provider and paste the client ID and secret into Cap.

For OpenID Connect, choose **Add with OpenID Connect**. Enter a name people will recognize on the sign-in page, the issuer URL, the client ID and the secret. Save the provider, then copy its callback URL into the provider's app settings. Repeat for each provider. Each has its own callback URL and access rules. Switching a provider off keeps its settings.

By default, the first sign-in needs a verified email that matches an existing user. To let people join without an invite, add your company domain under **Let in everyone from** and pick their starting role.

For OpenID Connect, **Trust emails it doesn't mark as verified** accepts an address when the provider omits `email_verified`. Cap still rejects an explicit `false`. Only enable this if your provider checks who owns each address.

Changing your profile email keeps linked providers connected. To remove one, open **Your account** and disconnect it. Make sure you have another way to sign in first.

## Email

capd can send invites, password resets, sign-in links and [webhook alerts](./webhooks.md#services) by email. Click **Set up email** under **Instance settings > Webhooks and email** and pick SMTP, Resend, Postmark, Cloudflare Email Service or your own webhook, then check it with **Send test email** in the menu next to it. On Cloudflare Workers, use port 465 or 587 for SMTP, since Workers can't connect to port 25.

Once email and the dashboard address are set, you can switch on **Email link** under **Ways to sign in**. A link works once, for 15 minutes.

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
Sign-in links are inside these messages, so whoever receives them can sign in as anyone on your dashboard.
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

If you set a `REDIS_PREFIX`, put it in front of the key.
