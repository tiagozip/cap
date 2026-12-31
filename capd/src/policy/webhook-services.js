import { MESSAGE_COLORS as COLORS, clip, lines } from "./webhook-message.js";

export { flagLabel, formatMessage, MESSAGE_COLORS } from "./webhook-message.js";

const text = (key, label, extra) => ({ key, label, kind: "text", ...extra });
const secret = (key, label, extra) => ({
  key,
  label,
  kind: "secret",
  ...extra,
});
const link = (key, label, extra) => ({ key, label, kind: "url", ...extra });
const choice = (key, label, options, extra) => ({
  key,
  label,
  kind: "select",
  options,
  value: options[0][0],
  ...extra,
});

const hookUrl = (label, placeholder, pattern, hint) =>
  secret("url", label, { placeholder, pattern, hint, wide: true });

const host = (raw) => {
  try {
    return new URL(raw).host;
  } catch {
    return "";
  }
};
const base = (raw) => String(raw ?? "").replace(/\/+$/, "");
const list = (raw) =>
  String(raw ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
const json = (url, body, headers = {}, method = "POST") => ({
  url,
  method,
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const form = (url, fields, headers = {}) => ({
  url,
  method: "POST",
  headers: {
    "content-type": "application/x-www-form-urlencoded",
    ...headers,
  },
  body: new URLSearchParams(fields).toString(),
});
const basic = (user, pass) => `Basic ${btoa(`${user}:${pass}`)}`;
const escapeHtml = (s) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const noAutolink = (s) => s.replace(/:\/\//g, ":\u200b//");
const noMentions = (s) => s.replace(/(^|[^\w.+-])@/g, "$1@\u200b");
const inert = (s) =>
  noMentions(noAutolink(s))
    .replace(/<(?=\S)/g, "<\u200b")
    .replace(/\](?=[([:])/g, "]\u200b");
const escapeMarkdown = (s) =>
  noMentions(
    noAutolink(s)
      .replace(/[\\*_~`|[\]<>]/g, "\\$&")
      .replace(/^(\s*)([#+-])/gm, "$1\\$2"),
  );
const escapeSlack = (s) =>
  noAutolink(
    s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]),
  );
const markdownTitle = (m, title) =>
  m.link ? `[${title}](${m.link.url})` : title;
const htmlTitle = (m) =>
  m.link
    ? `<a href="${escapeHtml(m.link.url)}">${escapeHtml(m.title)}</a>`
    : escapeHtml(m.title);
const MONO_FIELDS = new Set(["IP", "Site"]);
const hex = (n) => n.toString(16).padStart(6, "0");

const PRIORITY = [
  ["default", "Default"],
  ["high", "High"],
  ["low", "Low"],
];

export const WEBHOOK_SERVICES = {
  generic: {
    name: "Webhook",
    blurb: "Signed JSON to your own endpoint",
    fields: [],
  },
  email: {
    name: "Email",
    blurb: "Sent with this server's email settings",
    mail: true,
    fields: [
      text("to", "Send to", {
        placeholder: "you@example.com",
        pattern:
          '^[^\\s@,<>"]+@[^\\s@,<>"]+\\.[^\\s@,<>"]+(?:\\s*,\\s*[^\\s@,<>"]+@[^\\s@,<>"]+\\.[^\\s@,<>"]+)*$',
      }),
    ],
    label: (c) => c.to,
    mails: (c, m) =>
      list(c.to).map((to) => ({
        to,
        subject: m.title,
        lines: [
          m.title,
          m.plain && noAutolink(m.plain),
          ...m.fields.map(
            ([name, value]) => `${name}: ${noAutolink(String(value))}`,
          ),
        ].filter(Boolean),
        button: m.link,
        footer: m.footer,
      })),
  },
  discord: {
    name: "Discord",
    blurb: "A channel webhook",
    fields: [
      hookUrl(
        "Webhook URL",
        "https://discord.com/api/webhooks/…",
        "^https://(?:(?:ptb|canary)\\.)?discord(?:app)?\\.com/api/webhooks/\\d+/[\\w-]+",
        "Channel settings > Integrations > Webhooks > Copy webhook URL",
      ),
      text("mention", "Mention", {
        optional: true,
        placeholder: "<@&role id> or @here",
        maxLength: 80,
      }),
    ],
    label: () => "Discord channel",
    build: (c, m) => [
      json(c.url, {
        username: "Cap",
        content: c.mention || undefined,
        allowed_mentions: { parse: ["roles", "users", "everyone"] },
        embeds: [
          {
            title: clip(escapeMarkdown(m.title), 256),
            url: m.link?.url,
            description: clip(escapeMarkdown(m.plain), 4000) || undefined,
            color: COLORS[m.level],
            fields: m.fields.slice(0, 25).map(([name, value]) => ({
              name,
              value: clip(escapeMarkdown(value), 500),
              inline: value.length < 40,
            })),
            timestamp: new Date(m.at).toISOString(),
          },
        ],
      }),
    ],
  },
  slack: {
    name: "Slack",
    blurb: "An incoming webhook",
    fields: [
      hookUrl(
        "Webhook URL",
        "https://hooks.slack.com/services/…",
        "^https://hooks\\.slack\\.com/(?:services|workflows|triggers)/",
        "Slack app settings > Incoming webhooks",
      ),
    ],
    label: () => "Slack channel",
    build: (c, m) => [
      json(c.url, {
        text: escapeSlack(lines(m.title, m.plain)),
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              verbatim: true,
              text: lines(
                m.link
                  ? `*<${escapeHtml(m.link.url)}|${escapeSlack(m.title)}>*`
                  : `*${escapeSlack(m.title)}*`,
                clip(escapeSlack(m.plain), 2500),
              ),
            },
          },
          ...(m.fields.length
            ? [
                {
                  type: "section",
                  fields: m.fields.slice(0, 10).map(([k, v]) => ({
                    type: "mrkdwn",
                    verbatim: true,
                    text: `*${k}*\n${escapeSlack(v)}`,
                  })),
                },
              ]
            : []),
        ],
      }),
    ],
  },
  teams: {
    name: "Microsoft Teams",
    blurb: "A Workflows webhook",
    fields: [
      hookUrl(
        "Workflow URL",
        "https://….logic.azure.com/workflows/…",
        "^https://[\\w.-]+\\.(?:logic\\.azure\\.com|webhook\\.office\\.com|powerplatform\\.com|powerautomate\\.com)(?::443)?/",
        "Channel > Workflows > Post to a channel when a webhook request is received",
      ),
    ],
    label: () => "Teams channel",
    build: (c, m) => [
      json(c.url, {
        type: "message",
        attachments: [
          {
            contentType: "application/vnd.microsoft.card.adaptive",
            content: {
              $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
              type: "AdaptiveCard",
              version: "1.4",
              body: [
                {
                  type: "TextBlock",
                  text: inert(m.title),
                  weight: "Bolder",
                  size: "Medium",
                  wrap: true,
                },
                ...(m.plain
                  ? [{ type: "TextBlock", text: inert(m.plain), wrap: true }]
                  : []),
                {
                  type: "FactSet",
                  facts: m.fields.map(([title, value]) => ({
                    title,
                    value: inert(value),
                  })),
                },
              ],
              actions: m.link
                ? [
                    {
                      type: "Action.OpenUrl",
                      title: m.link.label,
                      url: m.link.url,
                    },
                  ]
                : [],
            },
          },
        ],
      }),
    ],
  },
  googlechat: {
    name: "Google Chat",
    blurb: "A space webhook",
    fields: [
      hookUrl(
        "Webhook URL",
        "https://chat.googleapis.com/v1/spaces/…",
        "^https://chat\\.googleapis\\.com/v1/spaces/",
        "Space > Apps and integrations > Webhooks",
      ),
    ],
    label: () => "Google Chat space",
    build: (c, m) => [
      json(c.url, {
        fallbackText: inert(m.title),
        cardsV2: [
          {
            cardId: "cap",
            card: {
              header: { title: m.title },
              sections: [
                {
                  widgets: [
                    ...(m.plain
                      ? [
                          {
                            textParagraph: {
                              text: escapeHtml(noAutolink(m.plain)).replace(
                                /\n/g,
                                "<br>",
                              ),
                            },
                          },
                        ]
                      : []),
                    ...m.fields.map(([topLabel, value]) => ({
                      decoratedText: {
                        topLabel,
                        text: escapeHtml(noAutolink(value)),
                        wrapText: true,
                      },
                    })),
                    ...(m.link
                      ? [
                          {
                            buttonList: {
                              buttons: [
                                {
                                  text: m.link.label,
                                  onClick: { openLink: { url: m.link.url } },
                                },
                              ],
                            },
                          },
                        ]
                      : []),
                  ],
                },
              ],
            },
          },
        ],
      }),
    ],
  },
  telegram: {
    name: "Telegram",
    blurb: "A bot that posts to chats",
    fields: [
      secret("token", "Bot token", {
        placeholder: "123456:ABC-DEF…",
        pattern: "^\\d+:[\\w-]{20,}$",
        hint: "From @BotFather",
      }),
      text("chats", "Chat IDs", {
        placeholder: "-1001234567890, @channel",
        hint: "Separate several with commas. Add the bot to each chat first.",
        pattern: "^[\\s,@\\w-]+$",
      }),
      text("thread", "Topic ID", {
        optional: true,
        placeholder: "42",
        pattern: "^\\d+$",
      }),
    ],
    label: (c) => list(c.chats).join(", "),
    build: (c, m) =>
      list(c.chats).map((chat) =>
        json(`https://api.telegram.org/bot${c.token}/sendMessage`, {
          chat_id: chat,
          message_thread_id: c.thread ? Number(c.thread) : undefined,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          text: [
            lines(
              `<b>${htmlTitle(m)}</b>`,
              escapeHtml(noAutolink(clip(m.plain, 1000))),
            ),
            m.fields
              .map(([k, v]) => {
                const value = escapeHtml(noAutolink(clip(v, 200)));
                return `<b>${k}:</b> ${MONO_FIELDS.has(k) ? `<code>${value}</code>` : value}`;
              })
              .join("\n"),
          ]
            .filter(Boolean)
            .join("\n\n"),
        }),
      ),
  },
  ntfy: {
    name: "ntfy",
    blurb: "Push to a topic",
    fields: [
      link("server", "Server", { value: "https://ntfy.sh" }),
      text("topic", "Topic", {
        placeholder: "cap-alerts",
        pattern: "^[\\w-]{1,64}$",
      }),
      secret("token", "Access token", { optional: true, placeholder: "tk_…" }),
      choice("priority", "Priority", PRIORITY),
    ],
    label: (c) => `${host(c.server)}/${c.topic}`,
    build: (c, m) => [
      json(
        `${base(c.server)}/`,
        {
          topic: c.topic,
          title: m.title,
          message: m.details,
          priority: { low: 2, default: 3, high: 4 }[c.priority] ?? 3,
          click: m.link?.url,
        },
        c.token ? { authorization: `Bearer ${c.token}` } : {},
      ),
    ],
  },
  pushover: {
    name: "Pushover",
    blurb: "Push to your devices",
    fields: [
      secret("token", "Application token", { pattern: "^\\w{30}$" }),
      secret("user", "User or group key", { pattern: "^\\w{30}$" }),
      text("device", "Devices", {
        optional: true,
        placeholder: "All devices",
        hint: "Device names, separated by commas",
      }),
      choice("priority", "Priority", PRIORITY),
    ],
    label: (c) => (c.device ? `Pushover, ${c.device}` : "Pushover"),
    build: (c, m) => [
      json("https://api.pushover.net/1/messages.json", {
        token: c.token,
        user: c.user,
        device: c.device || undefined,
        title: clip(m.title, 250),
        message: clip(m.details || m.title, 1024),
        url: m.link?.url,
        url_title: m.link?.label,
        priority: { low: -1, default: 0, high: 1 }[c.priority] ?? 0,
        timestamp: Math.floor(m.at / 1000),
      }),
    ],
  },
  gotify: {
    name: "Gotify",
    blurb: "Push to your Gotify server",
    fields: [
      link("server", "Server", { placeholder: "https://gotify.example.com" }),
      secret("token", "Application token"),
      choice("priority", "Priority", PRIORITY),
    ],
    label: (c) => host(c.server),
    build: (c, m) => [
      json(
        `${base(c.server)}/message`,
        {
          title: m.title,
          message: m.body,
          priority: { low: 2, default: 5, high: 8 }[c.priority] ?? 5,
          extras: m.link
            ? { "client::notification": { click: { url: m.link.url } } }
            : undefined,
        },
        { "x-gotify-key": c.token },
      ),
    ],
  },
  matrix: {
    name: "Matrix",
    blurb: "Post to a room",
    fields: [
      link("server", "Homeserver", { placeholder: "https://matrix.org" }),
      secret("token", "Access token"),
      text("room", "Room ID", {
        placeholder: "!abcdef:matrix.org",
        pattern: "^![\\w.=-]+:[\\w.:-]+$",
        hint: "Room settings > Advanced. Invite the account first.",
      }),
    ],
    label: (c) => c.room,
    build: (c, m) => [
      json(
        `${base(c.server)}/_matrix/client/v3/rooms/${encodeURIComponent(c.room)}/send/m.room.message/cap${m.at}${Math.random().toString(36).slice(2, 8)}`,
        {
          msgtype: "m.notice",
          body: `${m.title}\n${m.body}`,
          format: "org.matrix.custom.html",
          formatted_body: [
            `<b>${htmlTitle(m)}</b>`,
            escapeHtml(noAutolink(m.details)).replace(/\n/g, "<br>"),
          ]
            .filter(Boolean)
            .join("<br>"),
        },
        { authorization: `Bearer ${c.token}` },
        "PUT",
      ),
    ],
  },
  mattermost: {
    name: "Mattermost",
    blurb: "An incoming webhook",
    fields: [
      hookUrl(
        "Webhook URL",
        "https://chat.example.com/hooks/…",
        "^https?://[^/]+/hooks/\\w+",
      ),
      text("channel", "Channel", {
        optional: true,
        placeholder: "town-square",
      }),
    ],
    label: (c) => (c.channel ? `${host(c.url)} #${c.channel}` : host(c.url)),
    build: (c, m) => [
      json(c.url, {
        username: "Cap",
        channel: c.channel || undefined,
        text: lines(
          `#### ${markdownTitle(m, escapeMarkdown(m.title))}`,
          escapeMarkdown(m.plain),
          m.fields.map(([k, v]) => `**${k}:** ${escapeMarkdown(v)}`),
        ),
      }),
    ],
  },
  rocketchat: {
    name: "Rocket.Chat",
    blurb: "An incoming webhook",
    fields: [
      hookUrl(
        "Webhook URL",
        "https://chat.example.com/hooks/…",
        "^https?://[^/]+/hooks/[\\w/-]+",
      ),
      text("channel", "Channel", { optional: true, placeholder: "#general" }),
    ],
    label: (c) => host(c.url),
    build: (c, m) => [
      json(c.url, {
        alias: "Cap",
        channel: c.channel || undefined,
        text: lines(`*${markdownTitle(m, inert(m.title))}*`, inert(m.plain)),
        attachments: m.fields.length
          ? [
              {
                color: `#${hex(COLORS[m.level])}`,
                fields: m.fields.map(([title, value]) => ({
                  title,
                  value: inert(value),
                  short: value.length < 40,
                })),
              },
            ]
          : undefined,
      }),
    ],
  },
  zulip: {
    name: "Zulip",
    blurb: "Post to a channel topic",
    fields: [
      link("server", "Server", {
        placeholder: "https://example.zulipchat.com",
      }),
      text("email", "Bot email", {
        placeholder: "cap-bot@example.zulipchat.com",
      }),
      secret("key", "Bot API key"),
      text("stream", "Channel", { placeholder: "alerts" }),
      text("topic", "Topic", { value: "Cap" }),
    ],
    label: (c) => `#${c.stream} > ${c.topic || "Cap"}`,
    build: (c, m) => [
      form(
        `${base(c.server)}/api/v1/messages`,
        {
          type: "stream",
          to: c.stream,
          topic: c.topic || "Cap",
          content: lines(
            `**${markdownTitle(m, inert(m.title))}**`,
            inert(m.plain),
            m.fields.map(([k, v]) => `**${k}:** ${inert(v)}`),
          ),
        },
        { authorization: basic(c.email, c.key) },
      ),
    ],
  },
  lark: {
    name: "Lark",
    blurb: "A Lark or Feishu bot",
    fields: [
      hookUrl(
        "Webhook URL",
        "https://open.larksuite.com/open-apis/bot/v2/hook/…",
        "^https://open\\.(?:larksuite\\.com|feishu\\.cn)/open-apis/bot/v2/hook/[\\w-]+",
      ),
      secret("sign", "Signing secret", {
        optional: true,
        hint: "Only if signature verification is on for the bot",
      }),
    ],
    label: () => "Lark group",
    build: async (c, m) => {
      const timestamp = String(Math.floor(m.at / 1000));
      let sign;
      if (c.sign) {
        const key = await crypto.subtle.importKey(
          "raw",
          new TextEncoder().encode(`${timestamp}\n${c.sign}`),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        );
        const mac = await crypto.subtle.sign("HMAC", key, new Uint8Array());
        sign = btoa(String.fromCharCode(...new Uint8Array(mac)));
      }
      return [
        json(c.url, {
          ...(sign && { timestamp, sign }),
          msg_type: "post",
          content: {
            post: {
              en_us: {
                title: m.title,
                content: [
                  ...m.details
                    .split("\n")
                    .filter(Boolean)
                    .map((line) => [{ tag: "text", text: line }]),
                  ...(m.link
                    ? [[{ tag: "a", text: m.link.label, href: m.link.url }]]
                    : []),
                ],
              },
            },
          },
        }),
      ];
    },
  },
  pushbullet: {
    name: "Pushbullet",
    blurb: "Push to devices or a channel",
    fields: [
      secret("token", "Access token", { placeholder: "o.…" }),
      text("target", "Send to", {
        optional: true,
        placeholder: "All devices",
        hint: "A device ID, an email address or #channel",
      }),
    ],
    label: (c) => c.target || "All devices",
    build: (c, m) => {
      const t = c.target ?? "";
      const to = t.startsWith("#")
        ? { channel_tag: t.slice(1) }
        : t.includes("@")
          ? { email: t }
          : t
            ? { device_iden: t }
            : {};
      return [
        json(
          "https://api.pushbullet.com/v2/pushes",
          {
            ...(m.link ? { type: "link", url: m.link.url } : { type: "note" }),
            title: m.title,
            body: m.details,
            ...to,
          },
          { "access-token": c.token },
        ),
      ];
    },
  },
  bark: {
    name: "Bark",
    blurb: "Push to an iPhone",
    fields: [
      link("server", "Server", { value: "https://api.day.app" }),
      secret("device", "Device key"),
    ],
    label: (c) => host(c.server),
    build: (c, m) => [
      json(`${base(c.server)}/push`, {
        device_key: c.device,
        title: m.title,
        body: m.details || m.title,
        url: m.link?.url,
        group: "Cap",
      }),
    ],
  },
  join: {
    name: "Join",
    blurb: "Push to Android devices",
    fields: [
      secret("key", "API key"),
      text("devices", "Device IDs", {
        value: "group.all",
        hint: "Separate several with commas",
      }),
    ],
    label: (c) => c.devices,
    build: (c, m) => [
      {
        url: `https://joinjoaomgcd.appspot.com/_ah/api/messaging/v1/sendPush?${new URLSearchParams(
          {
            apikey: c.key,
            deviceIds: list(c.devices).join(","),
            title: m.title,
            text: m.details,
            ...(m.link && { url: m.link.url }),
          },
        )}`,
        method: "GET",
        headers: {},
      },
    ],
  },
  ifttt: {
    name: "IFTTT",
    blurb: "Trigger an applet",
    fields: [
      secret("key", "Webhooks key", {
        hint: "From the Webhooks service settings",
      }),
      text("event", "Event name", {
        placeholder: "cap_alert",
        pattern: "^[\\w-]+$",
      }),
    ],
    label: (c) => c.event,
    build: (c, m) => [
      json(
        `https://maker.ifttt.com/trigger/${encodeURIComponent(c.event)}/with/key/${encodeURIComponent(c.key)}`,
        {
          value1: m.title,
          value2: lines(m.plain, m.link?.url),
          value3: m.footer,
        },
      ),
    ],
  },
  opsgenie: {
    name: "Opsgenie",
    blurb: "Open an alert",
    fields: [
      secret("key", "API key", { hint: "From an API integration" }),
      choice("region", "Region", [
        ["us", "US"],
        ["eu", "EU"],
      ]),
      choice("priority", "Priority", [
        ["P3", "P3, moderate"],
        ["P1", "P1, critical"],
        ["P2", "P2, high"],
        ["P4", "P4, low"],
        ["P5", "P5, informational"],
      ]),
    ],
    label: (c) => `Opsgenie ${c.region === "eu" ? "EU" : "US"}`,
    build: (c, m) => [
      json(
        `https://api.${c.region === "eu" ? "eu." : ""}opsgenie.com/v2/alerts`,
        {
          message: clip(m.title, 130),
          description: clip(m.body, 15000),
          alias: m.alias,
          source: "Cap",
          tags: ["cap"],
          priority: c.priority || "P3",
          details: Object.fromEntries([
            ...m.fields,
            ...(m.link ? [[m.link.label, m.link.url]] : []),
          ]),
        },
        { authorization: `GenieKey ${c.key}` },
      ),
    ],
  },
  pagerduty: {
    name: "PagerDuty",
    blurb: "Trigger an incident",
    fields: [
      secret("key", "Integration key", {
        hint: "From an Events API v2 integration",
        pattern: "^\\w{32}$",
      }),
      choice("severity", "Severity", [
        ["warning", "Warning"],
        ["critical", "Critical"],
        ["error", "Error"],
        ["info", "Info"],
      ]),
    ],
    label: () => "PagerDuty service",
    build: (c, m) => [
      json("https://events.pagerduty.com/v2/enqueue", {
        routing_key: c.key,
        event_action: "trigger",
        dedup_key: m.alias,
        links: m.link ? [{ href: m.link.url, text: m.link.label }] : [],
        payload: {
          summary: clip([m.title, m.plain].filter(Boolean).join(": "), 1024),
          source: m.source,
          severity: c.severity || "warning",
          timestamp: new Date(m.at).toISOString(),
          component: "cap",
          custom_details: Object.fromEntries(m.fields),
        },
      }),
    ],
  },
  twilio: {
    name: "Twilio",
    blurb: "Text message",
    fields: [
      text("sid", "Account SID", { pattern: "^AC[0-9a-fA-F]{32}$" }),
      secret("token", "Auth token"),
      text("from", "From number", {
        placeholder: "+15551234567",
        pattern: "^\\+?[\\d\\s-]{6,}$|^MG[0-9a-fA-F]{32}$",
      }),
      text("to", "To numbers", {
        placeholder: "+15557654321",
        hint: "Separate several with commas. Group events so you don't pay for one text each.",
        pattern: "^[\\d\\s,+-]+$",
      }),
    ],
    label: (c) => list(c.to).join(", "),
    build: (c, m) =>
      list(c.to).map((to) =>
        form(
          `https://api.twilio.com/2010-04-01/Accounts/${c.sid}/Messages.json`,
          {
            To: to,
            ...(c.from.startsWith("MG")
              ? { MessagingServiceSid: c.from }
              : { From: c.from }),
            Body: lines(clip(lines(m.title, m.plain), 1000), m.link?.url),
          },
          { authorization: basic(c.sid, c.token) },
        ),
      ),
  },
  notifiarr: {
    name: "Notifiarr",
    blurb: "Relay to Discord",
    fields: [
      secret("key", "API key"),
      text("channel", "Discord channel ID", { pattern: "^\\d{15,21}$" }),
    ],
    label: (c) => `Channel ${c.channel}`,
    build: (c, m) => {
      const body = JSON.stringify({
        notification: { update: false, name: "Cap", event: "" },
        discord: {
          color: hex(COLORS[m.level]),
          text: {
            title: escapeMarkdown(m.title),
            description: lines(escapeMarkdown(m.plain), m.link?.url),
            fields: m.fields.slice(0, 25).map(([title, value]) => ({
              title,
              text: escapeMarkdown(value),
              inline: true,
            })),
          },
          ids: { channel: "@@channel@@" },
        },
      }).replace('"channel":"@@channel@@"', `"channel":${c.channel}`);
      return [
        {
          url: `https://notifiarr.com/api/v1/notification/passthrough/${encodeURIComponent(c.key)}`,
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        },
      ];
    },
  },
};

export const SERVICE_IDS = Object.keys(WEBHOOK_SERVICES);

const MAX_FIELD = 2000;

export function cleanServiceConfig(service, input, previous = {}) {
  const def = WEBHOOK_SERVICES[service];
  if (!def) return { error: "Pick a service" };
  const config = {};
  for (const f of def.fields) {
    let v = String(input?.[f.key] ?? "").trim();
    if (!v && f.kind === "secret" && previous[f.key]) v = previous[f.key];
    if (!v && f.value) v = f.value;
    if (!v) {
      if (f.optional) continue;
      return { error: `Enter the ${f.label.toLowerCase()}`, field: f.key };
    }
    if (v.length > MAX_FIELD)
      return {
        error: `The ${f.label.toLowerCase()} is too long`,
        field: f.key,
      };
    if (f.kind === "select" && !f.options.some(([o]) => o === v))
      return { error: `Pick a ${f.label.toLowerCase()}`, field: f.key };
    if (f.kind === "url" || f.key === "url") {
      let u;
      try {
        u = new URL(v);
      } catch {
        return {
          error: `Enter a valid ${f.label.toLowerCase()}`,
          field: f.key,
        };
      }
      if (u.protocol !== "https:" && u.protocol !== "http:")
        return {
          error: `The ${f.label.toLowerCase()} must use http or https`,
          field: f.key,
        };
      if (u.username || u.password)
        return {
          error: `Leave credentials out of the ${f.label.toLowerCase()}`,
          field: f.key,
        };
      v = f.kind === "url" ? base(u.toString()) : u.toString();
    }
    if (f.pattern && !new RegExp(f.pattern).test(v))
      return {
        error:
          f.key === "url"
            ? `That doesn't look like a ${def.name} ${f.label.toLowerCase()}`
            : `Check the ${f.label.toLowerCase()}`,
        field: f.key,
      };
    config[f.key] = v;
  }
  return { config };
}

export function serviceUrls(service, config) {
  const def = WEBHOOK_SERVICES[service];
  return (def?.fields ?? [])
    .filter((f) => f.kind === "url" || f.key === "url")
    .map((f) => config[f.key])
    .filter(Boolean);
}

export function publicServiceConfig(service, config = {}) {
  const def = WEBHOOK_SERVICES[service];
  const out = {};
  const secrets = {};
  for (const f of def?.fields ?? []) {
    const v = config[f.key];
    if (v == null) continue;
    if (f.kind === "secret") secrets[f.key] = `${"•".repeat(4)}${v.slice(-4)}`;
    else out[f.key] = v;
  }
  return { config: out, secrets };
}

export const serviceLabel = (service, config = {}) => {
  const def = WEBHOOK_SERVICES[service];
  try {
    return def?.label?.(config) || def?.name || "";
  } catch {
    return def?.name ?? "";
  }
};

export const buildRequests = async (service, config, message) =>
  WEBHOOK_SERVICES[service].build(config, message);
