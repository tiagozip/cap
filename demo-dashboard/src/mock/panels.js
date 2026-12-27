import {
  linkUsers,
  readAnswer,
  readPanel,
  webUrl,
} from "../../../capd/src/account/panel-tree.js";
import { accountData } from "./accounts.js";
import { HOUR, MIN, prng } from "./model.js";

const PLACES = ["profile", "review"];

const EVERYDAY = [
  "finally fixed the bike. two hours for one bolt, but it's quiet now",
  "does anyone have a sourdough starter to spare? mine did not survive the move",
  "the 8:14 was on time today and I don't know what to do with this feeling",
  "Finished the trail before the rain came in. Photos tomorrow when I can feel my hands again.",
  "reading in the park until the battery gives up",
  "Our little team shipped the new checkout today. Nobody had to stay late.",
  "tip: if your kettle smells like fish, it's the plug. turn it off",
  "watched the whole season in one sitting, send help and also season two",
  "looking for a used 35mm lens, nothing fancy",
  "the neighbor's cat now has a drawer in my kitchen",
];
const SPAM = [
  "EARN $400/DAY FROM HOME, only 12 places left, message me for the link",
  "Free gift cards for the first 100 people!! Link in my profile",
  "I made my rent in one weekend with this app, ask me how",
  "Your account will be closed. Confirm it here within 24 hours: acme-support.example",
  "10,000 followers for $9, delivered tonight",
  "Crypto signals group is open again, 97% win rate, message me",
];
const TALK = [
  ["them", "hey, is the desk still for sale?"],
  ["user", "yes! you can pick it up this weekend"],
  ["them", "saturday at 10 works for me"],
  ["user", "perfect, i'll send you the address"],
];
const SCAM = [
  [
    "user",
    "Hello, this is Acme Support. We noticed a problem with your account.",
  ],
  ["them", "what problem?"],
  ["user", "To keep it open, send me the 6-digit code we just texted you."],
  ["them", "why would you need that? reporting this"],
];
const NAMES = ["Ines Rocha", "Tom Becker", "Yuki Mori", "Leah Cohen"];
const REASONS = [
  { value: "spam", label: "Spam" },
  { value: "scam", label: "Scam or phishing" },
  { value: "abuse", label: "Harassment" },
  { value: "other", label: "Something else" },
];

export const panelRoutes = ({ state, route, withKey, save, fail, gone }) => {
  state.panels ??= {
    list: [
      {
        id: "pn_posts",
        name: "Posts",
        url: "https://acme.example/cap/posts",
        places: PLACES,
        enabled: true,
      },
      {
        id: "pn_messages",
        name: "Messages",
        url: "https://acme.example/cap/messages",
        places: PLACES,
        enabled: true,
      },
    ],
    deleted: {},
    limited: {},
  };
  const store = state.panels;
  store.notes ??= {};
  if (!store.withAccount) {
    store.withAccount = true;
    store.list.push({
      id: "pn_account",
      name: "Account",
      url: "https://acme.example/cap/account",
      places: ["profile"],
      enabled: true,
    });
  }

  const person = (id) => {
    if (gone(id)) return null;
    const { accounts, events, ring } = accountData();
    const a = accounts.get(id);
    if (!a) return null;
    const mine = events.filter((e) => e.account === id);
    const spammy =
      ring.includes(id) ||
      mine.some((e) => e.names?.includes("disposable_email_domain"));
    const last = mine.reduce((m, e) => Math.max(m, e.ts), 0) || Date.now();
    return {
      id,
      spammy,
      last,
      registered: Math.min(a.registered ?? last, last),
      name: a.name || a.label?.split("@")[0] || "user",
    };
  };

  const postsOf = (who) => {
    const r = prng(Number.parseInt(who.id.slice(0, 7), 16));
    const lines = [...(who.spammy ? SPAM : EVERYDAY)];
    return Array.from({ length: 3 + Math.floor(r() * 3) }, (_, i) => {
      const [text] = lines.splice(Math.floor(r() * lines.length), 1);
      return {
        id: `post-${i}`,
        text,
        at: who.last - i * 9 * HOUR - Math.floor(r() * 6 * HOUR) - MIN,
        likes: Math.floor(r() * (who.spammy ? 3 : 60)),
        reports: who.spammy ? 2 + Math.floor(r() * 14) : 0,
        image:
          !who.spammy && r() < 0.25
            ? "https://avatars.tiago.zip/random.png?seed=post"
            : null,
      };
    });
  };

  const drawPost = (who, p) => {
    const why = store.deleted[`${who.id}/${p.id}`];
    return {
      type: "post",
      id: p.id,
      at: p.at,
      text: p.text,
      images: p.image && !why ? [p.image] : [],
      ...(why
        ? { badge: "Deleted", tone: "danger" }
        : p.reports && {
            badge: `${p.reports} reports`,
            tone: "warning",
          }),
      details: [`${p.likes} ${p.likes === 1 ? "like" : "likes"}`],
      actions: why
        ? [{ label: "Restore", action: "restore", data: { post: p.id } }]
        : [
            {
              label: "Delete",
              action: "delete",
              data: { post: p.id },
            },
          ],
    };
  };

  const posts = (who) => ({
    body: postsOf(who).map((p) => drawPost(who, p)),
  });

  const account = (who) => {
    const r = prng(Number.parseInt(who.id.slice(0, 7), 16) + 7);
    const { accounts } = accountData();
    const friend = [...accounts.values()].find(
      (a) => a.name && a.id !== who.id,
    );
    const joined = who.registered;
    const spent = who.spammy ? 0 : 20 + Math.floor(r() * 300);
    return {
      body: [
        {
          type: "stats",
          items: [
            { label: "Plan", value: who.spammy ? "Free" : "Plus" },
            { label: "Spent", value: `$${spent}` },
            {
              label: "Refunds",
              value: who.spammy ? "3" : "0",
              tone: who.spammy ? "danger" : null,
            },
          ],
        },
        {
          type: "card",
          title: "Last order",
          badge: who.spammy ? "Refunded" : "Delivered",
          tone: who.spammy ? "warning" : "success",
          body: [
            {
              type: "item",
              title: "Desk lamp",
              text: "Order 1081",
              value: "$24.00",
              at: who.last - 30 * HOUR,
              hover: [
                {
                  type: "facts",
                  items: [
                    { label: "Paid with", value: "Visa, 4242" },
                    { label: "Shipped to", value: "Lisbon, Portugal" },
                    { label: "Carrier", value: "CTT" },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "progress",
          label: "Storage",
          value: who.spammy ? 1.2 : 12.4,
          max: who.spammy ? 2 : 50,
          text: who.spammy ? "1.2 of 2 GB" : "12.4 of 50 GB",
        },
        friend && {
          type: "user",
          user: friend.id,
          name: friend.name,
          text: "Invited them",
        },
        {
          type: "collapse",
          label: "Account history",
          body: [
            {
              type: "timeline",
              items: [
                { title: "Last login", at: who.last },
                ...(who.spammy
                  ? [
                      {
                        title: "Card declined",
                        text: "3 attempts with 3 different cards",
                        at: joined + 2 * HOUR,
                        tone: "danger",
                      },
                    ]
                  : [
                      {
                        title: "Moved to Plus",
                        at: joined + (who.last - joined) / 3,
                        tone: "success",
                      },
                    ]),
                { title: "Signed up", at: joined },
              ],
            },
          ],
        },
        ...(store.notes[who.id] ?? []).map((n) => ({
          type: "item",
          title: n.text,
          text: "Note",
          at: n.at,
        })),
        {
          type: "form",
          inline: true,
          body: [
            {
              type: "input",
              name: "note",
              label: "Note for your team",
              placeholder: "Asked support for a refund twice",
            },
          ],
          submit: { label: "Add note", action: "note" },
        },
      ].filter(Boolean),
    };
  };

  const messages = (who) => {
    const other = NAMES[Number.parseInt(who.id[1], 16) % NAMES.length];
    return {
      body: [
        {
          type: "table",
          columns: ["With", "Messages", "Last"],
          rows: [[other, "4", { time: who.last - 3 * HOUR }]],
        },
        {
          type: "row",
          items: [
            {
              type: "button",
              label: `Read messages with ${other}`,
              action: "read",
              confirm: {
                title: "Read this conversation?",
                text: "Private messages are only opened when needed, and Cap's audit log keeps your name.",
                button: "Read messages",
              },
            },
            store.limited[who.id]
              ? {
                  type: "button",
                  label: "Let them send messages again",
                  action: "limit",
                }
              : {
                  type: "button",
                  label: "Stop new messages",
                  action: "limit",
                },
          ],
        },
      ],
    };
  };

  const conversation = (who) => {
    const other = NAMES[Number.parseInt(who.id[1], 16) % NAMES.length];
    return (who.spammy ? SCAM : TALK).map(([from, text], i) => ({
      from,
      text,
      name: from === "user" ? who.name : other,
      at: who.last - 3 * HOUR - (4 - i) * 4 * MIN,
    }));
  };

  const ACTIONS = {
    note: (who, { fields }) => {
      const text = fields?.note?.trim();
      if (!text) return { errors: { note: "Write a note first" } };
      store.notes[who.id] = [
        ...(store.notes[who.id] ?? []),
        { text, at: Date.now() },
      ];
      save();
      return { toast: "Note added", ...account(who) };
    },
    delete: (who, { data, fields }) => {
      const post = postsOf(who).find((p) => p.id === data?.post);
      if (!fields)
        return {
          modal: {
            title: "Delete this post?",
            body: [
              {
                type: "select",
                name: "reason",
                label: "Reason",
                required: true,
                options: REASONS,
              },
              {
                type: "textarea",
                name: "note",
                label: `Message to ${who.name}`,
              },
              {
                type: "switch",
                name: "tell",
                label: "Send an email",
                on: true,
              },
            ],
            submit: {
              label: "Delete post",
              action: "delete",
              style: "danger",
              data,
            },
          },
        };
      if (!fields.reason) return { errors: { reason: "Pick a reason" } };
      store.deleted[`${who.id}/${post.id}`] = fields.reason;
      save();
      return {
        toast: "Post deleted",
        update: { id: post.id, body: [drawPost(who, post)] },
      };
    },
    restore: (who, { data }) => {
      const post = postsOf(who).find((p) => p.id === data?.post);
      delete store.deleted[`${who.id}/${post.id}`];
      save();
      return {
        toast: "Post restored",
        update: { id: post.id, body: [drawPost(who, post)] },
      };
    },
    read: (who) => ({
      modal: {
        title: "Messages",
        body: [{ type: "thread", messages: conversation(who) }],
      },
    }),
    limit: (who) => {
      if (store.limited[who.id]) delete store.limited[who.id];
      else store.limited[who.id] = true;
      save();
      return {
        toast: store.limited[who.id]
          ? "New messages stopped"
          : "They can send messages again",
        ...messages(who),
      };
    },
  };

  const linked = (answer) =>
    answer.body
      ? {
          ...answer,
          body: linkUsers(answer.body, (id) =>
            accountData().accounts.has(id) ? id : null,
          ),
        }
      : answer;
  const find = (id) => store.list.find((p) => p.id === id);
  const secret = () => `cpsec_${crypto.randomUUID().replaceAll("-", "")}`;
  const check = (input) => {
    if (!input.name?.trim())
      return "Give the panel a name of up to 60 characters";
    if (!webUrl(input.url)) return "The URL has to start with https://";
    if (!input.places?.length) return "Pick at least one place to show it";
  };
  const plain = {
    body: [
      {
        type: "text",
        text: "The demo has no server behind this URL. On your own Cap, what it answers with shows up here.",
        muted: true,
      },
    ],
  };

  const base = "/keys/:siteKey/panels";
  route(
    "GET",
    base,
    withKey(() => ({ panels: store.list })),
  );
  route(
    "POST",
    base,
    withKey(({ body }) => {
      const error = check({ places: PLACES, ...body });
      if (error) return fail(error);
      const panel = {
        id: `pn_${Date.now().toString(36)}`,
        name: body.name.trim(),
        url: webUrl(body.url),
        places: body.places ?? PLACES,
        enabled: true,
      };
      store.list.push(panel);
      save();
      return { success: true, panel, secret: secret() };
    }),
  );
  route(
    "PUT",
    `${base}/:id`,
    withKey(({ params, body }) => {
      const panel = find(params.id);
      if (!panel) return fail("Panel not found");
      const { newSecret, ...rest } = body;
      const next = { ...panel, ...rest };
      const error = check(next);
      if (error) return fail(error);
      Object.assign(panel, next);
      save();
      return { success: true, panel, ...(newSecret && { secret: secret() }) };
    }),
  );
  route(
    "DELETE",
    `${base}/:id`,
    withKey(({ params }) => {
      store.list = store.list.filter((p) => p.id !== params.id);
      save();
      return { success: true };
    }),
  );
  route(
    "GET",
    `${base}/:id/users/:account`,
    withKey(({ params }) => {
      const who = person(params.account);
      if (!who) return fail("User not found");
      const draw = {
        pn_posts: posts,
        pn_messages: messages,
        pn_account: account,
      }[params.id];
      return linked(readPanel(draw ? draw(who) : plain));
    }),
  );
  route(
    "POST",
    `${base}/:id/users/:account/actions`,
    withKey(({ params, body }) => {
      const who = person(params.account);
      const act = ACTIONS[body.action];
      if (!who || !act) return fail("User not found");
      return { success: true, ...linked(readAnswer(act(who, body))) };
    }),
  );
};
