import { Elysia } from "elysia";
import { db } from "#db";
import { defer, uuidv7 } from "#platform";
import { scopeOf } from "./account/scope.js";
import {
  CAP_ACTOR,
  diffCount,
  diffRules,
  getRevision,
} from "./policy/revisions.js";
import { notifyConfigChange } from "./policy/webhooks.js";

const KEEP = 10_000;
const KEEP_MS = 90 * 86_400_000;
const SCAN = 250;
const PAGE = 50;
const SAMPLE = 5;
export const INSTANCE_LOG = "audit:instance";
export const keyLog = (sk) => `audit:key:${sk}`;
export const projectLog = (pid) => `audit:project:${pid}`;

export const AUDIT_KINDS = [
  "keys",
  "projects",
  "config",
  "rules",
  "lists",
  "blocks",
  "webhooks",
  "feeds",
  "metrics",
  "signals",
  "shares",
  "views",
  "accounts",
  "apikeys",
  "access",
  "settings",
];

const SECRET = /secret|token|password|passphrase|authorization|cookie|apikey/i;
const quoted = (v) => `"${String(v).slice(0, 80)}"`;
const plural = (n, one, many) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const named = (what, name) => (name ? `${what} ${quoted(name)}` : `a ${what}`);
const words = (k) =>
  k
    .replace(/\./g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
const clip = (v) => {
  if (v === undefined) return null;
  const s = JSON.stringify(v);
  return s.length > 160 ? `${s.slice(0, 157)}...` : v;
};

const redact = (v, depth = 0) => {
  if (depth > 4 || v == null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1));
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => !SECRET.test(k) && k !== "headers" && k !== "config")
      .map(([k, x]) => [k, redact(x, depth + 1)]),
  );
};

const parse = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const NOUNS = {
  user: ["user", "users"],
  email: ["email", "emails"],
  device: ["device", "devices"],
  ip: ["IP", "IPs"],
  cidr: ["IP range", "IP ranges"],
};
const VERBS = {
  block: "blocked",
  challenge: "challenged",
  allow: "allowed",
  unblock: "unblocked",
};

const blockPhrase = (action, kinds, count, from) => {
  const kind = kinds.size === 1 ? [...kinds][0] : null;
  const [one, many] = NOUNS[kind] ?? ["entry", "entries"];
  return `${VERBS[action] ?? "changed"} ${plural(count, one, many)}${from ? ` from ${from}` : ""}`;
};

const ruleSummary = (d) => {
  const n = diffCount(d);
  if (!n) return d.moved ? "reordered the rules" : "saved the rules unchanged";
  if (n > 1) return `changed ${plural(n, "rule", "rules")}`;
  if (d.added.length) return `added the rule ${quoted(d.added[0])}`;
  if (d.removed.length) return `removed the rule ${quoted(d.removed[0])}`;
  const c = d.changed[0];
  if (c.fields.length === 1 && "enabled" in c)
    return `turned ${c.enabled ? "on" : "off"} the rule ${quoted(c.name)}`;
  return `changed the rule ${quoted(c.name)}`;
};

const configChanges = (before = {}, after = {}) => {
  const out = [];
  const walk = (a, b, prefix) => {
    for (const k of new Set([
      ...Object.keys(a ?? {}),
      ...Object.keys(b ?? {}),
    ])) {
      if (SECRET.test(k)) continue;
      const x = a?.[k];
      const y = b?.[k];
      if (JSON.stringify(x ?? null) === JSON.stringify(y ?? null)) continue;
      const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
      if (isObj(x) || isObj(y)) walk(x, y, `${prefix}${k}.`);
      else out.push({ field: `${prefix}${k}`, from: clip(x), to: clip(y) });
    }
  };
  walk(before, after, "");
  return out.slice(0, 40);
};

const blocksChange = (c) => {
  if (c.body?.dryRun) return null;
  const targets = c.body?.targets ?? [];
  const kinds = new Set(
    c.body?.entity ? [c.body.entity] : targets.map((x) => x.kind),
  );
  const count = Number(c.res?.applied ?? targets.length) || 0;
  return {
    summary: blockPhrase(
      c.body?.action,
      kinds,
      count,
      c.body?.filter != null || c.body?.entity ? "Explore" : "",
    ),
    count,
    detail: {
      action: c.body?.action,
      ...(c.body?.note && { note: c.body.note }),
      ...(c.body?.expires && { expires: c.body.expires }),
      ...(c.res?.matched != null && { matched: c.res.matched }),
      sample: targets
        .slice(0, SAMPLE)
        .map(({ kind, value }) => ({ kind, value })),
    },
  };
};

const webhookRoutes = (base, where) => ({
  [`POST ${base}`]: [
    "webhooks",
    (c) => `added ${named("webhook", c.body?.name)}${where}`,
  ],
  [`PUT ${base}/:id`]: [
    "webhooks",
    (c) => `changed ${named("webhook", c.body?.name)}${where}`,
  ],
  [`DELETE ${base}/:id`]: ["webhooks", () => `deleted a webhook${where}`],
  [`POST ${base}/:id/rotate`]: [
    "webhooks",
    () => `rotated a webhook secret${where}`,
  ],
});

const crud = (base, kind, what) => ({
  [`POST ${base}`]: [kind, (c) => `added ${named(what, c.body?.name)}`],
  [`PUT ${base}/:id`]: [kind, (c) => `changed ${named(what, c.body?.name)}`],
  [`DELETE ${base}/:id`]: [kind, (c) => `deleted the ${what} ${c.params.id}`],
});

const listItems = (verb) => (c) => {
  const n = c.body?.items?.length ?? c.body?.values?.length ?? 0;
  return {
    summary: `${verb} ${plural(n, "entry", "entries")} ${verb === "removed" ? "from" : verb === "added" ? "to" : "on"} ${c.listName ? `the list ${quoted(c.listName)}` : "a list"}`,
    count: n,
    detail: {
      sample: (c.body?.items ?? [])
        .slice(0, SAMPLE)
        .map((i) => (typeof i === "string" ? i : `${i.kind} ${i.value}`)),
    },
  };
};

const CHANGES = {
  "POST /keys": [
    "keys",
    (c) => ({
      summary: `created the site key ${quoted(c.body?.name || c.res?.siteKey)}`,
      siteKey: c.res?.siteKey,
    }),
  ],
  "PUT /keys/:siteKey/config": [
    "config",
    (c) => {
      const changes = configChanges(c.before, c.after);
      const one = changes.length === 1 ? changes[0] : null;
      const scalar = (v) => v === null || typeof v !== "object";
      return {
        summary: !changes.length
          ? "saved the settings unchanged"
          : one?.field === "name"
            ? `renamed the key to ${quoted(one.to)}`
            : one && scalar(one.from) && scalar(one.to)
              ? `changed ${words(one.field)} from ${one.from ?? "default"} to ${one.to ?? "default"}`
              : one
                ? `changed ${words(one.field)}`
                : `changed ${plural(changes.length, "setting", "settings")}`,
        count: changes.length,
        detail: { changes },
      };
    },
  ],
  "DELETE /keys/:siteKey": [
    "keys",
    (c) => ({
      summary: `deleted the site key ${c.key}`,
      instanceOnly: true,
    }),
  ],
  "DELETE /projects/:pid": [
    "keys",
    (c) => ({
      summary: `deleted the project ${quoted(c.res?.project?.name ?? c.params.pid)} with ${plural(c.res?.project?.keys?.length ?? 0, "key", "keys")} and ${plural(c.res?.accounts ?? 0, "account", "accounts")}`,
      count: c.res?.project?.keys?.length,
      detail: { keys: c.res?.project?.keys?.map((k) => k.siteKey) },
      instanceOnly: true,
    }),
  ],
  "POST /projects": [
    "projects",
    (c) => ({
      summary: `created the project ${quoted(c.body?.name)}`,
      project: c.body?.siteKey,
    }),
  ],
  "PATCH /projects/:pid": [
    "projects",
    (c) => {
      const renamed =
        c.body?.name && c.body.name !== c.before?.name ? c.body.name : null;
      const changes = c.body?.account
        ? configChanges(
            { account: c.before?.account },
            { account: c.after?.account },
          )
        : [];
      const parts = [
        renamed && `renamed the project to ${quoted(renamed)}`,
        changes.length &&
          (changes.length === 1
            ? `changed ${words(changes[0].field)}`
            : `changed ${plural(changes.length, "account setting", "account settings")}`),
      ].filter(Boolean);
      return {
        summary: parts.join(" and ") || "saved the project unchanged",
        kind: renamed || !changes.length ? "projects" : "config",
        count: changes.length || undefined,
        detail: {
          changes: [
            ...(renamed
              ? [{ field: "name", from: c.before?.name ?? null, to: renamed }]
              : []),
            ...changes,
          ],
        },
      };
    },
  ],
  "POST /projects/:pid/keys": [
    "projects",
    (c) => {
      const k = c.res?.project?.keys?.find(
        (x) => x.siteKey === c.body?.siteKey,
      );
      return `moved the key ${quoted(k?.name || c.body?.siteKey)} into the project`;
    },
  ],
  "DELETE /projects/:pid/keys/:sk": [
    "projects",
    async (c) =>
      `moved the key ${quoted((await db.hget(`key:${c.params.sk}`, "name").catch(() => "")) || c.params.sk)} out of the project`,
  ],
  ...webhookRoutes("/projects/:pid/webhooks", ""),
  ...crud("/projects/:pid/feeds", "feeds", "feed"),
  "POST /keys/:siteKey/rotate-secret": ["keys", () => "reset the secret key"],
  "PUT /keys/:siteKey/rules": [
    "rules",
    async (c) => {
      const rev = c.res?.revision
        ? await getRevision(c.params.siteKey, c.res.revision)
        : null;
      const d = rev?.changes ?? diffRules([], c.res?.rules ?? []);
      return {
        summary: ruleSummary(d),
        count: diffCount(d),
        detail: { revision: c.res?.revision ?? null, ...d },
      };
    },
  ],
  "POST /keys/:siteKey/rules/revisions/:revision/restore": [
    "rules",
    (c) => ({
      summary: `restored revision ${c.params.revision} of the rules`,
      detail: {
        revision: c.res?.revision ?? null,
        from: Number(c.params.revision),
      },
    }),
  ],
  "POST /keys/:siteKey/shares": [
    "shares",
    (c) => `created ${named("share link", c.body?.name)}`,
  ],
  "DELETE /keys/:siteKey/shares/:id": ["shares", () => "revoked a share link"],
  "POST /keys/:siteKey/block-ip": [
    "blocks",
    (c) => `blocked the IP ${c.body?.ip || c.body?.value || ""}`.trim(),
  ],
  "POST /keys/:siteKey/unblock-ip": [
    "blocks",
    (c) => `unblocked the IP ${c.body?.ip || c.body?.value || ""}`.trim(),
  ],
  "POST /keys/:siteKey/blocks": ["blocks", blocksChange],
  ...webhookRoutes("/keys/:siteKey/webhooks", ""),
  ...webhookRoutes("/settings/webhooks", " on this server"),
  ...crud("/keys/:siteKey/feeds", "feeds", "feed"),
  "POST /keys/:siteKey/feeds/:id/rotate": [
    "feeds",
    (c) => `rotated the secret of the feed ${c.params.id}`,
  ],
  ...crud("/keys/:siteKey/metrics", "metrics", "metric"),
  ...crud("/keys/:siteKey/custom-signals", "signals", "custom signal"),
  "PUT /keys/:siteKey/signal-weights/:name": [
    "signals",
    (c) =>
      c.body?.off
        ? `turned off the signal ${c.params.name}`
        : `changed the weights of the signal ${c.params.name}`,
  ],
  "PUT /keys/:siteKey/connectors/:id": [
    "signals",
    (c) =>
      c.body?.enabled === false
        ? `turned off the ${c.params.id} connector`
        : `changed the ${c.params.id} connector`,
  ],
  "DELETE /keys/:siteKey/connectors/:id": [
    "signals",
    (c) => `removed the ${c.params.id} connector`,
  ],
  "DELETE /keys/:siteKey/signal-weights/:name": [
    "signals",
    (c) => `reset the weights of the signal ${c.params.name}`,
  ],
  "PUT /keys/:siteKey/explore/views": [
    "views",
    () => "saved the Explore views",
  ],
  "DELETE /keys/:siteKey/accounts/:account/trust": [
    "accounts",
    () => "cleared an account's trusted networks and browsers",
  ],
  "DELETE /keys/:siteKey/accounts": ["accounts", () => "erased an account"],
  "DELETE /keys/:siteKey/users/:account": [
    "accounts",
    () => "erased an account",
  ],
  "DELETE /keys/:siteKey/accounts/data": [
    "accounts",
    () => "deleted all account data",
  ],
  "POST /lists": ["lists", (c) => `created the list ${quoted(c.body?.name)}`],
  "POST /lists/disposable": ["lists", () => "added the disposable email list"],
  "PUT /lists/:id": [
    "lists",
    (c) =>
      `changed the list ${quoted(c.body?.name || c.listName || c.params.id)}`,
  ],
  "DELETE /lists/:id": [
    "lists",
    (c) => `deleted the list ${quoted(c.listName || c.params.id)}`,
  ],
  "POST /lists/:id/items": ["lists", listItems("added")],
  "PATCH /lists/:id/items": ["lists", listItems("changed")],
  "DELETE /lists/:id/items": ["lists", listItems("removed")],
  "POST /settings/apikeys": [
    "apikeys",
    (c) => `created the API key ${quoted(c.body?.name)}`,
  ],
  "DELETE /settings/apikeys/:id": [
    "apikeys",
    (c) => `deleted the API key ${quoted(c.apiKeyName || c.params.id)}`,
  ],
  "PUT /settings/headers": ["settings", () => "changed the location headers"],
  "PUT /settings/server": ["settings", () => "changed the network settings"],
  "PUT /settings/proxy-auth": [
    "access",
    () => "changed the sign-in proxy settings",
  ],
  "POST /settings/proxy-auth/secret": [
    "access",
    () => "reset the sign-in proxy secret",
  ],
  "PUT /settings/ratelimit": ["settings", () => "changed the rate limits"],
  "PUT /settings/cors": ["settings", () => "changed the allowed websites"],
  "PUT /settings/filtering": ["settings", () => "changed request filtering"],
  "POST /settings/ipdb/download": [
    "settings",
    () => "downloaded the IP database",
  ],
  "DELETE /settings/ipdb": ["settings", () => "removed the IP database"],
  "PUT /settings/assets": [
    "settings",
    () => "changed where widget files come from",
  ],
  "PUT /settings/update-check": ["settings", () => "changed the update check"],
  "PUT /settings/login-background": [
    "settings",
    () => "changed the sign-in background",
  ],
  "PUT /settings/login-background/image": [
    "settings",
    () => "uploaded a sign-in background",
  ],
  "DELETE /settings/login-background/image": [
    "settings",
    () => "removed the sign-in background",
  ],
  "PUT /settings/analytics": ["settings", () => "changed data and storage"],
  "POST /oauth/requests/:id": [
    "access",
    (c) =>
      c.body?.allow
        ? `connected an MCP app with ${c.body.access === "read" ? "read-only" : "full"} access`
        : "",
  ],
  "DELETE /oauth/grants/:id": ["access", () => "disconnected an MCP app"],
};

const SKIP = new Set([
  "POST /keys/:siteKey/accounts/lookup",
  "POST /keys/:siteKey/explore",
  "POST /keys/:siteKey/query",
  "POST /keys/:siteKey/act",
  "POST /keys/:siteKey/rules/preview",
  "POST /keys/:siteKey/rules/backtest",
  "POST /keys/:siteKey/feeds/:id/run",
  "POST /keys/:siteKey/webhooks/:id/test",
  "POST /keys/:siteKey/webhooks/:id/resend",
  "POST /settings/webhooks/:id/test",
  "POST /settings/assets/refresh",
  "POST /logout",
]);

const fallbackKind = (path) =>
  /block|review|cluster|decision/.test(path)
    ? "blocks"
    : path.startsWith("/settings")
      ? "settings"
      : path.startsWith("/lists")
        ? "lists"
        : "config";

const fallback = (c) => {
  if (VERBS[c.body?.action]) {
    const targets = c.body?.targets ?? [];
    const count = Number(c.res?.applied ?? targets.length) || 0;
    return {
      summary: blockPhrase(
        c.body.action,
        new Set(targets.map((x) => x.kind)),
        count,
        "",
      ),
      count,
    };
  }
  return {
    summary: `made a change through ${c.method} ${c.path}`,
    detail: { fields: Object.keys(c.body ?? {}).slice(0, 20) },
  };
};

export async function resolveActor(actor) {
  if (!actor) return CAP_ACTOR;
  if (actor.type === "api") {
    const name = await db.hget(`apikey:${actor.id}`, "name").catch(() => "");
    return { type: "api", id: actor.id, name: name || "API key" };
  }
  if (actor.type === "mcp") {
    const grant = parse(await db.get(`oauth:grant:${actor.grant}`)) ?? {};
    return {
      type: "mcp",
      id: actor.grant ? String(actor.grant).slice(-14) : undefined,
      name: grant.clientName || "MCP app",
    };
  }
  if (actor.type === "dashboard") {
    const session = actor.session
      ? (parse(await db.get(`session:${actor.session}`).catch(() => null)) ??
        {})
      : {};
    return {
      type: "dashboard",
      ...(actor.session && { id: actor.session.slice(-14) }),
      name: session.user || "Dashboard",
      ...(session.method && { via: session.method }),
      ...((session.browser || session.os) && {
        device: [session.browser, session.os].filter(Boolean).join(" on "),
      }),
    };
  }
  return {
    type: actor.type,
    ...(actor.id && { id: actor.id }),
    name: actor.name,
  };
}

async function push(list, entry) {
  await db.send("LPUSH", [list, JSON.stringify(entry)]);
  await db.send("LTRIM", [list, "0", String(KEEP - 1)]);
  await db.send("EXPIRE", [list, String(KEEP_MS / 1000)]);
  if (Math.random() > 0.02) return;
  const cutoff = Date.now() - KEEP_MS;
  for (let i = 0; i < KEEP; i += SCAN) {
    const page =
      (await db.send("LRANGE", [list, String(i), String(i + SCAN - 1)])) ?? [];
    const old = page.findIndex((raw) => (parse(raw)?.at ?? 0) < cutoff);
    if (old >= 0) {
      await db.send("LTRIM", [list, "0", String(Math.max(0, i + old - 1))]);
      if (i + old === 0) await db.del(list);
      return;
    }
    if (page.length < SCAN) return;
  }
}

export async function record({
  siteKey,
  keyName: knownName,
  kind,
  summary,
  actor,
  count,
  route,
  params,
  detail,
  instanceOnly,
  project,
}) {
  if (!summary) return null;
  const keyName =
    knownName ||
    (siteKey
      ? (await db.hget(`key:${siteKey}`, "name").catch(() => "")) || ""
      : "");
  const pid =
    project || (siteKey ? await scopeOf(siteKey).catch(() => null) : null);
  const entry = {
    id: uuidv7(),
    at: Date.now(),
    ...(siteKey && { siteKey, keyName }),
    ...(pid && { project: pid }),
    kind,
    summary,
    actor: actor ?? CAP_ACTOR,
    ...(count != null && { count }),
    ...(route && { route }),
    ...(params && Object.keys(params).length && { params: redact(params) }),
    ...(detail && { detail: redact(detail) }),
  };
  await push(INSTANCE_LOG, entry);
  if (siteKey && !instanceOnly) await push(keyLog(siteKey), entry);
  if (!siteKey && pid && !instanceOnly) await push(projectLog(pid), entry);
  defer(notifyConfigChange(entry).catch(() => {}));
  return entry;
}

export const recordRuleChange = (siteKey, previous, rules, revision, actor) => {
  const d = diffRules(previous, rules);
  if (!diffCount(d)) return Promise.resolve(null);
  return record({
    siteKey,
    kind: "rules",
    summary: ruleSummary(d),
    count: diffCount(d),
    actor,
    detail: { revision, ...d },
  });
};

export async function readLog(
  list,
  { kind, actor, siteKey, from, to, cursor, limit = PAGE },
) {
  const kinds = kind ? new Set(String(kind).split(",")) : null;
  const cutoff = Math.max(Number(from) || 0, Date.now() - KEEP_MS);
  const until = Number(to) || Infinity;
  const at = actor ? String(actor).indexOf(":") : -1;
  const actorType = at < 0 ? actor : String(actor).slice(0, at);
  const actorId = at < 0 ? undefined : String(actor).slice(at + 1);
  const out = [];
  let more = false;
  scan: for (let i = 0; i < KEEP; i += SCAN) {
    const page =
      (await db.send("LRANGE", [list, String(i), String(i + SCAN - 1)])) ?? [];
    for (const raw of page) {
      const e = parse(raw);
      if (!e) continue;
      if (e.at < cutoff) break scan;
      if (cursor && e.id >= cursor) continue;
      if (e.at > until) continue;
      if (kinds && !kinds.has(e.kind)) continue;
      if (siteKey && e.siteKey !== siteKey) continue;
      if (actorType && e.actor?.type !== actorType) continue;
      if (actorId && e.actor?.id !== actorId && e.actor?.name !== actorId)
        continue;
      if (out.length >= limit) {
        more = true;
        break scan;
      }
      out.push(e);
    }
    if (page.length < SCAN) break;
  }
  return { entries: out, next: more ? out.at(-1).id : null };
}

export async function readProjectLog(pid, keys, query) {
  const limit = Number(query.limit) || PAGE;
  const lists =
    query.siteKey === "project"
      ? [projectLog(pid)]
      : query.siteKey
        ? keys.includes(query.siteKey)
          ? [keyLog(query.siteKey)]
          : []
        : [...keys.map(keyLog), projectLog(pid)];
  const pages = await Promise.all(
    lists.map((list) =>
      readLog(list, { ...query, siteKey: undefined, limit: limit + 1 }),
    ),
  );
  const seen = new Set();
  const merged = pages
    .flatMap((p) => p.entries)
    .sort((a, b) => (a.id < b.id ? 1 : -1))
    .filter((e) => !seen.has(e.id) && seen.add(e.id));
  const entries = merged.slice(0, limit);
  return {
    entries,
    next: merged.length > limit ? entries.at(-1).id : null,
  };
}

const projectState = async (pid) => {
  const [name, config] = await Promise.all([
    db.hget(`project:${pid}`, "name"),
    db.hget(`key:${pid}`, "config"),
  ]).catch(() => []);
  return { name: name ?? undefined, account: parse(config)?.account };
};

const routeKey = (ctx) =>
  `${ctx.request.method} ${String(ctx.route ?? "").replace(/^\/server(?=\/)/, "")}`;

export const auditHook = new Elysia({ name: "audit" })
  .onBeforeHandle({ as: "global" }, async (ctx) => {
    const key = routeKey(ctx);
    const sk = ctx.params?.siteKey;
    if (key === "PUT /keys/:siteKey/config" && sk) {
      const [config, name] = await Promise.all([
        db.hget(`key:${sk}`, "config"),
        db.hget(`key:${sk}`, "name"),
      ]).catch(() => []);
      ctx.auditBefore = { name: name ?? undefined, ...parse(config) };
      return;
    }
    if (/^(PUT|DELETE|POST|PATCH) \/lists\/:id/.test(key) && ctx.params?.id)
      ctx.auditList = await db
        .hget(`list:${ctx.params.id}`, "name")
        .catch(() => "");
    if (key === "PATCH /projects/:pid" && ctx.params?.pid) {
      ctx.auditBefore = await projectState(ctx.params.pid);
      return;
    }
    if (key === "DELETE /keys/:siteKey" && sk)
      ctx.auditKeyName = await db.hget(`key:${sk}`, "name").catch(() => "");
    if (key === "DELETE /settings/apikeys/:id" && ctx.params?.id)
      ctx.auditApiKey = await db
        .hget(`apikey:${ctx.params.id}`, "name")
        .catch(() => "");
  })
  .onAfterResponse({ as: "global" }, async (ctx) => {
    const { request, route, actor, set } = ctx;
    if (!actor || request.method === "GET" || request.method === "HEAD") return;
    const status = typeof set.status === "number" ? set.status : 200;
    const res = ctx.responseValue;
    if (status >= 400 || res?.success === false) return;
    const path = String(route ?? "").replace(/^\/server(?=\/)/, "");
    const key = `${request.method} ${path}`;
    if (SKIP.has(key)) return;
    const spec = CHANGES[key];
    if (!spec && !String(route).startsWith("/server/")) return;
    try {
      const sk = ctx.params?.siteKey;
      const name =
        ctx.auditKeyName ||
        (sk ? (await db.hget(`key:${sk}`, "name").catch(() => "")) || "" : "");
      const after =
        key === "PUT /keys/:siteKey/config" && sk
          ? {
              name: (await db.hget(`key:${sk}`, "name")) ?? undefined,
              ...parse(await db.hget(`key:${sk}`, "config")),
            }
          : key === "PATCH /projects/:pid"
            ? await projectState(ctx.params.pid)
            : null;
      const listId = path.startsWith("/lists/:id") ? ctx.params?.id : null;
      const project =
        ctx.params?.pid ||
        (listId && /^(blk|chl|alw)_/.test(listId)
          ? listId.slice(4)
          : undefined);
      const [kind, describe] = spec ?? [fallbackKind(path), fallback];
      const out = await describe({
        method: request.method,
        path,
        body: ctx.body,
        res,
        params: ctx.params ?? {},
        key: name ? quoted(name) : sk,
        before: ctx.auditBefore,
        after,
        listName: ctx.auditList,
        apiKeyName: ctx.auditApiKey,
      });
      if (!out) return;
      const change = typeof out === "string" ? { summary: out } : out;
      await record({
        siteKey: change.siteKey ?? sk,
        kind,
        actor: await resolveActor(actor),
        keyName: name,
        project,
        route: key,
        params: ctx.params,
        ...change,
      });
    } catch (e) {
      console.warn("[cap] audit:", e.message);
    }
  });
