import { accountPeople } from "../../lib/account-labels.svelte.js";
import { compact, trend } from "../../lib/format.js";
import { app, navigate, openEvents } from "../../lib/state.svelte.js";
import { KEY_TABS } from "../keyTabs.js";

export const SCORES = [
  ["account_takeover", "Takeover", "risk_ato"],
  ["account_abuse", "Abuse", "risk_abuse"],
  ["bot", "Bot", "bot"],
];

export const SCORE_MEANINGS = {
  user: {
    account_takeover:
      "How likely it is that someone other than the owner is signing in to this account.",
    account_abuse:
      "How likely it is that this account is fake, a bulk signup or used for fraud.",
    bot: "How likely it is that a script, not a person, drove this account's latest request.",
  },
  device: {
    account_takeover:
      "How likely it is that this device is signing in to accounts that aren't its own.",
    account_abuse:
      "How likely it is that this device is making fake or bulk accounts.",
    bot: "How likely it is that this device is automated, like a headless browser or an HTTP library.",
  },
};

export const scoreTone = (v) =>
  v == null
    ? "text-faint-foreground"
    : v >= 70
      ? "text-destructive"
      : v >= 40
        ? "text-warning"
        : "text-foreground";

export const scoreWord = (v) =>
  v == null ? "No score yet" : v >= 70 ? "High" : v >= 40 ? "Elevated" : "Low";

const BROWSER_NAMES = {
  HeadlessChrome: "Headless Chrome",
  "Non-browser": "Script or HTTP client",
  Other: "Unknown browser",
};

export const deviceName = (d) => {
  const browser = BROWSER_NAMES[d?.browser] ?? d?.browser;
  if (d?.browser === "Non-browser" && d?.os) return `HTTP client on ${d.os}`;
  if (browser && d?.os) return `${browser} on ${d.os}`;
  return browser || (d?.os ? `Unknown browser on ${d.os}` : "Unknown browser");
};

export const RANGES = [
  { id: "24h", short: "1d", label: "Past day", long: "the last 24 hours" },
  { id: "7d", short: "7d", label: "Past 7 days", long: "the last 7 days" },
  { id: "30d", short: "30d", label: "Past 30 days", long: "the last 30 days" },
  { id: "90d", short: "90d", label: "Past 90 days", long: "the last 90 days" },
];

export const openUser = (account) =>
  navigate({
    view: "key",
    siteKey: app.key.siteKey,
    tab: "users",
    id: account,
  });

export const openDevice = (fp) =>
  navigate({ view: "key", siteKey: app.key.siteKey, tab: "devices", id: fp });

export const openIp = (ip) =>
  navigate({ view: "key", siteKey: app.key.siteKey, tab: "ips", id: ip });

export const drill = (filters) => {
  if (!KEY_TABS.some((t) => t.id === "explore")) return openEvents(filters);
  const siteKey = app.key.siteKey;
  const q = new URLSearchParams();
  for (const f of filters) {
    if (f.startsWith("range:")) q.set("range", f.slice(6));
    else if (f.startsWith("window:")) {
      const [from, to] = f.slice(7).split("-");
      q.set("from", from);
      q.set("to", to);
    } else q.append("f", f);
  }
  navigate({ view: "key", siteKey, tab: "explore" });
  history.replaceState(null, "", `#/keys/${siteKey}/explore?${q}`);
};

export const fullDate = (ts) =>
  ts
    ? new Date(ts).toLocaleDateString(undefined, {
        year:
          new Date(ts).getFullYear() === new Date().getFullYear()
            ? undefined
            : "numeric",
        month: "short",
        day: "numeric",
      })
    : "Unknown";

export function downloadJson(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export const fillBins = (series, { from, to, bucket }, keys) => {
  const byTime = new Map((series ?? []).map((b) => [b.b, b]));
  const out = [];
  for (let t = Math.floor(from / bucket) * bucket; t < to; t += bucket)
    out.push(
      byTime.get(t) ??
        Object.fromEntries([["b", t], ...keys.map((k) => [k, 0])]),
    );
  return out;
};

export const changeOf = (cur, prev, badUp) => {
  const t = trend(cur, prev);
  if (!t) return { text: "No change", tone: "text-muted-foreground" };
  if (t.text === "New")
    return { text: "New this period", tone: "text-muted-foreground" };
  if (t.dir === "flat")
    return { text: "Same as before", tone: "text-muted-foreground" };
  const big = cur > prev * 10;
  return {
    text: big
      ? `Up from ${compact(prev)}`
      : `${t.dir === "up" ? "Up" : "Down"} ${t.text}`,
    tone:
      badUp == null
        ? "text-muted-foreground"
        : (t.dir === "up") === badUp
          ? "text-destructive"
          : "text-success",
  };
};

export const initial = (text) =>
  String(text || "?")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .charAt(0)
    .toUpperCase() || "?";

export const userName = (label, account, name) => {
  const known = account ? accountPeople[account.slice(0, 16)] : null;
  return name || known?.name || label || known?.label || "Unknown user";
};

export const userDetail = (label, account, name) => {
  const known = account ? accountPeople[account.slice(0, 16)] : null;
  const shown = userName(label, account, name);
  const email = label || known?.label;
  return email && email !== shown ? email : null;
};

export const plural = (n, one, many = `${one}s`) =>
  `${compact(n)} ${n === 1 ? one : many}`;

export const joinWords = (words) =>
  words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

export const SESSION_GAP = 30 * 60 * 1000;

export const sessionsOf = (events, by) => {
  const out = [];
  const open = new Map();
  for (const e of [...events].sort((a, b) => b.ts - a.ts)) {
    const key = e[by] ?? "";
    const s = open.get(key);
    if (s && s.from - e.ts <= SESSION_GAP) {
      s.events.push(e);
      s.from = e.ts;
      continue;
    }
    const next = { id: e.id, key, from: e.ts, to: e.ts, events: [e] };
    open.set(key, next);
    out.push(next);
  }
  return out.sort((a, b) => b.from - a.from);
};

const EVENT_WORDS = [
  ["login:succeeded", "successful login", "successful logins"],
  ["login:failed", "failed login", "failed logins"],
  ["login:attempt", "login attempt", "login attempts"],
  ["profile_update", "profile change", "profile changes"],
  ["profile_reset", "profile reset", "profile resets"],
  [
    "password_reset_request",
    "password reset request",
    "password reset requests",
  ],
  ["signup:succeeded", "signup", "signups"],
  ["signup:failed", "failed signup", "failed signups"],
  ["signup:attempt", "signup attempt", "signup attempts"],
  ["transaction", "transaction", "transactions"],
  ["challenge", "challenge", "challenges"],
  ["logout", "logout", "logouts"],
];

const wordsOf = (action) => {
  const [event, step] = String(action ?? "").split(":");
  const at = EVENT_WORDS.findIndex(
    ([k]) => k === `${event}:${step}` || k === event,
  );
  return at < 0
    ? [EVENT_WORDS.length, "other event", "other events"]
    : [at, EVENT_WORDS[at][1], EVENT_WORDS[at][2]];
};

export const describeEvents = (events) => {
  const counts = new Map();
  const results = new Map();
  for (const e of events) {
    const [event, step] = String(e.action ?? "").split(":");
    if (step === "succeeded" || step === "failed")
      results.set(event, (results.get(event) ?? 0) + 1);
  }
  for (const e of events) {
    const [event, step] = String(e.action ?? "").split(":");
    if (step === "attempt" && results.get(event)) {
      results.set(event, results.get(event) - 1);
      continue;
    }
    const [rank, one, many] = wordsOf(e.action);
    const c = counts.get(rank) ?? { rank, one, many, n: 0 };
    c.n++;
    counts.set(rank, c);
  }
  const parts = [...counts.values()]
    .sort((a, b) => a.rank - b.rank)
    .map((c) => plural(c.n, c.one, c.many));
  return joinWords(
    parts.length > 3
      ? [...parts.slice(0, 2), `${parts.length - 2} more`]
      : parts,
  );
};

export const shortWhen = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const spanText = (from, to) => {
  const a = new Date(from);
  const b = new Date(to);
  if (to - from < 60_000) return shortWhen.format(a);
  return a.toDateString() === b.toDateString()
    ? `${shortWhen.format(a)} to ${clock.format(b)}`
    : `${shortWhen.format(a)} to ${shortWhen.format(b)}`;
};

export const lengthText = (ms) => {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "under a minute";
  if (min < 60) return plural(min, "minute");
  const h = Math.round(min / 6) / 10;
  return `${h} ${h === 1 ? "hour" : "hours"}`;
};

export const topScore = (s) => {
  const all = [
    ["Takeover", s?.ato ?? null],
    ["Abuse", s?.abuse ?? null],
  ].filter(([, v]) => v != null);
  const top = all.length
    ? all.reduce((a, b) => (b[1] > a[1] ? b : a))
    : ["", null];
  return top[1] || s?.bot == null ? top : ["Bot", s.bot];
};
