import { pawName } from "../../../../src/policy/pawname.js";
import { KNOWN_AGENTS } from "../../../../src/policy/signal-list.js";
import { api, qs, signOut } from "../../lib/api.js";
import {
  EVENT_TYPES,
  OUTCOMES as OUTCOME_LABELS,
} from "../../lib/catalog.svelte.js";
import { ago, compact, when } from "../../lib/format.js";
import { countryNames } from "../../lib/geo.js";
import { can, managesProject, me } from "../../lib/me.svelte.js";
import { app, navigate, openEvents } from "../../lib/state.svelte.js";
import {
  copy,
  eventPeek,
  pageCommands,
  setTheme,
  theme,
  toast,
} from "../../lib/ui.svelte.js";
import { isEventId } from "../../lib/utils.js";

export { pushRecent, readRecent } from "../../lib/ui.svelte.js";

import { deviceName } from "../../views/accounts/profile.js";
import { FILTER_LABELS, filterValueLabel } from "../../views/events/labels.js";
import {
  accountsOn,
  canOpen,
  isAccountTab,
  KEY_TABS,
  keyTab,
} from "../../views/keyTabs.js";
import { ruleDraft } from "../../views/rules/draft.svelte.js";
import { parseTarget } from "../key-settings/target.js";
import { stageOf } from "../protection/impact.js";
import { DOCS } from "./docs.js";
import { labelHits, rank } from "./match.js";
import { findTargets, readPhrase } from "./phrase.js";
import { blockCommand, strictCommand } from "./protect.js";

export { labelHits, rank };

const TAB_ICONS = {
  activity: "dashboard",
  gate: "globe",
  events: "activity",
  bots: "bot",
  accounts: "bars",
  users: "database",
  review: "inbox",
  devices: "monitor",
  ips: "globe",
  networks: "network",
  countries: "flag",
  browsers: "window",
  systems: "laptop",
  domains: "mail",
  endings: "mail",
  clusters: "affiliate",
  protection: "shield",
  configuration: "settings",
  audit: "clock",
  project: "folder",
  lists: "list",
  "account-settings": "shield",
};

const tabLabel = (t) =>
  t.id === "accounts"
    ? "Insights"
    : t.id === "configuration"
      ? "Key settings"
      : t.id === "account-settings"
        ? "Account protection"
        : t.id === "users"
          ? "Data"
          : t.label;

const SIDEBAR = [
  "activity",
  "events",
  "gate",
  "protection",
  "configuration",
  "accounts",
  "users",
  "review",
  "account-settings",
  "lists",
  "project",
];

const GO_KEYS = {
  activity: "O",
  events: "E",
  bots: "B",
  accounts: "N",
  review: "R",
  users: "D",
  "account-settings": "C",
  lists: "L",
  protection: "P",
  configuration: "S",
};

const TAB_WORDS = {
  activity: "dashboard, home, stats, chart, countries, world map, traffic",
  events:
    "logs, activity log, requests, export events, csv, explore, saved views",
  bots: "bots, named bots, who is attacking",
  protection: "firewall, waf, security, bots",
  accounts: "accounts, account takeover",
  "account-settings":
    "signals, checks, score weights, metrics, sensitivity, thresholds, connectors, account protection",
  users: "users, customers, people, accounts",
  devices: "fingerprints, browsers",
  ips: "ip addresses",
  networks: "asn, isp, providers",
  countries: "geography, regions, map",
  browsers: "chrome, firefox, safari",
  systems: "os, windows, macos, android",
  domains: "email domains, providers, disposable email",
  endings: "email endings, tld",
  project: "project name, rename project",
  audit: "history, changelog, who changed this, logs",
  configuration: "key options, setup, transfer key, move key",
  review: "queue, suspicious users",
  lists: "blocklist, allowlist",
};

const SECTIONS = [
  ["security", "Defaults", "shield", "challenges rules difficulty"],
  ["ipdata", "Visitor location", "mapPin", "geoip, country, asn"],
  ["analytics", "Event storage", "database", "data, clickhouse, disk"],
  ["widget", "Widget files", "package", "assets, cdn, self host"],
  [
    "method",
    "Sign-in",
    "login",
    "users, sso, oidc, oauth, google, github, proxy, passkey, admin key, magic link, email code, 2fa",
  ],
  ["users", "Users", "user", "people, team, team members, invite, roles"],
  ["email", "Email", "mail", "smtp, resend, postmark, send email"],
  [
    "webhooks",
    "Webhooks",
    "webhook",
    "alerts, discord, slack, telegram, notifications",
  ],
  ["api", "API keys", "key", "api key, api token, access token, rest"],
  ["mcp", "MCP", "code", "claude code, cursor, codex, connect an agent"],
  ["addresses", "Private addresses", "server", "localhost, webhooks, feeds"],
  ["agents", "Signed AI agents", "zap", "web bot auth, hostnames"],
  ["iplists", "VPN and datacenter IPs", "server", "tor, proxy, hosting, list"],
  ["emails", "Temporary emails", "mail", "disposable, throwaway, list"],
  [
    "sessions",
    "Signed-in browsers",
    "lock",
    "sessions, devices, logout, logged in, login",
  ],
  [
    "active-sessions",
    "All sessions",
    "monitor",
    "active, all users browsers sign out",
  ],
  [
    "appearance",
    "Appearance",
    "sun",
    "login background, pride flag, chart colors, map style",
  ],
  ["transfer", "Backup", "archive", "export settings, import, restore, json"],
  ["about", "Updates", "info", "version, update, upgrade, updates"],
  ["audit", "Audit log", "clock", "history, changes, who, logs"],
];

const OWN_SETTINGS = new Set(["sessions", "api", "mcp"]);

const SETTINGS = [
  [
    "method",
    "Require two-factor codes",
    "passcode",
    "2fa, mfa, force everyone, enforce",
  ],
  [
    "method",
    "Stay signed in for",
    "clock",
    "session length, timeout, expire, sign out",
  ],
  [
    "security",
    "Challenges per visitor",
    "shield",
    "rate limit, too many requests, throttle, 429",
  ],
  [
    "security",
    "Only allow my websites",
    "shield",
    "cors, domains, origins, allowed domains, hostnames",
  ],
  [
    "ipdata",
    "Your proxy or CDN",
    "mapPin",
    "cloudflare, nginx, vercel, real ip, x-forwarded-for, wrong ip",
  ],
  ["ipdata", "Location database", "mapPin", "maxmind, geolite, ipinfo, geoip"],
  [
    "analytics",
    "Keep events for",
    "database",
    "retention, delete events, delete old events, clear events, data retention",
  ],
  [
    "analytics",
    "Visitor IP addresses",
    "database",
    "privacy, gdpr, anonymize, hide ips, shorten",
  ],
  [
    "analytics",
    "Record every challenge shown",
    "database",
    "log challenges, logging",
  ],
  ["analytics", "DuckDB memory", "database", "ram, memory limit"],
  ["analytics", "DuckDB threads", "database", "cpu"],
];

const KEY_SECTIONS = [
  [
    "protection",
    "level",
    "Protection level",
    "relaxed, balanced, strict, difficulty, automation, security level",
  ],
  ["protection", "rules", "Rules", "custom rules, conditions"],
  [
    "protection",
    "rules",
    "Blocklist",
    "networks, ip, asn, country, block, unblock, blocklist, banned, ip ban",
  ],
  [
    "protection",
    "headless",
    "Headless browser checks",
    "single checks, signals, flags",
  ],
  [
    "configuration",
    "install",
    "Install the widget",
    "snippet, embed code, secret, secret key, integration, site key, verify, siteverify",
  ],
  ["configuration", "general", "Key name", "rename, rename key, general"],
  [
    "configuration",
    "access",
    "Request limits",
    "access, origins, domains, allowed websites, rate limit, cors, hostnames, curl",
  ],
  [
    "configuration",
    "puzzle",
    "Puzzle",
    "difficulty, hashwx, sha256, rsw, proof of work, too slow",
  ],
  [
    "configuration",
    "share-links",
    "Share links",
    "public stats, share dashboard, share",
  ],
  [
    "configuration",
    "danger",
    "Danger zone",
    "delete key, reset secret, rotate secret, reset, delete site key",
  ],
  ["account-settings", "rules", "Account rules", "custom rules, conditions"],
  [
    "account-settings",
    "checks",
    "Account checks",
    "signals, score weights, points",
  ],
  [
    "account-settings",
    "sensitivity",
    "Sensitivity",
    "thresholds, attempts, limits",
  ],
  [
    "account-settings",
    "email",
    "Email checks",
    "disposable, domains, typo, mx",
  ],
  ["account-settings", "limits", "Code limits", "otp, sms, texts, premium"],
  [
    "account-settings",
    "connectors",
    "Connectors",
    "integrations, clerk, stripe",
  ],
  [
    "project",
    "users",
    "Who has access",
    "users, people, team, members, invite, roles, permissions",
  ],
  ["project", "webhooks", "Webhooks", "alerts, slack, discord, notifications"],
  ["project", "sync", "Feeds", "import list, ban feed, spamhaus"],
  ["project", "syncing", "Syncing", "mirror, push endpoint, sync api"],
  ["project", "agent", "MCP URL", "connect an agent, claude, codex, cursor"],
];

const SECTION_HINTS = {
  protection: "Protection",
  configuration: "Key settings",
  project: "Project settings",
  "account-settings": "Account protection",
};

const OUTCOMES = [
  ["flagged", "Flagged visitors", "flag"],
  ["block", "Blocked visitors", "ban"],
  ["fail", "Failed solves", "x"],
  ["limit", "Rate limited visitors", "hourglass"],
];

const AGENT_NAMES = new Map(KNOWN_AGENTS);

const TOKEN = /^-?([a-z_]+):("[^"]*"|\S+)$/i;

const toPage = (to) => ({ to, run: () => navigate(to) });

const tabsOf = (key) =>
  KEY_TABS.filter(
    (t) =>
      canOpen(t.id, key.siteKey) &&
      (!isAccountTab(t.id) || accountsOn(key.siteKey)) &&
      (t.id !== "gate" || key.gate),
  );

export const currentKey = () =>
  app.keys.find((k) => k.siteKey === app.key?.siteKey) ?? app.keys[0];

const latestBlock = (siteKey) =>
  api(
    "GET",
    `/keys/${siteKey}/events${qs({ range: "7d", f: ["outcome:block"], limit: 1 })}`,
  ).then((r) => (r?.error ? null : { event: r?.events?.[0] }));

const peekEvent = (siteKey, id) => {
  if (app.route.view !== "key" || app.key?.siteKey !== siteKey)
    navigate({ view: "key", siteKey, tab: "events" });
  Object.assign(eventPeek, { id, siteKey, open: true });
};

const whyCommand = (key) => ({
  id: "action:why",
  group: "Actions",
  label: "Explain the latest block",
  icon: "ban",
  keywords:
    "why was this blocked, blocked, why blocked, reason, why was i blocked, why was a user blocked, last blocked event, false positive",
  deep: true,
  measure: async () => {
    const r = await latestBlock(key.siteKey);
    if (!r) return null;
    if (!r.event) return "Nothing blocked this week";
    const from = r.event.country && countryNames[r.event.country];
    return `${from ? `${from}, ` : ""}${ago(r.event.ts)}`;
  },
  run: async () => {
    const r = await latestBlock(key.siteKey);
    if (r?.event) return peekEvent(key.siteKey, r.event.id);
    toast(
      r ? "Nothing was blocked this week" : "Couldn't load the latest block",
      r ? "ok" : "error",
    );
  },
});

const blockAny = (key) => ({
  id: "action:block",
  group: "Actions",
  label: "Block an IP, network or country",
  crumb: "Block",
  icon: "ban",
  keywords: "ban, block ip, block country, block network, block asn, blacklist",
  deep: true,
  placeholder: "IP, range, network or country",
  answers: true,
  weight: -10,
  children: (query, pool) => {
    const typed = query.trim();
    const look = {
      id: "block:look",
      group: "Protection",
      label: "See your lists",
      icon: "list",
      dynamic: true,
      run: () => navigate({ view: "key", siteKey: key.siteKey, tab: "lists" }),
    };
    if (!typed) return [look];
    const targets = findTargets(typed, {
      networks: pool.networks,
      short: true,
    });
    const named = parseTarget(typed);
    if (named?.detail === "By name" && !targets.some((t) => t.exact))
      targets.push({ ...named, name: `networks named ${typed}` });
    return targets.map((t) =>
      blockCommand(
        key.siteKey,
        t,
        pool.blocked,
        t.filter && countPastDay(key.siteKey, [t.filter]),
      ),
    );
  },
});

export function buildCommands() {
  const key = currentKey();
  const onKey = app.route.view === "key";
  const tab = onKey ? app.route.tab : null;
  const query = new URLSearchParams(app.route.query ?? "");
  const list = pageCommands().filter(
    (c) => c.id !== "page:reset" || query.has("f") || query.has("q"),
  );

  if (key)
    for (const t of tabsOf(key).sort(
      (a, b) =>
        (SIDEBAR.indexOf(a.id) + 1 || 99) - (SIDEBAR.indexOf(b.id) + 1 || 99),
    ))
      list.push({
        id: `tab:${t.id}`,
        group: "Go to",
        label: tabLabel(t),
        keywords: TAB_WORDS[t.id],
        icon: TAB_ICONS[t.id],
        shortcut: GO_KEYS[t.id] && ["G", GO_KEYS[t.id]],
        deep: !SIDEBAR.includes(t.id) || undefined,
        current:
          onKey && keyTab(tab) === t.id && app.key?.siteKey === key.siteKey,
        ...toPage({ view: "key", siteKey: key.siteKey, tab: t.id }),
      });
  list.push({
    id: "view:settings",
    group: "Go to",
    label: "Instance settings",
    icon: "server",
    shortcut: ["G", "I"],
    current: app.route.view === "settings",
    ...toPage({ view: "settings" }),
  });

  for (const k of app.keys) {
    const pages = tabsOf(k).map((t) => ({
      id: `key:${k.siteKey}:${t.id}`,
      group: "Site keys",
      label: tabLabel(t),
      icon: TAB_ICONS[t.id],
      deep: true,
      current: onKey && app.key?.siteKey === k.siteKey && keyTab(tab) === t.id,
      ...toPage({ view: "key", siteKey: k.siteKey, tab: t.id }),
    }));
    list.push({
      id: `key:${k.siteKey}`,
      group: "Site keys",
      label: k.name,
      icon: "key",
      keywords: k.siteKey,
      current: onKey && app.key?.siteKey === k.siteKey,
      children: pages,
      ...toPage({
        view: "key",
        siteKey: k.siteKey,
        tab: onKey ? tab : "activity",
      }),
    });
    for (const page of pages)
      list.push({
        ...page,
        label: `${page.label} in ${k.name}`,
        scope: k.name,
      });
  }

  if (key)
    for (const [t, id, label, keywords] of KEY_SECTIONS) {
      if (
        !canOpen(t, key.siteKey) ||
        (isAccountTab(t) && !accountsOn(key.siteKey)) ||
        (id === "users" && !managesProject(projectOf(key.siteKey)?.id))
      )
        continue;
      list.push({
        id: `section:${t}:${id}`,
        group: "Go to",
        label,
        hint: SECTION_HINTS[t],
        icon: TAB_ICONS[t],
        keywords,
        deep: true,
        ...toPage({
          view: "key",
          siteKey: key.siteKey,
          tab: t,
          query: `section=${id}`,
        }),
      });
    }

  for (const [id, title, icon, words] of SECTIONS) {
    if (!me.admin && !OWN_SETTINGS.has(id)) continue;
    if (id === "active-sessions" && !me.person) continue;
    list.push({
      id: `settings:${id}`,
      group: "Instance settings",
      label: title,
      icon,
      keywords: words,
      shortcut: id === "api" ? ["G", "A"] : undefined,
      deep: true,
      current: app.route.view === "settings" && app.route.section === id,
      ...toPage({ view: "settings", section: id }),
    });
  }

  for (const [section, label, icon, words] of me.admin ? SETTINGS : [])
    list.push({
      id: `setting:${label}`,
      group: "Instance settings",
      label,
      hint: SECTIONS.find(([id]) => id === section)[1],
      icon,
      keywords: words,
      deep: true,
      ...toPage({ view: "settings", section }),
    });

  if (key)
    for (const [id, label, icon] of OUTCOMES)
      list.push({
        id: `events:${id}`,
        group: "Events",
        label,
        icon,
        keywords: `events outcome ${id}`,
        run: () => openEvents([`outcome:${id}`], key.siteKey),
      });

  if (can("keys", 2, key?.siteKey) && can("secrets", 1, key?.siteKey))
    list.push({
      id: "action:create-key",
      group: "Actions",
      label: "Create site key",
      icon: "plus",
      keywords: "new key, new site key, add key, add site, new website",
      shortcut: ["C"],
      run: () => {
        app.createKeyOpen = true;
      },
    });
  if (key) {
    const full = app.key?.siteKey === key.siteKey ? app.key : key;
    if (full.config) list.push(strictCommand(full));
    list.push(whyCommand(key), blockAny(key));
  }
  if (key)
    list.push({
      id: "action:copy-key",
      group: "Actions",
      label: "Copy site key",
      hint: key.name,
      icon: "copy",
      keywords: key.siteKey,
      run: () => copy(key.siteKey),
    });
  for (const [value, label, icon, done] of [
    ["dark", "Use dark theme", "moon", "Using the dark theme"],
    ["light", "Use light theme", "sun", "Using the light theme"],
    ["system", "Match system theme", "brightness", "Matching the system theme"],
  ])
    list.push({
      id: `theme:${value}`,
      current: theme.value === value,
      group: "Actions",
      label,
      icon,
      keywords: "appearance mode",
      deep: true,
      choose: () => setTheme(value),
      run: () => {
        setTheme(value);
        toast(done);
      },
    });
  list.push({
    id: "action:theme",
    group: "Actions",
    label: "Change theme",
    icon: theme.value === "dark" ? "moon" : "sun",
    keywords: "appearance mode dark light",
    children: list.filter((c) => c.id.startsWith("theme:")),
  });
  list.push(
    {
      id: "action:docs",
      group: "Actions",
      label: "Open documentation",
      icon: "book",
      keywords: "help, guide, docs, manual, support",
      external: true,
      run: () => open("https://trycap.dev/guide/capd/", "_blank", "noopener"),
    },
    ...DOCS.map(([title, path, section, words]) => ({
      id: `docs:${path}`,
      group: "Docs",
      label: title,
      icon: "book",
      keywords: `docs ${section} ${words}`,
      external: true,
      deep: true,
      run: () => open(`https://trycap.dev/${path}`, "_blank", "noopener"),
    })),
    {
      id: "action:signout",
      group: "Actions",
      label: "Sign out",
      icon: "logout",
      keywords: "log out, logout",
      deep: true,
      run: () => signOut({ revoke: true }),
    },
  );
  const docs = list.find((c) => c.id === "action:docs");
  docs.children = list.filter((c) => c.group === "Docs");
  list.find((c) => c.id === "view:settings").children = list.filter(
    (c) => c.group === "Instance settings",
  );
  return list;
}

const COUNTED = /^(country|asn|ip):[^0]/;

const countPastDay = (siteKey, filters) => async () => {
  const dims = filters.find((f) => COUNTED.test(f))?.split(":")[0];
  const r = await api(
    "GET",
    `/keys/${siteKey}/analytics${dims ? "/top" : ""}${qs({ range: "24h", f: filters, dims, limit: dims && 100 })}`,
  );
  const total = dims
    ? r?.[dims]?.reduce((sum, row) => sum + row.n, 0)
    : r?.summary?.total;
  if (typeof total !== "number") return null;
  return total ? `${compact(total)} in the past day` : "None in the past day";
};

const filterCommand = (siteKey, id, label, filters, rest) => ({
  id,
  group: "Events",
  label,
  icon: "search",
  dynamic: true,
  siteKey,
  measure: countPastDay(siteKey, filters),
  run: () => openEvents(filters, siteKey),
  ...rest,
});

const pastDay = (n) => (n ? `${compact(n)} in the past day` : undefined);

const hexId = /^[0-9a-f]{32}$/i;
const looksLikeEvent = (q) => isEventId(q) || hexId.test(q);

export function queryCommands(query, pool) {
  const key = currentKey();
  const q = query.trim();
  if (!key || !q) return [];
  const sk = key.siteKey;
  if (looksLikeEvent(q))
    return [
      {
        id: `event:${q}`,
        group: "Events",
        label: "Open event",
        icon: "activity",
        dynamic: true,
        siteKey: sk,
        score: 220,
        measure: async () => {
          const r = await api("GET", `/keys/${sk}/events/${q}`);
          const e = r?.event;
          if (!e) return `Not found in ${key.name}`;
          const type = EVENT_TYPES[e.type] ?? e.type;
          const outcome = OUTCOME_LABELS[e.outcome]?.label ?? e.outcome ?? "";
          return `${`${type} ${outcome.toLowerCase()}`.trim()}, ${when(e.ts)}`;
        },
        run: () => peekEvent(sk, q),
      },
    ];
  const tokens = q.match(/[^\s"]*"[^"]*"|\S+/g) ?? [];
  if (tokens.every((t) => TOKEN.test(t) && FILTER_LABELS[t.match(TOKEN)[1]])) {
    const filters = tokens.map((t) => t.replace(/:"([^"]*)"$/, ":$1"));
    const label = tokens
      .map((t) => {
        const [, field, raw] = t.match(TOKEN);
        const value = raw.replace(/^"|"$/g, "");
        return `${t.startsWith("-") ? "Not " : ""}${FILTER_LABELS[field]} ${filterValueLabel(field, value)}`;
      })
      .join(", ");
    return [filterCommand(sk, `search:${q}`, label, filters, { score: 200 })];
  }

  const { verb, rest } = readPhrase(q);
  const targets = findTargets(rest, {
    networks: pool.networks,
    short: true,
  });
  const out = [];
  for (const t of targets) {
    const id = `${t.type}:${t.value}`;
    const from = `Events from ${t.name}`;
    const short = t.type === "country" && /^[a-z]{2}$/.test(rest);
    if (t.filter && verb !== "why")
      out.push(
        filterCommand(sk, `search:${id}`, from, [t.filter], {
          score:
            (short ? 84 : t.exact ? 140 : t.type === "asn" ? 82 : 64) -
            (verb ? 60 : 0),
          hits: labelHits(rest, from),
          ...(pool.countries[t.value] || t.seen
            ? {
                hint: pastDay(t.seen ?? pool.countries[t.value]),
                measure: undefined,
              }
            : {}),
        }),
      );
    if (t.filter && verb === "why")
      out.push(
        filterCommand(
          sk,
          `why:${id}`,
          `Blocked events from ${t.name}`,
          [t.filter, "outcome:block"],
          { score: 210, icon: "ban" },
        ),
      );
    if (!verb && (!t.exact || short)) continue;
    const command = blockCommand(
      sk,
      t,
      pool.blocked,
      t.filter && countPastDay(sk, [t.filter]),
    );
    if (verb === "unblock" && !command.id.startsWith("unblock:")) continue;
    out.push({
      ...command,
      score: verb && verb !== "why" ? (t.exact ? 230 : 160) : 100,
      hits: labelHits(rest, command.label),
    });
  }
  return out;
}

export function poolCommands(pool) {
  const siteKey = pool.siteKey;
  if (!siteKey) return [];
  const out = pool.bots.map((b) => ({
    id: `bot:${b.id}`,
    group: "Signal clusters",
    label: b.name,
    hint: `${compact(b.n)} ${b.n === 1 ? "attempt" : "attempts"}`,
    icon: "bot",
    dynamic: true,
    siteKey,
    ...toPage({
      view: "key",
      siteKey,
      tab: "bots",
      query: `range=90d&bot=${b.id}`,
    }),
  }));
  for (const r of pool.rules) {
    if (!r.name) continue;
    out.push({
      id: `rule:${r.id}`,
      group: "Rules",
      label: r.name,
      hint: r.enabled ? undefined : "Turned off",
      icon: "rules",
      keywords: `rule ${r.action}`,
      weight: 8,
      run: () => {
        ruleDraft.edit = r.id;
        navigate({
          view: "key",
          siteKey,
          tab:
            stageOf(r) === "account" && accountsOn(siteKey)
              ? "account-settings"
              : "protection",
          query: "section=rules",
        });
      },
    });
  }
  if (pool.blocked?.length)
    out.push({
      id: "action:unblock",
      group: "Actions",
      label: "Unblock an IP, network or country",
      crumb: "Unblock",
      hint: `${pool.blocked.length} blocked`,
      icon: "ban",
      keywords: "unban, remove block, unblock ip, blocked ips, allow again",
      placeholder: "Search what is blocked",
      children: (_, now) =>
        (now.blocked ?? []).map((b) => {
          const target =
            b.type === "country"
              ? {
                  name: countryNames[b.ip] ?? b.ip,
                  filter: `country:${b.ip}`,
                }
              : b.type === "asn" && /^(AS)?\d+$/i.test(b.ip)
                ? {
                    name: `AS${b.ip.replace(/^AS/i, "")}`,
                    filter: `asn:${b.ip.replace(/^AS/i, "")}`,
                  }
                : {
                    name: b.ip,
                    filter: b.type === "ip" ? `ip:${b.ip}` : undefined,
                  };
          return {
            ...blockCommand(
              siteKey,
              { type: b.type, value: b.ip, ...target },
              now.blocked,
              target.filter && countPastDay(siteKey, [target.filter]),
            ),
            label: target.name,
            crumb: `Unblock ${target.name}`,
          };
        }),
    });
  for (const { value, n } of pool.agents)
    out.push({
      id: `agent:${value}`,
      group: "AI agents",
      label: AGENT_NAMES.get(value) ?? value,
      hint: pastDay(n),
      icon: "bot",
      keywords: `bots ${value}`,
      dynamic: true,
      siteKey,
      weight: 6,
      run: () => openEvents([`agent:${value}`], siteKey),
    });
  for (const [field, rows] of [
    ["browser", pool.browsers],
    ["os", pool.systems],
  ])
    for (const r of rows)
      out.push(
        filterCommand(
          siteKey,
          `search:${field}:${r.value}`,
          `Events from ${r.value}`,
          [`${field}:${r.value}`],
          { hint: pastDay(r.n), measure: undefined, weight: 10 },
        ),
      );
  return out;
}

const ENTITIES = [
  ["user", "Users", "user"],
  ["device", "Devices", "monitor"],
  ["ip", "IPs", "globe"],
];

const IP_START = /^[\da-f.:/]+$/i;

export const canLookUp = (query) => {
  const key = currentKey();
  const q = query.trim();
  return (
    !!key &&
    q.length >= 2 &&
    !/\s/.test(q) &&
    !looksLikeEvent(q) &&
    accountsOn(key.siteKey)
  );
};

export async function remoteCommands(query) {
  const key = currentKey();
  const q = query.trim();
  if (!canLookUp(q)) return [];
  const siteKey = key.siteKey;
  const settled = await Promise.all(
    ENTITIES.filter(([kind]) => kind !== "ip" || IP_START.test(q)).map(
      async ([kind, group, icon]) => {
        const r = await api(
          "GET",
          `/keys/${siteKey}/entities/${kind}${qs({ range: "90d", limit: 4, search: q })}`,
        );
        return (r?.rows ?? []).map((row) => ({
          id: `${kind}:${row.v}`,
          group,
          label:
            kind === "user"
              ? (r.labels?.[row.v] ?? `User ${row.v.slice(0, 8)}`)
              : kind === "device"
                ? pawName(row.v)
                : row.v,
          hint:
            kind === "device"
              ? deviceName(row.latest)
              : kind === "ip"
                ? row.latest?.org || undefined
                : row.events
                  ? `${compact(row.events)} events`
                  : undefined,
          icon,
          keywords: row.v,
          dynamic: true,
          siteKey,
          ...toPage({ view: "key", siteKey, tab: `${kind}s`, id: row.v }),
        }));
      },
    ),
  );
  return settled.flat();
}

export function fallbackCommands(query) {
  const key = currentKey();
  const q = query.trim();
  const search = new URLSearchParams({ q }).toString();
  const pages = [];
  if (key)
    pages.push({
      id: "fallback:events",
      label: "Search all events",
      hint: key.name,
      icon: "activity",
      dynamic: true,
      run: () =>
        navigate({
          view: "key",
          siteKey: key.siteKey,
          tab: "events",
          query: search,
        }),
    });
  if (key && accountsOn(key.siteKey))
    pages.push({
      id: "fallback:users",
      label: "Search all users",
      hint: key.name,
      icon: "user",
      dynamic: true,
      run: () =>
        navigate({
          view: "key",
          siteKey: key.siteKey,
          tab: "users",
          query: search,
        }),
    });
  if (q.includes("@")) pages.reverse();
  return [
    ...pages,
    {
      id: "fallback:docs",
      label: "Open documentation",
      icon: "book",
      external: true,
      dynamic: true,
      run: () => open("https://trycap.dev/guide/capd/", "_blank", "noopener"),
    },
  ];
}
