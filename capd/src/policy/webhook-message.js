import {
  SEND_EVENTS,
  SENSITIVE_EVENTS,
  splitAction,
} from "../account/policy.js";
import { tell } from "./bot-tells.js";
import { botMarks, botName, namedBotId } from "./bots.js";
import { EVENT_LABELS, reasonLabel, SIGNAL_LABELS } from "./reasons.js";
import { KNOWN_AGENTS, SIGNAL_GROUPS } from "./signals.js";
import { SPLIT_LABELS } from "./split-signals.js";

export const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export const lines = (...parts) => parts.flat().filter(Boolean).join("\n");
export const MESSAGE_COLORS = {
  danger: 0xe5484d,
  warning: 0xf5a524,
  info: 0x3e8bff,
};

const OUTCOME_TITLES = {
  block: "Blocked",
  fail: "Failed",
  limit: "Rate limited",
  pass: "Passed",
};
const TYPE_NAMES = {
  challenge: "challenge",
  redeem: "solve",
  siteverify: "token check",
};

const place = (e) => [e.city, e.country].filter(Boolean).join(", ");

const FLAG_TEXT = {
  ...SPLIT_LABELS,
  ...Object.fromEntries(
    SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id, text]) => [id, text])),
  ),
};
const AGENT_TEXT = Object.fromEntries(KNOWN_AGENTS);
const agentText = (id) => AGENT_TEXT[id] ?? id;
const flagText = (id, names) =>
  id.startsWith("account:")
    ? reasonLabel(id.slice(8))
    : id.startsWith("rule:")
      ? ruleText(id.slice(5), names)
      : ["method:", "factor:", "auth:", "trigger:"].some((p) =>
            id.startsWith(p),
          ) ||
          (id.startsWith("signal:") && SIGNAL_LABELS[id.slice(7)])
        ? reasonLabel(id)
        : id.startsWith("account_observe:")
          ? "Would have asked for a code"
          : (FLAG_TEXT[id] ?? names?.[id.replace(/^signal:/, "")] ?? id);

export const flagLabel = (flag, names) => flagText(flag, names);

const ACCOUNT_EVENTS = {
  ...EVENT_LABELS,
  signup: "Signup",
  custom: "Account action",
};

const PROOF_TEXT = {
  passkey: "a passkey",
  security_key: "a security key",
  totp: "an authenticator app",
  push: "a push approval",
  sms: "an SMS code",
  email: "an email link or code",
  recovery_codes: "a recovery code",
};

function accountTitle(e) {
  const { event, name: custom, step, detail: reason } = splitAction(e.action);
  const name = custom
    ? `Custom event ${custom}`
    : (ACCOUNT_EVENTS[event] ?? "Account action");
  const ask = event === "signup" ? "an email confirmation" : "a code";
  const code = e.flags?.includes("factor:sms") ? "SMS code" : "Email code";
  if (step === "stepup")
    return e.outcome === "pass"
      ? `${code} confirmed`
      : `Wrong ${code.toLowerCase()}`;
  if (step === "stepup_refused") return "SMS code refused: possible toll fraud";
  if (step === "trusted" || e.flags?.includes("account:proof")) {
    const factor =
      PROOF_TEXT[e.flags?.find((f) => f.startsWith("factor:"))?.slice(7)];
    return factor
      ? `${name} proven with ${factor}`
      : `${name}, second factor confirmed`;
  }
  if (step === "failed")
    return reason && reason !== "other"
      ? `${name} failed: ${reasonLabel(reason).toLowerCase()}`
      : `${name} failed`;
  if (e.outcome === "challenge")
    return SEND_EVENTS.includes(event)
      ? `${name} held`
      : SENSITIVE_EVENTS.includes(event)
        ? `${name} from an unproven browser`
        : `${name} asked for ${ask}`;
  if (e.flags?.some((f) => f.startsWith("account_observe:")))
    return SEND_EVENTS.includes(event)
      ? `${name} would have been held`
      : `${name} would have been asked for ${ask}`;
  if (e.outcome === "block") return `${name} denied by a rule`;
  if (SENSITIVE_EVENTS.includes(event) && step === "attempt")
    return `${name} allowed`;
  return step === "succeeded" ? `${name} succeeded` : `${name} checked`;
}

const ATTACKS = [
  ["account:site_stuffing", "Credential stuffing"],
  ["account:site_under_attack", "Login attack"],
  ["account:network_many_accounts", "One network trying many accounts"],
  [
    "account:network_unknown_accounts",
    "One network trying accounts that don't exist",
  ],
  ["account:password_spray", "Password spray"],
  ["account:ip_many_accounts", "One IP trying many accounts"],
];

const SEND_REASONS = [
  "account_many_sends",
  "ip_many_send_accounts",
  "ip_many_sends",
  "sms_toll_fraud",
  "phone_many_sms",
  "phone_paid_number",
];

const ipText = (e) => e.ip && (place(e) ? `${e.ip} (${place(e)})` : e.ip);

const plainLabel = (v) =>
  String(v ?? "")
    .replace(/[<>&[\]()*`|\r\n]/g, "")
    .replace(/@(?=everyone|here|channel|all\b)/gi, "@\u200b")
    .slice(0, 80);

const accountText = (e) => {
  if (!e.account) return "";
  const label = plainLabel(e.account_label);
  const account = String(e.account).slice(0, 80);
  return label ? `${label} (${account})` : account;
};
const reasonText = (r, names) =>
  r?.startsWith("signal:") ? flagText(r.slice(7), names) : reasonLabel(r);

const DID = {
  block: "was blocked",
  pass: "was allowed",
  fail: "failed",
  limit: "was rate limited",
};
const botIdOf = (e) =>
  e.type === "redeem" ? namedBotId(e.flags, e.outcome) : null;
const what = (e) =>
  e.outcome === "pass" && (e.agent || e.flags?.length)
    ? "was flagged"
    : (DID[e.outcome] ?? `had the outcome ${e.outcome}`);

function eventTitle(e) {
  if (e.type === "account") return accountTitle(e);
  if (e.type === "redeem" && e.agent)
    return `AI agent ${agentText(e.agent)} ${what(e)}`;
  if (e.agent) return `AI agent: ${agentText(e.agent)}`;
  const bot = botIdOf(e);
  if (bot) return `Signal cluster ${botName(bot)} ${what(e)}`;
  return plainTitle(e);
}

function kindTitle(e) {
  if (e.type === "account") return accountTitle(e);
  if (e.agent) return `AI agent: ${agentText(e.agent)}`;
  return plainTitle(e);
}

function plainTitle(e) {
  if (e.type === "redeem" && e.outcome === "pass" && e.flags?.length)
    return "Solve with risk flags";
  return `${OUTCOME_TITLES[e.outcome] ?? e.outcome} ${TYPE_NAMES[e.type] ?? e.type ?? "event"}`;
}

const ruleText = (id, names) =>
  names?.[id] ? `Rule "${names[id]}"` : `Rule ${id}`;

const some = (list, max = 4) =>
  list.length > max
    ? `${list.slice(0, max).join("; ")}; and ${list.length - max} more`
    : list.join("; ");

function eventFields(e, names) {
  const marks = botMarks(botIdOf(e));
  return [
    ["Account", accountText(e)],
    ["Reason", e.rule ? ruleText(e.rule, names) : reasonText(e.reason, names)],
    ["Detected", tell(marks)],
    ["IP", ipText(e)],
    ["Network", e.asn_org],
    ["Site", e.origin],
    ["Browser", [e.browser, e.os].filter(Boolean).join(" on ")],
    [
      "Flags",
      marks.length ? "" : some((e.flags ?? []).map((f) => flagText(f, names))),
    ],
    ["Score", e.score == null ? "" : Number(e.score).toFixed(2)],
  ].filter(([, v]) => v);
}

const counts = (rows, pick) => {
  const m = new Map();
  for (const r of rows) {
    const k = pick(r);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, n]) => `${k} (${n})`)
    .join(", ");
};

const HOUR = 3_600_000;
const eventPath = (sk, e) => {
  if (!e.id || e.id === "test") return ["View events", `/keys/${sk}/events`];
  const at = e.ts ?? Date.now();
  return [
    "View event",
    `/keys/${sk}/events?q=${encodeURIComponent(e.id)}&from=${at - HOUR}&to=${at + HOUR}`,
  ];
};
const eventLevel = (e) =>
  e.outcome === "block"
    ? "danger"
    : e.flags?.includes("account:proof") || e.action?.endsWith(":trusted")
      ? "info"
      : "warning";

export function formatMessage(payload, { keyName, dashboard, ruleNames } = {}) {
  const finish = (m) => finished(m, dashboard);
  if (payload.type === "cap.update" || payload.type === "cap.security") {
    const advisories = payload.advisories ?? [];
    const security = payload.type === "cap.security";
    const prefix = payload.test ? "Test: " : "";
    const latest = payload.latest?.version;
    return finish({
      title: security
        ? `${prefix}${advisories.length === 1 ? "A security advisory affects" : `${advisories.length} security advisories affect`} capd ${payload.current}`
        : `${prefix}capd ${latest} is out`,
      plain: security
        ? advisories
            .slice(0, 5)
            .map(
              (a) =>
                `${a.severity ? `${a.severity[0].toUpperCase()}${a.severity.slice(1)}: ` : ""}${a.summary}${a.fixedIn ? ` Fixed in ${a.fixedIn}.` : ""}`,
            )
            .join("\n")
        : "",
      fields: [
        ["Installed", payload.current],
        ["Latest", latest],
      ],
      paths: [
        advisories.length === 1 && ["Read the advisory", advisories[0].url],
        !security && ["Read the release notes", payload.latest?.url],
        ["Open Cap", "/settings/about"],
        ["Read the release notes", payload.latest?.url],
      ],
      level: security ? "danger" : "info",
      at: Date.now(),
      footer: "Cap update check",
      source: "capd",
      alias: `capd-${payload.type}-${latest ?? advisories.map((a) => a.id).join("-")}`,
    });
  }
  if (payload.type === "cap.config_changed") {
    const c = payload.change ?? {};
    const d = c.detail ?? {};
    const rules = [
      ...(d.added ?? []).map((n) => `added ${n}`),
      ...(d.removed ?? []).map((n) => `removed ${n}`),
      ...(d.changed ?? []).map((r) => `changed ${r.name}`),
    ];
    return finish({
      title: `${payload.test ? "Test: " : ""}${payload.summary}`,
      plain: "",
      fields: [
        ["Device", c.actor?.device],
        ["Site key", c.keyName || c.siteKey],
        ["Revision", d.revision ? String(d.revision) : ""],
        ["Rules", rules.slice(0, 10).join(", ")],
        [
          "Settings",
          (d.changes ?? [])
            .slice(0, 10)
            .map((x) => x.field)
            .join(", "),
        ],
      ].filter(([, v]) => v),
      level: c.kind === "access" || c.kind === "apikeys" ? "warning" : "info",
      at: payload.at ?? Date.now(),
      footer: c.siteKey ? `Cap, ${c.keyName || c.siteKey}` : "Cap, this server",
      source: "capd",
      alias: `capd-config-${c.id ?? payload.at}`,
      paths: [
        [
          "View history",
          c.siteKey ? `/keys/${c.siteKey}/audit` : "/settings/history",
        ],
      ],
    });
  }
  if (payload.type === "cap.instance") {
    const a = payload.actor;
    const who = !a
      ? ""
      : a.type === "mcp"
        ? `MCP app ${a.name || "unnamed"}`
        : a.type === "api"
          ? `API key ${a.name || a.id || ""}`.trim()
          : a.name || "Dashboard";
    const failed = payload.trigger === "login_failed";
    return finish({
      title: `${payload.test ? "Test: " : ""}${payload.summary}`,
      plain: "",
      fields: [
        ["By", who],
        ["List", payload.list?.name],
        [
          "Entries",
          payload.items?.map((i) => `${i.kind} ${i.value}`).join(", "),
        ],
        ["Site key", payload.keyName || payload.siteKey],
        ["IP", payload.ip],
        ["Browser", payload.ua],
      ].filter(([, v]) => v),
      level: failed || payload.trigger === "access" ? "warning" : "info",
      at: payload.at ?? Date.now(),
      footer: "Cap, this server",
      source: "capd",
      alias: `capd-${payload.trigger}-${payload.at ?? Date.now()}`,
      paths: [
        payload.trigger === "login" || failed
          ? ["Review sessions", "/settings/active-sessions"]
          : payload.trigger === "list_items"
            ? [
                "View list",
                payload.list?.siteKey
                  ? `/keys/${payload.list.siteKey}/lists/${encodeURIComponent(payload.list.id)}`
                  : "/lists",
              ]
            : [
                "View history",
                payload.siteKey
                  ? `/keys/${payload.siteKey}/audit`
                  : "/settings/history",
              ],
      ],
    });
  }
  const several = payload.site_keys?.length > 1;
  const key = several
    ? `${payload.site_keys.length} site keys`
    : keyName || payload.site_key;
  const footer = `Cap, ${key}`;
  const source = key;
  const sk = payload.site_key;
  if (payload.type === "cap.bot_new") {
    const e = payload.event ?? {};
    const { id, name } = payload.bot;
    return finish({
      title: `${payload.test ? "Test: " : ""}New signal cluster ${name} ${what(e)} on ${key}`,
      plain: "",
      fields: [
        ...eventFields(e, ruleNames),
        [
          "History checked",
          payload.checked_days < 90 ? `${payload.checked_days} days` : "",
        ],
      ],
      level: eventLevel(e),
      at: e.ts ?? Date.now(),
      footer,
      source,
      alias: `cap-${sk}-bot-${id}`,
      paths: [["View bot", `/keys/${sk}/bots?bot=${id}`]],
    });
  }
  if (payload.type === "cap.entity") {
    const rows = payload.entities ?? [];
    const n = rows.length;
    const verb = {
      entity_blocked: "Blocked",
      entity_unblocked: "Unblocked",
      entity_challenged: "Asking for a code from",
    }[payload.trigger];
    const kinds = { user: "user", email: "user", device: "device", ip: "IP" };
    const first = rows[0];
    return finish({
      title: `${payload.test ? "Test: " : ""}${verb} ${n === 1 ? `${kinds[first?.kind] ?? "entry"} ${plainLabel(first?.label || first?.value)}` : `${n} entries`} on ${key}`,
      plain: first?.note ?? "",
      fields: [
        [
          "Entries",
          rows
            .slice(0, 10)
            .map((r) => plainLabel(r.label || r.value))
            .join(", "),
        ],
        ["By", first?.by],
      ].filter(([, v]) => v),
      level: payload.trigger === "entity_unblocked" ? "info" : "warning",
      at: payload.at ?? Date.now(),
      footer,
      source,
      alias: `cap-${payload.site_key}-${payload.trigger}-${payload.at ?? Date.now()}`,
      paths: [["View blocks", `/keys/${sk}/lists?view=blocked`]],
    });
  }
  if (payload.type === "cap.review") {
    const r = payload.run;
    const users = (n) => `${n} ${n === 1 ? "user" : "users"}`;
    return finish({
      title: `${payload.test ? "Test: " : ""}${r.error ? `The review agent stopped on ${key}` : `The review agent looked at ${users(r.looked)} on ${key}`}`,
      plain: r.error ?? "",
      fields: [
        ["Block", r.block],
        ["Ask for a code", r.challenge],
        ["Mark safe", r.allow],
        ["Unsure", r.unsure],
        ["Decided by itself", r.applied],
        ["Still waiting", r.left],
        [
          "Users",
          (r.sample ?? [])
            .filter((s) => s.decision === "block" || s.decision === "challenge")
            .map((s) => `${plainLabel(s.label) || s.account}: ${s.reason}`)
            .join("\n"),
        ],
      ]
        .filter(([, v]) => v)
        .map(([name, v]) => [name, String(v)]),
      level: r.error ? "warning" : "info",
      at: r.at,
      footer,
      source,
      alias: `cap-${sk}-review-${r.at}`,
      paths: [["Open Review", `/keys/${sk}/review`]],
    });
  }
  if (payload.type === "cap.digest") {
    const rows = payload.events ?? [];
    const n = payload.count ?? rows.length;
    const minutes = Math.max(
      1,
      Math.round((payload.to - payload.from) / 60000),
    );
    const title = `${n} ${n === 1 ? "event" : "events"} in the last ${minutes === 1 ? "minute" : `${minutes} minutes`}`;
    const fields = [
      ["What", counts(rows, kindTitle)],
      [
        "Reasons",
        counts(rows, (e) =>
          e.rule
            ? ruleText(e.rule, ruleNames)
            : reasonText(e.reason, ruleNames),
        ),
      ],
      ["Accounts", counts(rows, accountText)],
      ["Countries", counts(rows, (e) => e.country)],
      ["Networks", counts(rows, (e) => e.asn_org)],
      ["Sites", counts(rows, (e) => e.origin)],
      ["Site key", key],
    ].filter(([, v]) => v);
    const plain =
      n > rows.length ? `Counts cover the first ${rows.length}.` : "";
    return finish({
      title,
      plain,
      fields,
      level: rows.some((e) => e.outcome === "block") ? "danger" : "warning",
      at: payload.to,
      footer,
      source,
      alias: `cap-${payload.site_key}-digest-${payload.to}`,
      paths: [
        [
          "View events",
          `/keys/${sk}/events?from=${payload.from}&to=${payload.to}`,
        ],
      ],
    });
  }
  if (payload.type === "cap.account_attack") {
    const e = payload.event ?? {};
    const kind =
      ATTACKS.find(([f]) => e.flags?.includes(f))?.[1] ?? "Login attack";
    return finish({
      title: `${kind} on ${key}`,
      plain: "",
      fields: [
        ["Example account", accountText(e)],
        ["Network", e.asn_org],
        ["IP", ipText(e)],
        [
          "Signals",
          e.flags?.length
            ? e.flags.map((f) => flagText(f, ruleNames)).join("; ")
            : "",
        ],
      ].filter(([, v]) => v),
      level: "danger",
      at: e.ts ?? Date.now(),
      footer,
      source,
      alias: `cap-${payload.site_key}-attack-${Math.floor((e.ts ?? Date.now()) / 900_000)}`,
      paths: [eventPath(sk, e)],
    });
  }
  if (payload.type === "cap.account_sms_fraud") {
    const e = payload.event ?? {};
    const [event] = (e.action ?? "").split(":");
    return finish({
      title: `Possible SMS toll fraud on ${key}`,
      plain: "",
      fields: [
        ["Example account", accountText(e)],
        ["Request", ACCOUNT_EVENTS[event]],
        ["Network", e.asn_org],
        ["IP", ipText(e)],
      ].filter(([, v]) => v),
      level: "danger",
      at: e.ts ?? Date.now(),
      footer,
      source,
      alias: `cap-${payload.site_key}-sms-fraud-${Math.floor((e.ts ?? Date.now()) / 900_000)}`,
      paths: [eventPath(sk, e)],
    });
  }
  if (payload.type === "cap.account_send_held") {
    const e = payload.event ?? {};
    const [event] = (e.action ?? "").split(":");
    const why = SEND_REASONS.find(
      (r) => e.reason === r || e.flags?.includes(`account:${r}`),
    );
    const sms = e.flags?.includes("method:sms_otp");
    const observed = e.outcome !== "challenge";
    return finish({
      title: `${sms ? "SMS" : "Email"} bombing on ${key}`,
      plain: "",
      fields: [
        ["Example account", accountText(e)],
        ["Request", ACCOUNT_EVENTS[event]],
        ["Reason", why && reasonLabel(why)],
        [
          "Action",
          observed ? "None, observe mode" : "Told your site not to send",
        ],
        ["Network", e.asn_org],
        ["IP", ipText(e)],
      ].filter(([, v]) => v),
      level: "warning",
      at: e.ts ?? Date.now(),
      footer,
      source,
      alias: `cap-${payload.site_key}-send-held-${Math.floor((e.ts ?? Date.now()) / 900_000)}`,
      paths: [eventPath(sk, e)],
    });
  }
  const e = payload.event ?? {};
  const test = payload.type === "cap.test";
  return finish({
    title: `${test ? "Test: " : ""}${eventTitle(e)}`,
    plain: "",
    fields: [...eventFields(e, ruleNames), ["Site key", key]],
    level: eventLevel(e),
    at: e.ts ?? Date.now(),
    footer,
    source,
    alias: `cap-${e.id ?? "test"}`,
    paths: [eventPath(sk, e)],
  });
}

const VALUE_MAX = 400;
function finished({ paths = [], ...m }, dashboard) {
  const [label, path] =
    paths.find((p) => p?.[1] && (dashboard || /^https?:/.test(p[1]))) ?? [];
  const link = path && {
    label,
    url: (path.startsWith("/") ? `${dashboard}#${path}` : path).replace(
      /[()|<>\s]/g,
      (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
    ),
  };
  const fields = m.fields
    .filter(([, v]) => v)
    .map(([k, v]) => [k, clip(String(v).replace(/\s+/g, " "), VALUE_MAX)]);
  const details = lines(
    m.plain,
    fields.map(([k, v]) => `${k}: ${v}`),
  );
  return {
    ...m,
    fields,
    link,
    details,
    body: lines(details, link?.url),
  };
}
