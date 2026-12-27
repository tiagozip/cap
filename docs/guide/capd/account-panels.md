---
description: "Show a user's posts, messages or orders from your own server on their page in capd and in the review queue, with buttons and forms that call your server."
---

# Panels

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

A panel shows data from your own server on a user's page in the dashboard and in the review queue. A social app could show the user's latest posts next to their risk scores, with a button that deletes one.

capd asks your server for the panel each time someone opens the user, and draws the answer with its own components. It doesn't store what you send.

## What to put in a panel

A panel should show what you would open your own admin page for before blocking someone:

- what they made or sent, such as posts, messages, listings or uploads
- what they bought or claimed, such as orders, refunds, payouts or trials
- what others reported about them, such as reports, support tickets and past moderation decisions
- the buttons your admin page has for those, such as deleting a post or suspending the account

Make one panel per subject and name it after what it shows, such as "Orders".

Some things work better somewhere else:

| Data | Where it goes |
| --- | --- |
| Logins, IPs, devices, locations and scores | Nowhere, because the page already shows them |
| Name, email, picture, sign-up date, last activity and two-factor status | Their own fields in [`/accounts/sync`](./account-api.md) |
| A few short facts, such as a plan or role | `traits` in `/accounts/sync`, up to 32 per user |
| Private messages | A button that opens them in a modal, so the audit log shows who read them |
| Passwords, tokens, API keys, full card numbers and ID documents | Never in a panel |

A coding agent can choose and build panels for you. The prompt on the [**Account integration**](./accounts.md#let-a-coding-agent-do-it) card covers them, and the MCP server has an `add_panels` prompt.

## Add a panel

1. Open **Project settings**, then **Panels**, and choose **Add panel**.
2. Enter a name and the https URL capd should ask. The URL can't point to a private address, unless you turn on private addresses for [webhooks](./webhooks.md#private-addresses).
3. Copy the signing secret. capd shows it once.

A project can have up to 10 panels, and all of its keys share them.

capd normally keeps only a hash of your user IDs. Once a project has a panel, it also keeps the `id` you send to siteverify or `/accounts/sync`, encrypted, so it can tell your server which user to look up. A user capd hasn't seen since you added the panel has `null` as their ID until their next login or sync. Send all your users to [`/accounts/sync`](./account-api.md) to fill in the rest.

## Answer a request

capd sends a `POST` with JSON and waits up to 5 seconds:

```json
{
  "type": "panel.view",
  "panel": "pn_3f9c1a7be2d04c58",
  "request": "0d1f0c1e-6c1b-4a37-9d0a-3b8f8f8a2f11",
  "site_key": "c4f1a9e27b",
  "project": "c4f1a9e27b",
  "place": "review",
  "user": {
    "id": "user_42",
    "account": "9f2c4e1ab07d5583",
    "label": "ana@example.com",
    "name": "Ana"
  },
  "reviewer": { "type": "dashboard", "name": "Admin" }
}
```

`place` is `profile` on a user's page and `review` in the queue. `reviewer` is who is looking.

Answer with a `body`, which is a list of [components](#components):

```js
import express from "express";
import { createHmac, timingSafeEqual } from "node:crypto";

const app = express();

const fromCap = (req) => {
  const [, t, v1] =
    req.get("cap-signature")?.match(/^t=(\d+),v1=([0-9a-f]{64})$/) ?? [];
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", process.env.CAP_PANEL_SECRET)
    .update(`${t}.${req.body}`)
    .digest("hex");
  return timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
};

const drawPost = (post) => ({
  type: "post",
  id: post.id,
  author: post.author,
  text: post.text,
  at: post.createdAt,
  actions: [{ label: "Delete", action: "delete", data: { post: post.id } }],
});

app.post("/cap/posts", express.text({ type: "*/*" }), async (req, res) => {
  if (!fromCap(req)) return res.sendStatus(401);
  const { type, user, action, data, fields } = JSON.parse(req.body);

  if (type === "panel.view") {
    const posts = await db.posts.latest(user.id, 20);
    return res.json({ body: posts.map(drawPost) });
  }

  if (action === "delete" && !fields)
    return res.json({
      modal: {
        title: "Delete this post?",
        body: [
          {
            type: "select",
            name: "reason",
            label: "Reason",
            required: true,
            options: ["Spam", "Harassment"],
          },
        ],
        submit: {
          label: "Delete post",
          action: "delete",
          style: "danger",
          data,
        },
      },
    });

  if (action === "delete") {
    if (!fields.reason)
      return res.json({ errors: { reason: "Pick a reason" } });
    await db.posts.delete(user.id, data.post, fields.reason);
    return res.json({
      toast: "Post deleted",
      update: { id: data.post, body: [] },
    });
  }

  res.sendStatus(400);
});
```

`cap-signature` is signed the same way as [webhooks](./webhooks.md#verify-signatures), over the raw body. Check it before you read anything, or anyone who finds the URL can read your users' data.

## Buttons and forms

A button with an `action` sends another `POST` with `type: "panel.action"`, and capd waits up to 10 seconds for the answer. It has the same fields as `panel.view`, plus these:

| Field | Meaning |
| --- | --- |
| `action` | The button's `action` |
| `data` | The button's `data`, up to 4 KB |
| `fields` | The values of a form's or modal's inputs by name, or `null` for a plain button. Values are text, `true` or `false` for a switch, and a list for `checkboxes` |
| `request` | An ID for this click. It stays the same when capd sends the request again after a `wait` |
| `attempt` | `0` on the first request, then one more for each `wait` |

The answer can have any of these:

| Field | What capd does |
| --- | --- |
| `toast` | Shows a short message. Send text, or `{ "text": "...", "tone": "danger" }` for an error |
| `body` | Replaces the whole panel |
| `update` | Replaces the component with that `id` by a new `body`. An empty `body` removes it |
| `reload` | Asks your server for the whole panel again, when it's `true` |
| `modal` | Opens a modal with a `title`, `text`, `body` and `submit` button |
| `errors` | Shows messages next to a form's or modal's inputs, by name, and keeps the modal open |
| `wait` | Sends the same request again after that many seconds, up to 30, for work that takes longer |

Only people signed in to the dashboard can press buttons. API keys and MCP apps can read a panel but can't press anything in it. The audit log records each click with who pressed it, the `data` and the form values, except when the click only opens a modal.

To keep private messages out of sight until someone needs them, put them behind a button that answers with a modal. The audit log then shows who opened them.

## Components

Text is shown as plain text, so HTML in it isn't rendered. Links, images and other files need https URLs, or `http://localhost` while you build. Times are ISO strings or Unix timestamps.

### Text and data

| Component | Fields |
| --- | --- |
| `text` | `text`, `muted`, `tone` |
| `heading` | `text` |
| `markdown` | `text` with headings, lists, quotes, code, links, bold, italics and strikethrough |
| `code` | `text`, or `json` with any value, and `title`. It has a copy button |
| `callout` | `title`, `text`, `tone`, `actions` |
| `badges` | `items`, each with `text` and `tone` |
| `facts` | `items`, each with `label` and `value` |
| `stats` | `items`, up to 12, each with `label`, `value`, `note` and `tone` |
| `progress` | `label`, `value`, `max`, `text`, `tone`. `max` is 100 unless you set it |
| `rating` | `value`, `max`, `text`. `max` is 5 unless you set it |
| `table` | `columns`, each text or `{ label, align: "end" }`, `rows`, up to 100, and `empty`, the text for a table without rows |
| `chart` | `label`, `kind`, `series` and `points` |
| `diff` | `label`, `before`, `after` |

A row in a `table` is a list of values, or `{ cells, actions }` when it has buttons.

A `chart` is made of bars unless `kind` is `line`. For one series, give each point a `label` and `value`. For up to 4, name them in `series` and give each point a list of `values`:

```json
{
  "type": "chart",
  "label": "Orders",
  "series": ["Paid", "Refunded"],
  "points": [
    { "label": "Mon", "values": [4, 1] },
    { "label": "Tue", "values": [8, 0] }
  ]
}
```

### Content from your site

| Component | Fields |
| --- | --- |
| `post` | `text`, `author`, `avatar`, `at`, `url`, `images`, `details`, `badge`, `tone`, `actions` |
| `thread` | `messages`, each with `text`, `from`, `name`, `at` and `images`. `from: "user"` puts it on the right |
| `item` | `title`, `text`, `image`, `value`, `at`, `url`, `badge`, `tone`, `actions` |
| `user` | `user`, which is one of your user IDs, `name`, `avatar`, `text`, `actions` |
| `timeline` | `items`, up to 100, each with `title`, `text`, `at`, `url` and `tone` |
| `image` | `url`, `alt` |
| `gallery` | `items`, up to 60, each with `url`, `alt`, `text`, `hidden` and `actions` |
| `video`, `audio` | `url`, `title`. A `video` can have a `poster` |
| `file` | `name`, `url`, `text` |
| `frame` | `url`, `title`, `height` |

`user` links to that user's page if capd knows them, which helps for followers, invites and reports. `hidden` blurs an image in a `gallery` until someone chooses to see it.

### Layout

| Component | Fields |
| --- | --- |
| `row` | `items`, components placed side by side |
| `columns` | `items`, up to 4, each with a `body` and a `width` from 1 to 6 |
| `tabs` | `items`, each with `label` and `body` |
| `card` | `title`, `body`, `badge`, `tone`, `url`, `actions` |
| `collapse` | `label`, `body`, `open` |
| `divider` | |

Any component can also have `hover`, a list of components to show in a small card when someone points at it or reaches it with the keyboard:

```json
{
  "type": "item",
  "title": "Order 81",
  "value": "$24.00",
  "hover": [
    { "type": "facts", "items": [{ "label": "Card", "value": "Visa, 4242" }] }
  ]
}
```

### Buttons and inputs

| Component | Fields |
| --- | --- |
| `button` | `label`, `action` or `url`, `data`, `style`, `confirm` |
| `menu` | `label` and `items`, which are buttons |
| `form` | `body` with inputs, `submit`, which is a button, and `inline` to put them on one line |
| `input` | `name`, `label`, `kind`, `value`, `placeholder`, `help`, `required` |
| `textarea` | `name`, `label`, `value`, `placeholder`, `help`, `required` |
| `select`, `radio` | `name`, `label`, `options`, `value`, `help`, `required` |
| `checkboxes` | `name`, `label`, `options`, `values`, `help` |
| `slider` | `name`, `label`, `min`, `max`, `step`, `value`, `unit`, `help` |
| `switch` | `name`, `label`, `on` |

Inputs only work in a `form` or a modal.

- `tone` is `neutral`, `success`, `warning` or `danger`.
- `style` is `secondary`, `primary` or `danger`.
- An input's `kind` is `text`, `number`, `email`, `url`, `tel`, `search`, `color`, `date`, `time` or `datetime-local`.
- `confirm` has a `title`, `text` and `button`, and asks before the click is sent.
- A value in `facts` or `table` is text, or an object with `text`, `time`, `url`, `tone`, `image` or `user`. Add `badge: true` to show it as a badge, or `copy: true` for a copy button.

To keep a panel up to date while someone looks at it, answer with `refresh` next to `body`. It's the number of seconds between requests, from 5 to 3,600.

An answer can be up to 256 KB with 600 components, nested 6 levels deep. capd skips a component it can't read. `GET /server/keys/<site key>/panels/<panel>/users/<account>` returns the panel with a `warnings` list that says what it skipped and why.

## Frames

`frame` puts a page from your site in the panel. capd loads it in a sandbox without cookies or storage, so put a short-lived token in the URL to tell your page who it's for.

The page gets the dashboard's theme as a message, and can ask for a height of up to 900 pixels:

```js
addEventListener("message", ({ data }) => {
  if (data?.type === "cap:theme") document.body.dataset.theme = data.theme;
});

parent.postMessage(
  { type: "cap:resize", height: document.body.scrollHeight },
  "*",
);
```

Your page also has to allow capd in its `frame-ancestors` policy, if it sends one.
