import { Elysia } from "elysia";
import { db } from "#db";
import { defer, uuidv7 } from "#platform";
import { projectAccount, projectOfStore, scopeOf } from "./account/scope.js";
import { getClientIp, sentFrom, sourceOf } from "./events/context.js";
import { listProject } from "./policy/lists.js";
import { pawName } from "./policy/pawname.js";
import { CAP_ACTOR, diffCount } from "./policy/revisions.js";
import { notifyConfigChange } from "./policy/webhooks.js";
import { getServerSettings } from "./server-settings.js";
import { settingWords } from "./setting-words.js";

const BLOCK_NOUNS = {
  cidr: "IP range",
  asn: "network",
  country: "country",
  device: "device",
};

const KEEP = 100_000;
const KEEP_FAILED = 10_000;
const DAY = 86_400;
const FOREVER = 36_500 * DAY;
const SCAN = 250;
const SCAN_MAX = 1000;
const PAGE = 50;
const SAMPLE = 5;
const HEAD = /^\{"id":"([^"]+)","at":(\d+)/;
export const INSTANCE_LOG = "audit:instance";
const SIGN_IN_LOG = "audit:sign-ins";
const FAILED_LOG = "audit:failed-sign-ins";
export const keyLog = (sk) => `audit:key:${sk}`;
export const projectLog = (pid) => `audit:project:${pid}`;

const keepFor = () => getServerSettings().auditDays * DAY || FOREVER;
const oldest = () => Date.now() - keepFor() * 1000;
const keepMost = (list) => (list === FAILED_LOG ? KEEP_FAILED : KEEP);

const SECRET = /secret|token|password|passphrase|authorization|cookie|apikey/i;
const quoted = (v) => `"${String(v).slice(0, 80)}"`;
const plural = (n, one, many) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const named = (what, name) => (name ? `${what} ${quoted(name)}` : `a ${what}`);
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

const DECIDED = {
  block: (who) => `blocked ${who} and marked them as fraud`,
  challenge: (who) => `marked ${who} as suspicious`,
  allow: (who) => `marked ${who} as safe`,
};

const blockPhrase = (action, kinds, count, from) => {
  const kind = kinds.size === 1 ? [...kinds][0] : null;
  const [one, many] = NOUNS[kind] ?? ["entry", "entries"];
  return `${VERBS[action] ?? "changed"} ${plural(count, one, many)}${from ? ` from ${from}` : ""}`;
};

const ruleSummary = (d, scope) => {
  const n = diffCount(d);
  const rule = scope === "project" ? "account rule" : "rule";
  if (!n) return `${d.moved ? "reordered" : "saved"} the ${rule}s`;
  if (n > 1) return `changed ${plural(n, rule, `${rule}s`)}`;
  if (d.added.length) return `added the ${rule} ${quoted(d.added[0])}`;
  if (d.removed.length) return `removed the ${rule} ${quoted(d.removed[0])}`;
  const c = d.changed[0];
  if (c.fields.length === 1 && "enabled" in c)
    return `turned ${c.enabled ? "on" : "off"} the ${rule} ${quoted(c.name)}`;
  return `changed the ${rule} ${quoted(c.name)}`;
};

const ruleEntries = (saved, summary) =>
  saved.map(({ siteKey, scope, revision, changes }) => ({
    summary: summary?.(scope) ?? ruleSummary(changes, scope),
    count: diffCount(changes),
    detail: { revision, scope, ...changes },
    ...(scope === "project" && {
      siteKey: undefined,
      keyName: undefined,
      project: projectOfStore(siteKey),
    }),
  }));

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
      c.body?.filter != null || c.body?.entity ? "Events" : "",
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

const entryText = (i) => {
  if (typeof i === "string") return i;
  if (i?.kind === "asn") return `AS${String(i.value).replace(/^AS/i, "")}`;
  if (i?.kind === "account") return `the user ${String(i.value).slice(0, 8)}`;
  if (i?.kind === "visitor") return `the device ${pawName(i.value)}`;
  return clip(String(i?.value ?? ""));
};

const listItems = (verb) => (c) => {
  const n = c.body?.items?.length ?? c.body?.values?.length ?? 0;
  const only = n === 1 && entryText((c.body.items ?? c.body.values)[0]);
  return {
    summary: `${verb} ${only || plural(n, "entry", "entries")} ${verb === "removed" ? "from" : verb === "added" ? "to" : "on"} ${c.listName ? `the list ${quoted(c.listName)}` : "a list"}`,
    count: n,
    detail: {
      sample: (c.body?.items ?? [])
        .slice(0, SAMPLE)
        .map((i) => (typeof i === "string" ? i : `${i.kind} ${i.value}`)),
    },
  };
};

const shown = (v) =>
  typeof v === "number" ? v.toLocaleString("en") : (v ?? "default");

const updateCheckChange = ({ enabled, pauseDays } = {}) =>
  pauseDays
    ? `paused update checks for ${pauseDays} ${pauseDays === 1 ? "day" : "days"}`
    : enabled === false
      ? "turned off update checks"
      : enabled
        ? "turned on update checks"
        : "changed the update check";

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
              ? typeof one.to === "boolean"
                ? `turned ${one.to ? "on" : "off"} ${settingWords(one.field).replace(/^account enabled$/, "account protection")}`
                : `changed ${settingWords(one.field)} from ${shown(one.from)} to ${shown(one.to)}`
              : one
                ? `changed ${settingWords(one.field)}`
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
      ...(c.res?.project && { project: c.res.project, inProjectLog: true }),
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
            ? `changed ${settingWords(changes[0].field)}`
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
  "PUT /keys/:siteKey/strict": [
    "config",
    (c) =>
      `turned on Strict for ${c.body?.hours} ${c.body?.hours === 1 ? "hour" : "hours"}`,
  ],
  "DELETE /keys/:siteKey/strict": ["config", () => "ended temporary Strict"],
  "POST /keys/:siteKey/rotate-secret": ["keys", () => "reset the secret key"],
  "PUT /keys/:siteKey/rules": ["rules", (c) => ruleEntries(c.rules ?? [])],
  "POST /keys/:siteKey/rules/revisions/:revision/restore": [
    "rules",
    (c) =>
      ruleEntries(
        c.rules ?? [],
        (scope) =>
          `restored revision ${c.params.revision} of the ${scope === "project" ? "account rules" : "rules"}`,
      ),
  ],
  "POST /keys/:siteKey/shares": [
    "shares",
    (c) => `created ${named("share link", c.body?.name)}`,
  ],
  "DELETE /keys/:siteKey/shares/:id": ["shares", () => "revoked a share link"],
  "POST /keys/:siteKey/block-ip": [
    "blocks",
    (c) =>
      `blocked the ${BLOCK_NOUNS[c.body?.type] ?? "IP"} ${c.body?.ip || c.body?.value || ""}`.trim(),
  ],
  "POST /keys/:siteKey/unblock-ip": [
    "blocks",
    (c) =>
      `unblocked the ${BLOCK_NOUNS[c.body?.type] ?? "IP"} ${c.body?.ip || c.body?.value || ""}`.trim(),
  ],
  "POST /keys/:siteKey/blocks": ["blocks", blocksChange],
  "POST /keys/:siteKey/flags": [
    "lists",
    (c) => {
      const changed = c.res?.changed ?? [];
      if (!changed.length) return null;
      const kinds = [...new Set(changed.map((t) => t.kind))];
      const [one, many] = {
        user: ["user", "users"],
        device: ["device", "devices"],
        ip: ["IP", "IPs"],
      }[kinds.length === 1 ? kinds[0] : ""] ?? ["entry", "entries"];
      return {
        summary: `${c.body.flagged ? "flagged" : "removed the flag from"} ${changed.length.toLocaleString("en")} ${changed.length === 1 ? one : many}`,
        count: changed.length,
        detail: { sample: changed.slice(0, SAMPLE) },
      };
    },
  ],
  "POST /keys/:siteKey/bots/:id/blocks": [
    "blocks",
    (c) => {
      const n = c.res?.applied ?? 0;
      const [one, many] = {
        ip: ["IP", "IPs"],
        network: ["network", "networks"],
        country: ["country", "countries"],
      }[c.body?.by] ?? ["source", "sources"];
      return `${c.body?.action === "unblock" ? "unblocked" : "blocked"} ${n} ${n === 1 ? one : many} a signal cluster used`;
    },
  ],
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
  "POST /keys/:siteKey/panels": [
    "config",
    (c) => `created the panel ${quoted(c.res?.panel?.name)}`,
  ],
  "PUT /keys/:siteKey/panels/:id": [
    "config",
    (c) =>
      c.res?.secret
        ? `replaced the secret of the panel ${quoted(c.res.panel.name)}`
        : `changed the panel ${quoted(c.res?.panel?.name)}`,
  ],
  "DELETE /keys/:siteKey/panels/:id": ["config", () => "deleted a panel"],
  "DELETE /keys/:siteKey/connectors/:id": [
    "signals",
    (c) => `removed the ${c.params.id} connector`,
  ],
  "DELETE /keys/:siteKey/signal-weights/:name": [
    "signals",
    (c) => `reset the weights of the signal ${c.params.name}`,
  ],
  "PUT /keys/:siteKey/explore/views": ["views", () => "saved the event views"],
  "POST /keys/:siteKey/review/agent/worker": [
    "access",
    () => "connected a computer to the review agent",
  ],
  "DELETE /keys/:siteKey/review/agent/worker": [
    "access",
    () => "disconnected the review agent's computer",
  ],
  "PUT /keys/:siteKey/review/agent": [
    "config",
    (c) =>
      typeof c.body?.enabled === "boolean" && Object.keys(c.body).length === 1
        ? `turned ${c.body.enabled ? "on" : "off"} the review agent`
        : "changed the review agent",
  ],
  "POST /keys/:siteKey/review": [
    "accounts",
    (c) => {
      const count = c.res.decided.length;
      return {
        summary: DECIDED[c.body.decision]?.(plural(count, "user", "users")),
        count,
        detail: {
          ...(c.body.note && { note: c.body.note }),
          ...(c.body.expires && { expires: c.body.expires }),
          sample: c.res.decided
            .slice(0, SAMPLE)
            .map(({ account }) => ({ kind: "user", value: account })),
        },
      };
    },
  ],
  "POST /keys/:siteKey/review/undo": [
    "accounts",
    (c) => {
      const count = c.res.undone.length;
      return (
        count && {
          summary: `undid the last decision on ${plural(count, "user", "users")}`,
          count,
        }
      );
    },
  ],
  "POST /keys/:siteKey/review/:account": [
    "accounts",
    (c) => ({
      summary: DECIDED[c.body?.decision]?.("a user"),
      detail: {
        ...(c.body?.note && { note: c.body.note }),
        ...(c.body?.expires && { expires: c.body.expires }),
      },
    }),
  ],
  "POST /keys/:siteKey/review/:account/undo": [
    "accounts",
    () => "undid the last decision on a user",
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
  "POST /lists/:id/refresh": [
    "lists",
    (c) => `downloaded the list ${quoted(c.listName || c.params.id)} again`,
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
  "POST /people": [
    "access",
    (c) =>
      c.res?.added ? `gave ${c.body.email} access` : `invited ${c.body.email}`,
  ],
  "PUT /people/:id": [
    "access",
    (c) =>
      c.body.disabled !== undefined
        ? `turned ${c.body.disabled ? "off" : "on"} the account of ${c.personName}`
        : c.body.admin !== undefined && c.body.admin !== c.auditAdmin
          ? `${c.body.admin ? "made" : "stopped"} ${c.personName} ${c.body.admin ? "an instance admin" : "being an instance admin"}`
          : c.body.access
            ? `changed what ${c.personName} can do`
            : `changed the details of ${c.personName}`,
  ],
  "PUT /people/:id/projects/:pid": [
    "access",
    (c) => ({
      summary: c.body.grant
        ? `changed what ${c.personName} can do in the project`
        : `removed ${c.personName} from the project`,
      project: c.params.pid,
      inProjectLog: true,
    }),
  ],
  "POST /people/:id/link": [
    "access",
    (c) => `made a new sign-in link for ${c.personName}`,
  ],
  "POST /people/:id/sign-out": [
    "access",
    (c) => `signed ${c.personName} out everywhere`,
  ],
  "DELETE /people/:id": ["access", (c) => `removed ${c.personName}`],
  "PUT /me/password": ["access", () => "changed their own password"],
  "POST /me/passkeys": ["access", () => "added a passkey"],
  "PATCH /me/passkeys/:id": ["access", () => "renamed a passkey"],
  "DELETE /me/passkeys/:id": ["access", () => "removed a passkey"],
  "DELETE /me/providers/:id": [
    "access",
    () => "disconnected a sign-in provider",
  ],
  "POST /me/two-factor": ["access", () => "turned on two-factor codes"],
  "POST /me/two-factor/codes": ["access", () => "made new recovery codes"],
  "POST /me/two-factor/off": [
    "access",
    (c) =>
      c.body?.email
        ? "turned off two-factor codes by email"
        : "turned off two-factor codes",
  ],
  "POST /me/two-factor/email": [
    "access",
    (c) => c.body?.code && "turned on two-factor codes by email",
  ],
  "PUT /me/security": [
    "access",
    (c) => {
      const { alerts, codeAlways } = c.body ?? {};
      if (codeAlways !== undefined)
        return `turned ${codeAlways ? "on" : "off"} two-factor codes after a passkey`;
      return (
        alerts !== undefined &&
        `turned ${alerts ? "on" : "off"} emails about new sign-ins`
      );
    },
  ],
  "DELETE /people/:id/two-factor": [
    "access",
    (c) => `turned off two-factor codes for ${c.personName}`,
  ],
  "PUT /settings/sign-in": ["access", () => "changed how people sign in"],
  "POST /settings/sign-in/sign-out-all": [
    "access",
    () => "signed all users out",
  ],
  "PUT /settings/email": ["settings", () => "changed how Cap sends email"],
  "DELETE /settings/email": ["settings", () => "turned off sending email"],
  "PUT /settings/headers": ["settings", () => "changed the location headers"],
  "PUT /settings/server": [
    "settings",
    (c) => {
      const has = (pattern) =>
        Object.keys(c.body ?? {}).some((k) => pattern.test(k));
      if (c.body?.auditDays !== undefined)
        return c.body.auditDays
          ? `set the audit log to be kept for ${plural(c.body.auditDays, "day", "days")}`
          : "set the audit log to be kept forever";
      if (has(/^(ipList|vpnList|datacenterList|torList)/))
        return "changed how the VPN, datacenter and Tor lists are downloaded";
      if (has(/^disposable/))
        return "changed how the temporary email list is downloaded";
      return "changed the network settings";
    },
  ],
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
  "PUT /settings/update-check": [
    "settings",
    ({ body }) => updateCheckChange(body),
  ],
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
  "POST /logout",
  "POST /keys/:siteKey/panels/:id/users/:account/actions",
  "POST /keys/:siteKey/review/agent/run",
  "POST /keys/:siteKey/review/agent/stop",
  "POST /keys/:siteKey/accounts/lookup",
  "POST /keys/:siteKey/explore",
  "POST /keys/:siteKey/query",
  "POST /keys/:siteKey/act",
  "POST /keys/:siteKey/rules/preview",
  "POST /keys/:siteKey/rules/backtest",
  "POST /keys/:siteKey/connectors/:id/test",
  "POST /keys/:siteKey/feeds/:id/run",
  "POST /keys/:siteKey/webhooks/:id/test",
  "POST /keys/:siteKey/webhooks/:id/resend",
  "POST /settings/webhooks/:id/test",
  "POST /settings/assets/refresh",
  "PUT /me",
  "POST /me/passkeys/options",
  "POST /me/two-factor/setup",
  "POST /me/two-factor/code",
  "POST /me/providers/:id/connect",
  "POST /settings/email/test",
]);

export const isDescribed = (key) => key in CHANGES || SKIP.has(key);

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

const personName = async (id) => {
  if (!id) return null;
  const [name, email] = await db
    .hmget(`person:${id}`, ["name", "email"])
    .catch(() => []);
  return name || email || "Someone who was removed";
};

export async function resolveActor(actor) {
  if (!actor) return CAP_ACTOR;
  const person = await personName(actor.person);
  if (actor.type === "api") {
    const name = await db.hget(`apikey:${actor.id}`, "name").catch(() => "");
    return {
      type: "api",
      id: actor.id,
      name: name || "API key",
      ...(person && { person }),
    };
  }
  if (actor.type === "mcp") {
    const grant = parse(await db.get(`oauth:grant:${actor.grant}`)) ?? {};
    return {
      type: "mcp",
      id: actor.grant ? String(actor.grant).slice(-14) : undefined,
      name: grant.clientName || "MCP app",
      ...(person && { person }),
    };
  }
  if (actor.type === "dashboard") {
    const session = actor.session
      ? (parse(await db.get(`session:${actor.session}`).catch(() => null)) ??
        {})
      : {};
    return {
      type: "dashboard",
      ...((actor.person || actor.session) && {
        id: actor.person ?? actor.session.slice(-14),
      }),
      name: person || session.user || "Dashboard",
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

async function trim(list) {
  const cutoff = oldest();
  let kept = 0;
  let end = keepMost(list);
  while (kept < end) {
    const mid = (kept + end) >> 1;
    const [raw] =
      (await db.send("LRANGE", [list, String(mid), String(mid)])) ?? [];
    if (raw && (parse(raw)?.at ?? 0) >= cutoff) kept = mid + 1;
    else end = mid;
  }
  if (kept) await db.send("LTRIM", [list, "0", String(kept - 1)]);
  else await db.del(list);
}

async function push(list, entry) {
  await db.send("LPUSH", [list, JSON.stringify(entry)]);
  await db.send("EXPIRE", [list, String(keepFor())]);
  if (Math.random() < 0.02) await trim(list);
}

export async function keepLogsFor() {
  const keys = await db.smembers("keys");
  const scopes = await Promise.all(keys.map((sk) => scopeOf(sk)));
  const empty = await db.smembers("projects:empty");
  for (const list of new Set([
    INSTANCE_LOG,
    SIGN_IN_LOG,
    FAILED_LOG,
    ...keys.map(keyLog),
    ...[...scopes, ...empty].map(projectLog),
  ])) {
    if (!(await db.exists(list))) continue;
    await trim(list);
    await db.send("EXPIRE", [list, String(keepFor())]);
  }
}

const allEntries = async (list) =>
  (await db.send("LRANGE", [list, "0", "-1"])) ?? [];

export async function carryLogs(from, pid) {
  const to = projectLog(pid);
  const entries = new Map();
  for (const list of [...from, to])
    for (const raw of await allEntries(list)) {
      const id = parse(raw)?.id;
      if (id) entries.set(id, raw);
    }
  if (!entries.size) return;
  const kept = [...entries]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-KEEP)
    .map(([, raw]) => raw);
  await db.del(to);
  for (let i = 0; i < kept.length; i += SCAN)
    await db.send("LPUSH", [to, ...kept.slice(i, i + SCAN)]);
  await db.send("EXPIRE", [to, String(keepFor())]);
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
  inProjectLog = !siteKey && !instanceOnly,
  project,
  from,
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
    ...(from && Object.keys(from).length && { from }),
  };
  const logs = [INSTANCE_LOG];
  if (siteKey && !instanceOnly) logs.push(keyLog(siteKey));
  if (pid && inProjectLog) logs.push(projectLog(pid));
  await Promise.all(logs.map((log) => push(log, entry)));
  const { from: _, ...told } = entry;
  defer(notifyConfigChange(told).catch(() => {}));
  return entry;
}

const METHOD_WORDS = {
  Password: "a password",
  Passkey: "a passkey",
  "Email code": "an emailed code",
  "Email link": "an emailed link",
  "Sign-in proxy": "the sign-in proxy",
  "Admin key": "the admin key",
};
export const withMethod = (method) =>
  method ? ` with ${METHOD_WORDS[method] ?? method}` : "";

export async function recordSignIn({
  summary,
  person,
  name,
  failed,
  from,
  detail,
  actor,
}) {
  const known = person?.name || person?.email;
  const entry = {
    id: uuidv7(),
    at: Date.now(),
    kind: failed ? "failed_signins" : "signins",
    summary,
    actor: actor ?? {
      type: known || !failed ? "dashboard" : "unknown",
      ...(person?.id && { id: person.id }),
      name: known || name || "",
    },
    ...(detail && { detail }),
    ...(from && Object.keys(from).length && { from }),
  };
  await push(failed ? FAILED_LOG : SIGN_IN_LOG, entry).catch((e) =>
    console.warn("[cap] audit:", e.message),
  );
  return entry;
}

export async function recordRuleChanges(saved) {
  for (const change of saved.filter((x) => diffCount(x.changes)))
    await record({
      siteKey: change.siteKey,
      kind: "rules",
      actor: CAP_ACTOR,
      ...ruleEntries([change])[0],
    });
}

const searchText = (e) =>
  [
    e.summary,
    e.keyName,
    e.actor?.name,
    e.actor?.person,
    JSON.stringify(e.detail ?? {}),
    JSON.stringify(e.from ?? {}),
  ]
    .join(" ")
    .toLowerCase();

export async function readLog(
  list,
  { kind, actor, siteKey, shared, q, from, to, cursor, limit = PAGE, sources },
) {
  const kinds = kind ? new Set(String(kind).split(",")) : null;
  const needle = String(q ?? "")
    .trim()
    .toLowerCase();
  const cutoff = Math.max(Number(from) || 0, oldest());
  const until = Number(to) || Infinity;
  const at = actor ? String(actor).indexOf(":") : -1;
  const actorType = at < 0 ? actor : String(actor).slice(0, at);
  const actorId = at < 0 ? undefined : String(actor).slice(at + 1);
  const kindMarks =
    kinds && [...kinds].map((k) => `"kind":${JSON.stringify(k)}`);
  const siteMark = siteKey && `"siteKey":${JSON.stringify(siteKey)}`;
  const out = [];
  let more = false;
  let size = Number(limit) + 1;
  const most = keepMost(list);
  scan: for (let i = 0; i < most; ) {
    const end = Math.min(i + size, most);
    const page =
      (await db.send("LRANGE", [list, String(i), String(end - 1)])) ?? [];
    for (const raw of page) {
      const [, id, ts] = HEAD.exec(raw) ?? [];
      if (!id) continue;
      if (ts < cutoff) break scan;
      if (ts > until || (cursor && id >= cursor)) continue;
      if (kindMarks && !kindMarks.some((mark) => raw.includes(mark))) continue;
      if (siteMark && !raw.includes(siteMark)) continue;
      const e = parse(raw);
      if (!e) continue;
      if (!sources) delete e.from;
      if (kinds && !kinds.has(e.kind)) continue;
      if (siteKey && e.siteKey !== siteKey) continue;
      if (shared && e.siteKey) continue;
      if (needle && !searchText(e).includes(needle)) continue;
      if (actorType && e.actor?.type !== actorType) continue;
      if (actorId && e.actor?.id !== actorId && e.actor?.name !== actorId)
        continue;
      if (out.length >= limit) {
        more = true;
        break scan;
      }
      out.push(e);
    }
    if (page.length < end - i) break;
    i = end;
    size = size < SCAN ? SCAN : SCAN_MAX;
  }
  return { entries: out, next: more ? out.at(-1).id : null };
}

async function mergeLogs(logs, query) {
  const limit = Number(query.limit) || PAGE;
  const pages = await Promise.all(
    logs.map(([list, narrow]) =>
      readLog(list, {
        ...query,
        ...narrow,
        siteKey: undefined,
        limit: limit + 1,
      }),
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

const SIGN_IN_KINDS = { signins: SIGN_IN_LOG, failed_signins: FAILED_LOG };

export const readInstanceLog = (query) => {
  const all = { ...query, sources: true };
  if (query.siteKey) return readLog(INSTANCE_LOG, all);
  const kinds = query.kind && String(query.kind).split(",");
  const logs = Object.entries(SIGN_IN_KINDS)
    .filter(([kind]) => !kinds || kinds.includes(kind))
    .map(([, log]) => [log]);
  if (!kinds || kinds.some((kind) => !SIGN_IN_KINDS[kind]))
    logs.push([INSTANCE_LOG]);
  return mergeLogs(logs, all);
};

export const readKeyLog = (sk, pid, query) =>
  mergeLogs(
    [
      [keyLog(sk)],
      ...(!query.kind || query.kind.split(",").includes("rules")
        ? [[projectLog(pid), { kind: "rules", shared: true }]]
        : []),
    ],
    query,
  );

export async function readProjectLog(pid, keys, query) {
  if (query.siteKey === "project")
    return mergeLogs([[projectLog(pid), { shared: true }]], query);
  if (!query.siteKey)
    return mergeLogs(
      [...keys, null].map((k) => [k ? keyLog(k) : projectLog(pid)]),
      query,
    );
  return keys.includes(query.siteKey)
    ? readKeyLog(query.siteKey, pid, query)
    : { entries: [], next: null };
}

const projectState = async (pid) => {
  const [name, account] = await Promise.all([
    db.hget(`project:${pid}`, "name"),
    projectAccount(pid),
  ]).catch(() => []);
  return { name: name ?? undefined, account };
};

const keyState = async (sk) => {
  const [name, config, { account }] = await Promise.all([
    db.hget(`key:${sk}`, "name"),
    db.hget(`key:${sk}`, "config"),
    projectState(await scopeOf(sk)),
  ]);
  return { name: name ?? undefined, ...parse(config), account };
};

const routeKey = (ctx) =>
  `${ctx.request.method} ${String(ctx.route ?? "").replace(/^\/server(?=\/)/, "")}`;

export const auditHook = new Elysia({ name: "audit" })
  .onBeforeHandle({ as: "global" }, async (ctx) => {
    const key = routeKey(ctx);
    const path = key.slice(key.indexOf(" ") + 1);
    if (
      !/^(GET|HEAD) /.test(key) &&
      String(ctx.route ?? "").startsWith("/server/")
    )
      sentFrom(ctx.request, getClientIp(ctx.request, ctx.server));
    const sk = ctx.params?.siteKey;
    if (key === "PUT /keys/:siteKey/config" && sk) {
      ctx.auditBefore = await keyState(sk).catch(() => {});
      return;
    }
    if (/^(PUT|DELETE|POST|PATCH) \/lists\/:id/.test(key) && ctx.params?.id)
      [ctx.auditList, ctx.auditListProject] = await Promise.all([
        db.hget(`list:${ctx.params.id}`, "name"),
        listProject(ctx.params.id),
      ]).catch(() => []);
    if (key === "PATCH /projects/:pid" && ctx.params?.pid) {
      ctx.auditBefore = await projectState(ctx.params.pid);
      return;
    }
    if (key === "DELETE /keys/:siteKey" && sk)
      ctx.auditKeyName = await db.hget(`key:${sk}`, "name").catch(() => "");
    if (path.startsWith("/people/:id")) {
      const [name, email, admin] = await db.hmget(`person:${ctx.params.id}`, [
        "name",
        "email",
        "admin",
      ]);
      ctx.auditPerson = name || email;
      ctx.auditAdmin = admin === "true";
    }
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
          ? await keyState(sk)
          : key === "PATCH /projects/:pid"
            ? await projectState(ctx.params.pid)
            : null;
      const project =
        ctx.params?.pid ||
        ctx.auditListProject ||
        (key === "POST /lists" ? await listProject(res.id) : undefined);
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
        personName: ctx.auditPerson,
        auditAdmin: ctx.auditAdmin,
        rules: ctx.auditRules,
      });
      const items = [out].flat().filter(Boolean);
      const [by, from] = items.length
        ? await Promise.all([
            resolveActor(actor),
            sourceOf(request, ctx.server),
          ])
        : [];
      for (const item of items) {
        const change = typeof item === "string" ? { summary: item } : item;
        await record({
          siteKey: change.siteKey ?? sk,
          kind,
          actor: by,
          keyName: name,
          project,
          route: key,
          params: ctx.params,
          from,
          ...change,
        });
      }
    } catch (e) {
      console.warn("[cap] audit:", e.message);
    }
  });
