export const PANEL_DOCS = "https://trycap.dev/guide/capd/account-panels";

export const panelGuide = ({
  endpoint,
  siteKey,
}) => `A panel shows a user's own content from this app on their page in the Cap dashboard and in the review queue, so a reviewer can decide whether to block someone without opening another admin tool. Read ${PANEL_DOCS} for the request, the signature and every component before you write one.
   Look through the app's models and admin pages first, then pick the one to three things a moderator would open to judge a user. Make one panel per subject.
   Good panels:
   - what the user made or sent: posts, comments, messages, listings, uploads, invites
   - what they bought or claimed: orders, refunds, payouts, coupon use, trials
   - what others said about them: reports, support tickets, past moderation decisions
   - the actions your app already has for those, such as deleting a post, refunding an order or suspending the account
   Don't make a panel for:
   - logins, IPs, devices, locations, networks, risk scores or linked accounts, because the page already shows them
   - name, email, avatar, sign-up date, last activity or two-factor status, which belong in accounts/sync
   - a few short facts such as plan, role or country, which go in accounts/sync as traits: { plan: "pro" }, up to 32 per user with text, number or true/false values
   - site-wide charts, or anything that isn't about the one user in the request
   - passwords, tokens, API keys, full card numbers or ID documents
   If the app has nothing worth showing, skip panels and tell the site owner why.
   How to build one:
   - Add the endpoint in the app's server code. Check cap-signature over the raw body before anything else, refuse timestamps more than 5 minutes old, and keep the secret in the same place as the app's other secrets.
   - Create the panel with POST ${endpoint}/server/keys/${siteKey}/panels and { name, url, places }, or the create_panel operation. The secret is only in that answer. Name it after its content, such as "Posts".
   - Create panels before the backfill in accounts/sync. Cap only keeps your user IDs, encrypted, once a project has a panel, so users synced earlier arrive with user.id null until their next login or sync. Answer { body: [] } for a null or unknown ID.
   - Load only that user's rows, newest first and about 20 of them, with an indexed query. Cap waits 5 seconds.
   - Use the component made for the content: post for posts, thread for messages, item for orders, listings and tickets, table for rows of numbers, facts for a few values, user for people it mentions, gallery with hidden: true for images that may be upsetting. Use frame only when no component can show it.
   - Put private messages behind a button that answers with a modal, so the audit log shows who opened them.
   - Give each action the narrowest effect, ask first with confirm or a modal when it can't be undone, load the record again and check that it belongs to user.id, and use request to ignore repeats. Answer with toast and update so the panel shows the result.
   - Send user text as plain values. Never build a frame URL, an action or a query out of it.
   Test it with GET ${endpoint}/server/keys/${siteKey}/panels/<panel id>/users/<account hash>, or the read_user_panel operation, for a user with content and one without. Fix everything in warnings. Buttons only work for a person in the dashboard, so ask the site owner to try them.`;
