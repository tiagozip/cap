import { pawName } from "../../../capd/src/policy/pawname.js";
import { settingWords } from "../../../capd/src/setting-words.js";

const BLOCK_NOUNS = {
  cidr: "IP range",
  asn: "network",
  country: "country",
  device: "device",
};

const quoted = (v) => `"${String(v).slice(0, 80)}"`;
const plural = (n, one, many) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const named = (what, name) => (name ? `${what} ${quoted(name)}` : `a ${what}`);
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);

export const configChanges = (before, after, prefix = "") =>
  [
    ...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]),
  ].flatMap((k) => {
    const from = before?.[k] ?? null;
    const to = after?.[k] ?? null;
    if (JSON.stringify(from) === JSON.stringify(to)) return [];
    return isObject(from) || isObject(to)
      ? configChanges(from, to, `${prefix}${k}.`)
      : [{ field: `${prefix}${k}`, from, to }];
  });

export const configSummary = (changes) => {
  if (!changes.length) return "saved the settings unchanged";
  if (changes.length > 1) return `changed ${changes.length} settings`;
  const [{ field, from, to }] = changes;
  const words = settingWords(field);
  if (field === "name") return `renamed the key to ${quoted(to)}`;
  if (typeof to === "boolean")
    return `turned ${to ? "on" : "off"} ${words.replace(/^account enabled$/, "account protection")}`;
  const shown = (v) =>
    typeof v === "number" ? v.toLocaleString("en") : (v ?? "default");
  return typeof (from ?? "") !== "object" && typeof (to ?? "") !== "object"
    ? `changed ${words} from ${shown(from)} to ${shown(to)}`
    : `changed ${words}`;
};

const configEntry = (changes) => ({
  summary: configSummary(changes),
  count: changes.length,
  detail: { changes },
});

export const ruleEntry = (d, scope = "key") => {
  const rule = scope === "project" ? "account rule" : "rule";
  const count = d.added.length + d.removed.length + d.changed.length;
  const summary = () => {
    if (!count) return d.moved ? `reordered the ${rule}s` : "";
    if (count > 1) return `changed ${count} ${rule}s`;
    if (d.added.length) return `added the ${rule} ${quoted(d.added[0])}`;
    if (d.removed.length) return `removed the ${rule} ${quoted(d.removed[0])}`;
    return `changed the ${rule} ${quoted(d.changed[0].name)}`;
  };
  return { summary: summary(), count, detail: { scope, ...d } };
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
const SOURCES = {
  ip: ["IP", "IPs"],
  network: ["network", "networks"],
  country: ["country", "countries"],
};

const blocksEntry = ({ body, res }) => {
  if (body.dryRun) return null;
  const targets = body.targets ?? [];
  const kinds = new Set(
    body.entity ? [body.entity] : targets.map((x) => x.kind),
  );
  const count = Number(res.applied ?? targets.length) || 0;
  const nouns = (kinds.size === 1 && NOUNS[[...kinds][0]]) || [
    "entry",
    "entries",
  ];
  return {
    summary: `${VERBS[body.action]} ${plural(count, ...nouns)}${body.filter != null || body.entity ? " from Events" : ""}`,
    count,
    detail: {
      ...(body.note && { note: body.note }),
      sample: targets.slice(0, 5).map(({ kind, value }) => ({ kind, value })),
    },
  };
};

export const entryText = ({ kind, value }) => {
  if (kind === "asn") return `AS${value}`;
  if (kind === "account") return `the user ${value.slice(0, 8)}`;
  if (kind === "visitor") return `the device ${pawName(value)}`;
  return value;
};

const listItems =
  (verb, joiner) =>
  ({ body, list }) => {
    const items = body.items ?? [];
    return {
      summary: `${verb} ${items.length === 1 ? entryText(items[0]) : plural(items.length, "entry", "entries")} ${joiner} the list ${quoted(list.name)}`,
      count: items.length,
      detail: { sample: items.slice(0, 5).map((i) => `${i.kind} ${i.value}`) },
    };
  };

const crud = (base, kind, what) => ({
  [`POST ${base}`]: [kind, ({ body }) => `added ${named(what, body.name)}`],
  [`PUT ${base}/:id`]: [
    kind,
    ({ body }) => `changed ${named(what, body.name)}`,
  ],
  [`DELETE ${base}/:id`]: [
    kind,
    ({ params }) => `deleted the ${what} ${params.id}`,
  ],
});

const webhooks = (base, where) => ({
  [`POST ${base}`]: [
    "webhooks",
    ({ body }) => `added ${named("webhook", body.name)}${where}`,
  ],
  [`PUT ${base}/:id`]: [
    "webhooks",
    ({ body }) => `changed ${named("webhook", body.name)}${where}`,
  ],
  [`DELETE ${base}/:id`]: ["webhooks", () => `deleted a webhook${where}`],
  [`POST ${base}/:id/rotate`]: [
    "webhooks",
    () => `rotated a webhook secret${where}`,
  ],
});

const updateCheckChange = ({ enabled, pauseDays } = {}) =>
  pauseDays
    ? `paused update checks for ${pauseDays} ${pauseDays === 1 ? "day" : "days"}`
    : enabled === false
      ? "turned off update checks"
      : enabled
        ? "turned on update checks"
        : "changed the update check";

export const CHANGES = {
  "POST /keys": [
    "keys",
    ({ body, res }) => ({
      summary: `created the site key ${quoted(body.name || res.siteKey)}`,
      siteKey: res.siteKey,
    }),
  ],
  "PUT /keys/:siteKey/config": [
    "config",
    ({ config, key }) => configEntry(configChanges(config, key.config)),
  ],
  "DELETE /keys/:siteKey": [
    "keys",
    ({ key }) => `deleted the site key ${quoted(key.name)}`,
  ],
  "POST /keys/:siteKey/rotate-secret": ["keys", () => "reset the secret key"],
  "GET /keys/:siteKey/secret": ["keys", () => "revealed the secret key"],
  "POST /projects": [
    "projects",
    ({ body }) => `created the project ${quoted(body.name)}`,
  ],
  "PATCH /projects/:pid": [
    "projects",
    ({ body, config, key }) =>
      body.account
        ? {
            kind: "config",
            ...configEntry(
              configChanges(
                { account: config.account },
                { account: key.config.account },
              ),
            ),
          }
        : `renamed the project to ${quoted(body.name)}`,
  ],
  "DELETE /projects/:pid": [
    "keys",
    ({ res }) =>
      `deleted the project ${quoted(res.project.name)} with ${plural(res.project.keys.length, "key", "keys")} and ${plural(res.accounts, "account", "accounts")}`,
  ],
  "POST /projects/:pid/keys": [
    "projects",
    ({ body, res }) =>
      `moved the key ${quoted(res.project.keys.find((k) => k.siteKey === body.siteKey)?.name ?? body.siteKey)} into the project`,
  ],
  "PUT /keys/:siteKey/strict": [
    "config",
    ({ body }) => `turned on Strict for ${plural(body.hours, "hour", "hours")}`,
  ],
  "DELETE /keys/:siteKey/strict": ["config", () => "ended temporary Strict"],
  "PUT /keys/:siteKey/rules": ["rules", ({ ruleEntries }) => ruleEntries],
  "POST /keys/:siteKey/rules/revisions/:revision/restore": [
    "rules",
    ({ params, ruleEntries }) =>
      ruleEntries.map((e) => ({
        ...e,
        summary: `restored revision ${params.revision} of the ${e.detail.scope === "project" ? "account rules" : "rules"}`,
      })),
  ],
  "POST /keys/:siteKey/shares": [
    "shares",
    ({ body }) => `created ${named("share link", body.name)}`,
  ],
  "DELETE /keys/:siteKey/shares/:id": ["shares", () => "revoked a share link"],
  "POST /keys/:siteKey/block-ip": [
    "blocks",
    ({ body }) =>
      `blocked the ${BLOCK_NOUNS[body.type] ?? "IP"} ${body.ip || body.value}`,
  ],
  "POST /keys/:siteKey/unblock-ip": [
    "blocks",
    ({ body }) =>
      `unblocked the ${BLOCK_NOUNS[body.type] ?? "IP"} ${body.ip || body.value}`,
  ],
  "POST /keys/:siteKey/blocks": ["blocks", blocksEntry],
  "POST /keys/:siteKey/bots/:id/blocks": [
    "blocks",
    ({ body, res }) =>
      `${body.action === "unblock" ? "unblocked" : "blocked"} ${plural(res.applied, ...SOURCES[body.by])} a signal cluster used`,
  ],
  ...webhooks("/keys/:siteKey/webhooks", ""),
  ...webhooks("/settings/webhooks", " on this server"),
  ...crud("/keys/:siteKey/feeds", "feeds", "feed"),
  "POST /keys/:siteKey/feeds/:id/rotate": [
    "feeds",
    ({ params }) => `rotated the secret of the feed ${params.id}`,
  ],
  ...crud("/keys/:siteKey/metrics", "metrics", "metric"),
  ...crud("/keys/:siteKey/custom-signals", "signals", "custom signal"),
  "PUT /keys/:siteKey/signal-weights/:name": [
    "signals",
    ({ body, params }) =>
      body.off
        ? `turned off the signal ${params.name}`
        : `changed the weights of the signal ${params.name}`,
  ],
  "DELETE /keys/:siteKey/signal-weights/:name": [
    "signals",
    ({ params }) => `reset the weights of the signal ${params.name}`,
  ],
  ...crud("/keys/:siteKey/panels", "config", "panel"),
  "POST /keys/:siteKey/panels/:id/users/:account/actions": [
    "blocks",
    ({ body }) => `pressed "${body.label || body.action}" in a panel`,
  ],
  "PUT /keys/:siteKey/connectors/:id": [
    "signals",
    ({ body, params }) =>
      `${body.enabled === false ? "turned off" : "changed"} the ${params.id} connector`,
  ],
  "DELETE /keys/:siteKey/connectors/:id": [
    "signals",
    ({ params }) => `removed the ${params.id} connector`,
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
    () => "changed the review agent",
  ],
  "POST /keys/:siteKey/review": [
    "accounts",
    ({ body, res }) => ({
      summary: DECIDED[body.decision](
        plural(res.decided.length, "user", "users"),
      ),
      count: res.decided.length,
      ...(body.note && { detail: { note: body.note } }),
    }),
  ],
  "POST /keys/:siteKey/review/undo": [
    "accounts",
    ({ res }) =>
      `undid the last decision on ${plural(res.undone.length, "user", "users")}`,
  ],
  "POST /keys/:siteKey/review/:account": [
    "accounts",
    ({ body }) => ({
      summary: DECIDED[body.decision]("a user"),
      ...(body.note && { detail: { note: body.note } }),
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
  "DELETE /keys/:siteKey/users/:account": [
    "accounts",
    () => "erased an account",
  ],
  "DELETE /keys/:siteKey/accounts/data": [
    "accounts",
    () => "deleted all account data",
  ],
  "POST /lists": [
    "lists",
    ({ body }) => `created the list ${quoted(body.name)}`,
  ],
  "POST /lists/disposable": ["lists", () => "added the disposable email list"],
  "PUT /lists/:id": [
    "lists",
    ({ list }) => `changed the list ${quoted(list.name)}`,
  ],
  "DELETE /lists/:id": [
    "lists",
    ({ list }) => `deleted the list ${quoted(list.name)}`,
  ],
  "POST /lists/:id/items": ["lists", listItems("added", "to")],
  "PATCH /lists/:id/items": ["lists", listItems("changed", "on")],
  "DELETE /lists/:id/items": ["lists", listItems("removed", "from")],
  "POST /settings/apikeys": [
    "apikeys",
    ({ body }) => `created the API key ${quoted(body.name)}`,
  ],
  "DELETE /settings/apikeys/:id": [
    "apikeys",
    ({ apiKey }) => `deleted the API key ${quoted(apiKey.name)}`,
  ],
  "PUT /settings/headers": ["settings", () => "changed the location headers"],
  "PUT /settings/server": [
    "settings",
    ({ body }) => {
      if (body.auditDays !== undefined)
        return body.auditDays
          ? `set the audit log to be kept for ${body.auditDays} days`
          : "set the audit log to be kept forever";
      if ("ipListHours" in body || "ipListUpdates" in body)
        return "changed how the VPN, datacenter and Tor lists are downloaded";
      if ("disposableHours" in body || "disposableUpdates" in body)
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
  "DELETE /oauth/grants/:id": ["access", () => "disconnected an MCP app"],
};
