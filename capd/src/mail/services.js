import { createHmac } from "node:crypto";

const text = (key, label, extra) => ({ key, label, kind: "text", ...extra });
const secret = (key, label, extra) => ({
  key,
  label,
  kind: "secret",
  ...extra,
});

const json = (url, body, headers) => ({
  url,
  init: {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  },
});

const addressIn = (from) => /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from.trim();
const nameIn = (from) =>
  /^\s*"?([^"<]*?)"?\s*<[^<>]+>\s*$/.exec(from)?.[1] ?? "";

export const MAIL_SERVICES = {
  smtp: {
    name: "SMTP",
    fields: [
      text("host", "Server", { placeholder: "smtp.example.com" }),
      text("port", "Port", { placeholder: "587" }),
      text("username", "Username", { optional: true }),
      secret("password", "Password", { optional: true }),
    ],
  },
  resend: {
    name: "Resend",
    fields: [secret("apiKey", "API key", { placeholder: "re_…" })],
    request: (c, m) =>
      json(
        "https://api.resend.com/emails",
        {
          from: m.from,
          to: [m.to],
          subject: m.subject,
          text: m.text,
          html: m.html,
        },
        { authorization: `Bearer ${c.apiKey}` },
      ),
  },
  postmark: {
    name: "Postmark",
    fields: [secret("serverToken", "Server token")],
    request: (c, m) =>
      json(
        "https://api.postmarkapp.com/email",
        {
          From: m.from,
          To: m.to,
          Subject: m.subject,
          TextBody: m.text,
          HtmlBody: m.html,
          MessageStream: "outbound",
        },
        {
          "x-postmark-server-token": c.serverToken,
          accept: "application/json",
        },
      ),
  },
  cloudflare: {
    name: "Cloudflare Email Service",
    fields: [
      text("accountId", "Account ID", { pattern: "^[0-9a-f]{32}$" }),
      secret("apiToken", "API token"),
    ],
    request: (c, m) =>
      json(
        `https://api.cloudflare.com/client/v4/accounts/${c.accountId}/email/sending/send`,
        {
          from: nameIn(m.from)
            ? { address: addressIn(m.from), name: nameIn(m.from) }
            : addressIn(m.from),
          to: m.to,
          subject: m.subject,
          text: m.text,
          html: m.html,
        },
        { authorization: `Bearer ${c.apiToken}` },
      ),
  },
  webhook: {
    name: "Your own webhook",
    fields: [
      text("url", "URL", { placeholder: "https://example.com/send-email" }),
    ],
    request: (c, m) => {
      const body = JSON.stringify({ type: "email", ...m });
      const at = Math.floor(Date.now() / 1000);
      const signed = createHmac("sha256", c.signingSecret)
        .update(`${at}.${body}`)
        .digest("hex");
      return {
        url: c.url,
        pinned: true,
        init: {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cap-signature": `t=${at},v1=${signed}`,
          },
          body,
        },
      };
    },
  },
};

export { addressIn };
