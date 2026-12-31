import { randomBytes } from "node:crypto";
import { db } from "#db";
import { cleanEmail } from "../people/store.js";
import { pinnedFetch } from "../policy/webhooks.js";
import { openSecret, sealSecret } from "../secret-box.js";
import { addressIn, MAIL_SERVICES } from "./services.js";

const KEY = "settings:email";
export const MAIL_SCOPE = "@email";
const TIMEOUT_MS = 15_000;

const stored = async () => {
  const raw = await db.get(KEY);
  return raw ? JSON.parse(raw) : null;
};

async function readMail() {
  const saved = await stored();
  if (!saved) return null;
  const opened = openSecret(MAIL_SCOPE, saved.sealed);
  if (opened === null) return null;
  return {
    service: saved.service,
    from: saved.from,
    config: { ...saved.config, ...JSON.parse(opened) },
  };
}

export const mailReady = async () => !!(await readMail());

export async function publicMail() {
  const [saved, open] = await Promise.all([stored(), readMail()]);
  return {
    service: saved?.service ?? null,
    from: saved?.from ?? "",
    config: saved?.config ?? {},
    ready: !!open,
    held:
      MAIL_SERVICES[saved?.service]?.fields
        .filter((f) => f.kind === "secret" && open?.config[f.key])
        .map((f) => f.key) ?? [],
    ...(open?.config.signingSecret && {
      signingSecret: `${open.config.signingSecret.slice(0, 10)}…`,
    }),
    services: Object.entries(MAIL_SERVICES).map(([id, { name, fields }]) => ({
      id,
      name,
      fields,
    })),
  };
}

const clean = (value) =>
  String(value ?? "")
    .trim()
    .slice(0, 500);

export async function cleanMail(input) {
  const service = Object.hasOwn(MAIL_SERVICES, input.service)
    ? MAIL_SERVICES[input.service]
    : null;
  if (!service) return { error: "Pick how to send email.", field: "service" };
  const from = clean(input.from);
  if (/[\r\n]/.test(from) || !cleanEmail(addressIn(from)))
    return {
      error: "Enter the address emails come from, such as cap@example.com.",
      field: "from",
    };
  const before = await readMail();
  const same = before?.service === input.service ? before.config : {};
  const config = {};
  for (const { key, label, kind, optional, pattern } of service.fields) {
    const given = clean(input.config?.[key]);
    const value = given || (kind === "secret" ? (same[key] ?? "") : "");
    if (!value && !optional)
      return { error: `${label} is missing.`, field: key };
    if (value && pattern && !new RegExp(pattern).test(value))
      return { error: `${label} doesn't look right.`, field: key };
    if (value) config[key] = value;
  }
  const moved = (key) => same[key] !== undefined && same[key] !== config[key];
  if (
    input.service === "smtp" &&
    (moved("host") || moved("port") || moved("username")) &&
    config.password &&
    !clean(input.config?.password)
  )
    return {
      error: "Enter the password again, because the server changed.",
      field: "password",
    };
  if (input.service === "smtp") {
    const port = Number(config.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return { error: "Enter a port, such as 587.", field: "port" };
    if (!/^[\w.:[\]-]+$/.test(config.host))
      return { error: "Enter a server name.", field: "host" };
  }
  if (input.service === "webhook") {
    if (!URL.canParse(config.url) || !config.url.startsWith("https://"))
      return {
        error: "Enter an address that starts with https://",
        field: "url",
      };
    config.signingSecret =
      (!moved("url") && same.signingSecret) ||
      `whsec_${randomBytes(24).toString("base64url")}`;
  }
  return {
    mail: { service: input.service, from, config },
    ...(config.signingSecret !== same.signingSecret && {
      signingSecret: config.signingSecret,
    }),
  };
}

export async function saveMail(mail) {
  if (!mail) return db.del(KEY);
  const secrets = new Set([
    "signingSecret",
    ...MAIL_SERVICES[mail.service].fields
      .filter((f) => f.kind === "secret")
      .map((f) => f.key),
  ]);
  const part = (keep) =>
    Object.fromEntries(
      Object.entries(mail.config).filter(([k]) => secrets.has(k) === keep),
    );
  await db.set(
    KEY,
    JSON.stringify({
      service: mail.service,
      from: mail.from,
      config: part(false),
      sealed: sealSecret(MAIL_SCOPE, JSON.stringify(part(true))),
    }),
  );
}

const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const htmlOf = ({ lines, button, footer }) =>
  `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#fff;color:#111;font:16px/1.5 -apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"><div style="max-width:480px;margin:0 auto">${lines
    .map((l) => `<p style="margin:0 0 16px">${escapeHtml(l)}</p>`)
    .join(
      "",
    )}${button ? `<p style="margin:24px 0"><a href="${escapeHtml(button.url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#0b7fda;color:#fff;font-weight:600;text-decoration:none">${escapeHtml(button.label)}</a></p>` : ""}${footer ? `<p style="margin:0;color:#666;font-size:14px">${escapeHtml(footer)}</p>` : ""}</div></body></html>`;

const textOf = ({ lines, button, footer }) =>
  [...lines, button && `${button.label}: ${button.url}`, footer]
    .filter(Boolean)
    .join("\n\n");

async function sendSmtp({ config, from }, message) {
  const { createTransport } = await import("nodemailer");
  const port = Number(config.port);
  const transport = createTransport({
    host: config.host,
    port,
    secure: port === 465,
    requireTLS: !!config.username && port !== 465,
    ...(config.username && {
      auth: { user: config.username, pass: config.password ?? "" },
    }),
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    await transport.sendMail({ from, ...message });
  } finally {
    transport.close();
  }
}

export async function sendMail({ to, subject, ...content }, mail) {
  const using = mail ?? (await readMail());
  if (!using) throw new Error("Email isn't set up on this server.");
  const message = {
    to,
    subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200),
    text: textOf(content),
    html: htmlOf(content),
  };
  if (using.service === "smtp") return sendSmtp(using, message);
  const { url, init, pinned } = MAIL_SERVICES[using.service].request(
    using.config,
    { ...message, from: using.from },
  );
  const res = await (pinned ? pinnedFetch : fetch)(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...init,
  });
  const answer = (await res.text().catch(() => "")).slice(0, 300);
  if (!res.ok)
    throw new Error(
      `${MAIL_SERVICES[using.service].name} answered ${res.status}${answer ? `: ${answer}` : ""}`,
    );
}
