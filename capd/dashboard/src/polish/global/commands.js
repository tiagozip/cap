import { pawName } from "../../../../src/policy/pawname.js";
import { api, qs, signOut } from "../../lib/api.js";
import {
  EVENT_TYPES,
  OUTCOMES as OUTCOME_LABELS,
} from "../../lib/catalog.svelte.js";
import { compact, when } from "../../lib/format.js";
import { countryNames } from "../../lib/geo.js";
import { app, navigate, openEvents, swap } from "../../lib/state.svelte.js";
import {
  copy,
  eventPeek,
  pageCommands,
  setTheme,
  theme,
} from "../../lib/ui.svelte.js";

export { pushRecent, readRecent } from "../../lib/ui.svelte.js";

import { deviceName } from "../../views/accounts/profile.js";
import { FILTER_LABELS, filterValueLabel } from "../../views/events/labels.js";
import {
  accountsOn,
  isAccountTab,
  KEY_TABS,
  keyTab,
} from "../../views/keyTabs.js";
import { DOCS } from "./docs.js";

const TAB_ICONS = {
  activity: "dashboard",
  gate: "globe",
  events: "activity",
  explore: "compass",
  accounts: "bars",
  users: "user",
  review: "inbox",
  devices: "monitor",
  ips: "globe",
  clusters: "affiliate",
  signals: "radar",
  protection: "shield",
  configuration: "settings",
  audit: "clock",
  project: "folder",
};

const tabLabel = (t) =>
  t.id === "accounts"
    ? "Insights"
    : t.id === "configuration"
      ? "Key settings"
      : t.label;

const SIDEBAR = [
  "activity",
  "events",
  "gate",
  "protection",
  "configuration",
  "accounts",
  "clusters",
  "explore",
  "users",
  "signals",
  "account-settings",
  "project",
  "audit",
];

const SECTIONS = [
  ["security", "Default protection", "shield", "rules difficulty"],
  ["ipdata", "Visitor location", "mapPin", "geoip country asn database"],
  ["analytics", "Data and storage", "database", "retention storage"],
  ["widget", "Widget files", "package", "assets cdn"],
  ["lists", "Shared lists", "list", "blocklist allowlist ip"],
  ["proxy", "Proxy sign-in", "login", "sso oidc auth"],
  ["webhooks", "Webhooks", "webhook", "alerts discord slack notifications"],
  ["sessions", "Sign-in sessions", "lock", "devices logout"],
  ["appearance", "Appearance", "sun", "theme dark light"],
  ["transfer", "Backup", "archive", "export import restore"],
  ["about", "About", "info", "version update"],
  ["audit", "Audit log", "clock", "history changes who"],
];

const OUTCOMES = [
  ["fail", "Failed solves", "x"],
  ["block", "Blocked visitors", "ban"],
  ["flagged", "Flagged visitors", "flag"],
  ["limit", "Rate limited visitors", "hourglass"],
];

const IP = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7})$/i;
const TOKEN = /^-?([a-z_]+):("[^"]*"|\S+)$/i;

const currentKey = () =>
  app.keys.find((k) => k.siteKey === app.key?.siteKey) ?? app.keys[0];

export function buildCommands() {
  const key = currentKey();
  const onKey = app.route.view === "key";
  const tab = onKey ? app.route.tab : null;
  const list = pageCommands();

  if (key)
    for (const t of KEY_TABS.toSorted(
      (a, b) =>
        (SIDEBAR.indexOf(a.id) + 1 || 99) - (SIDEBAR.indexOf(b.id) + 1 || 99),
    )) {
      if (isAccountTab(t.id) && !accountsOn(key.siteKey)) continue;
      if (t.id === "gate" && !key.gate) continue;
      list.push({
        id: `tab:${t.id}`,
        group: "Go to",
        label: tabLabel(t),
        keywords: t.id === "accounts" ? "accounts" : undefined,
        icon: TAB_ICONS[t.id],
        deep: !SIDEBAR.includes(t.id) || undefined,
        current:
          onKey && keyTab(tab) === t.id && app.key?.siteKey === key.siteKey,
        run: () => navigate({ view: "key", siteKey: key.siteKey, tab: t.id }),
      });
    }
  list.push(
    {
      id: "view:settings",
      group: "Go to",
      label: "Instance settings",
      icon: "server",
      current: app.route.view === "settings",
      run: () => navigate({ view: "settings" }),
    },
    {
      id: "view:api",
      group: "Go to",
      label: "API and MCP",
      icon: "code",
      current: app.route.view === "api",
      run: () => navigate({ view: "api" }),
    },
  );

  for (const k of app.keys) {
    list.push({
      id: `key:${k.siteKey}`,
      group: "Site keys",
      label: k.name,
      hint: k.solvesLast24h
        ? `${compact(k.solvesLast24h)} ${k.solvesLast24h === 1 ? "solve" : "solves"} in 24h`
        : "No solves in 24h",
      icon: "key",
      keywords: k.siteKey,
      current: onKey && app.key?.siteKey === k.siteKey,
      run: () =>
        navigate({
          view: "key",
          siteKey: k.siteKey,
          tab: onKey ? tab : "activity",
        }),
    });
    for (const t of KEY_TABS) {
      if (isAccountTab(t.id) && !accountsOn(k.siteKey)) continue;
      if (t.id === "gate" && !k.gate) continue;
      list.push({
        id: `key:${k.siteKey}:${t.id}`,
        group: "Site keys",
        label: `${tabLabel(t)} in ${k.name}`,
        icon: TAB_ICONS[t.id],
        deep: true,
        current:
          onKey && app.key?.siteKey === k.siteKey && keyTab(tab) === t.id,
        run: () => navigate({ view: "key", siteKey: k.siteKey, tab: t.id }),
      });
    }
  }

  for (const [id, title, icon, words] of SECTIONS)
    list.push({
      id: `settings:${id}`,
      group: "Instance settings",
      label: title,
      icon,
      keywords: words,
      deep: true,
      current:
        app.route.view === "settings" &&
        (app.route.section ?? "security") === id,
      run: () => {
        const el =
          app.route.view === "settings" &&
          document.getElementById(`settings-${id}`);
        if (!el) return navigate({ view: "settings", section: id });
        swap(`/settings/${id}`);
        app.route = { view: "settings", section: id };
        el.scrollIntoView({
          block: "start",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        });
      },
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

  list.push({
    id: "action:create-key",
    group: "Actions",
    label: "Create site key",
    icon: "plus",
    keywords: "new add",
    shortcut: ["C"],
    run: () => {
      app.createKeyOpen = true;
    },
  });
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
  for (const [value, label, icon] of [
    ["dark", "Use dark theme", "moon"],
    ["light", "Use light theme", "sun"],
    ["system", "Match system theme", "brightness"],
  ])
    list.push({
      id: `theme:${value}`,
      current: theme.value === value,
      group: "Actions",
      label,
      icon,
      keywords: "appearance mode",
      deep: true,
      run: () => setTheme(value),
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
      keywords: "help guide",
      external: true,
      run: () => open("https://trycap.dev/guide/capd/", "_blank", "noopener"),
    },
    ...DOCS.map(([title, path, section, words]) => ({
      id: `docs:${path}`,
      group: "Docs",
      label: title,
      hint: section,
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
      keywords: "log out logout",
      deep: true,
      run: () => signOut({ revoke: true }),
    },
  );
  const docs = list.find((c) => c.id === "action:docs");
  docs.children = list.filter((c) => c.group === "Docs");
  list.find((c) => c.id === "view:settings").children = list.filter(
    (c) => c.group === "Instance settings",
  );
  for (const k of app.keys) {
    const item = list.find((c) => c.id === `key:${k.siteKey}`);
    const prefix = `${item.id}:`;
    item.children = list
      .filter((c) => c.id.startsWith(prefix))
      .map((c) => ({ ...c, label: c.label.replace(` in ${k.name}`, "") }));
  }
  return list;
}

const countryMatches = (q) => {
  const s = q.toLowerCase();
  if (s.length < 3) return [];
  return Object.entries(countryNames)
    .filter(([, name]) => name.toLowerCase().startsWith(s))
    .slice(0, 2);
};

export function eventCommands(query) {
  const key = currentKey();
  const q = query.trim();
  if (!key || !q) return [];
  const out = [];
  const tokens = q.split(/\s+/);
  if (tokens.every((t) => TOKEN.test(t) && FILTER_LABELS[t.match(TOKEN)[1]])) {
    out.push({
      id: `search:${q}`,
      group: "Search events",
      label: tokens
        .map((t) => {
          const [, field, raw] = t.match(TOKEN);
          const value = raw.replace(/^"|"$/g, "");
          return `${t.startsWith("-") ? "Not " : ""}${FILTER_LABELS[field]} ${filterValueLabel(field, value)}`;
        })
        .join(", "),
      hint: key.name,
      icon: "search",
      dynamic: true,
      siteKey: key.siteKey,
      filters: tokens,
      run: () => openEvents(tokens, key.siteKey),
    });
    return out;
  }
  if (IP.test(q) && q.includes(q.includes(":") ? ":" : "."))
    out.push({
      id: `search:ip:${q}`,
      group: "Search events",
      label: `Events from ${q}`,
      hint: key.name,
      icon: "search",
      dynamic: true,
      siteKey: key.siteKey,
      filters: [`ip:${q}`],
      run: () => openEvents([`ip:${q}`], key.siteKey),
    });
  if (/^as\d+$/i.test(q))
    out.push({
      id: `search:asn:${q}`,
      group: "Search events",
      label: `Events from ${q.toUpperCase()}`,
      hint: key.name,
      icon: "search",
      dynamic: true,
      siteKey: key.siteKey,
      filters: [`asn:${q.slice(2)}`],
      run: () => openEvents([`asn:${q.slice(2)}`], key.siteKey),
    });
  for (const [code, name] of countryMatches(q))
    out.push({
      id: `search:country:${code}`,
      group: "Search events",
      label: `Events from ${name}`,
      hint: key.name,
      icon: "search",
      dynamic: true,
      siteKey: key.siteKey,
      filters: [`country:${code}`],
      run: () => openEvents([`country:${code}`], key.siteKey),
    });
  return out;
}

const EVENT_ID =
  /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

const ENTITIES = [
  ["user", "Users", "user"],
  ["device", "Devices", "monitor"],
  ["ip", "IPs", "globe"],
];

export async function remoteCommands(query) {
  const key = currentKey();
  const q = query.trim();
  if (!key || q.length < 2) return [];
  const sk = key.siteKey;
  const lookups = [];
  if (EVENT_ID.test(q))
    lookups.push(
      api("GET", `/keys/${sk}/events/${encodeURIComponent(q)}`).then((r) => {
        const e = r?.event;
        if (!e) return [];
        return [
          {
            id: `event:${e.id}`,
            group: "Event",
            label:
              `${EVENT_TYPES[e.type] ?? e.type} ${(OUTCOME_LABELS[e.outcome]?.label ?? e.outcome ?? "").toLowerCase()}`.trim(),
            hint: when(e.ts),
            icon: OUTCOME_LABELS[e.outcome]?.icon ?? "activity",
            keywords: e.id,
            dynamic: true,
            run: () => {
              if (app.route.view !== "key" || app.key?.siteKey !== sk)
                navigate({ view: "key", siteKey: sk, tab: "events" });
              Object.assign(eventPeek, { id: e.id, siteKey: sk, open: true });
            },
          },
        ];
      }),
    );
  if (accountsOn(sk) && !/\s/.test(q))
    for (const [kind, group, icon] of ENTITIES)
      lookups.push(
        api(
          "GET",
          `/keys/${sk}/entities/${kind}${qs({ range: "90d", limit: 4, search: q })}`,
        ).then((r) =>
          (r?.rows ?? []).map((row) => ({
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
            run: () =>
              navigate({
                view: "key",
                siteKey: sk,
                tab: `${kind}s`,
                id: row.v,
              }),
          })),
        ),
      );
  const settled = await Promise.allSettled(lookups);
  return settled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
}

const isBoundary = (text, i) =>
  i === 0 || /[\s\-_./:]/.test(text[i - 1]) || /[A-Z]/.test(text[i]);

export function fuzzy(query, text) {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return { score: 0, hits: [] };
  const direct = t.indexOf(q);
  if (direct !== -1) {
    const hits = Array.from({ length: q.length }, (_, i) => direct + i);
    const start = isBoundary(text, direct) ? 40 : 10;
    return { score: 100 + start - direct * 0.5 - t.length * 0.1, hits };
  }
  const hits = [];
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    if (ch === " ") continue;
    let found = -1;
    for (let i = ti; i < t.length; i++) {
      if (t[i] !== ch) continue;
      if (isBoundary(text, i) || i === prev + 1) {
        found = i;
        break;
      }
      if (found === -1) found = i;
    }
    if (found === -1) return null;
    score += found === prev + 1 ? 6 : isBoundary(text, found) ? 8 : 1;
    score -= Math.min(found - ti, 6) * 0.5;
    hits.push(found);
    prev = found;
    ti = found + 1;
  }
  return { score: score - t.length * 0.05, hits };
}

export function rank(query, commands) {
  const out = [];
  for (const c of commands) {
    const label = fuzzy(query, c.label);
    const extra = c.keywords ? fuzzy(query, c.keywords) : null;
    const group = fuzzy(query, `${c.group} ${c.label}`);
    let best = null;
    if (label) best = { score: label.score + 20, hits: label.hits };
    if (extra && (!best || extra.score > best.score))
      best = { score: extra.score, hits: [] };
    if (group && (!best || group.score - 10 > best.score))
      best = { score: group.score - 10, hits: [] };
    if (!best) continue;
    out.push({ ...c, score: best.score - (c.deep ? 4 : 0), hits: best.hits });
  }
  return out.sort((a, b) => b.score - a.score);
}
