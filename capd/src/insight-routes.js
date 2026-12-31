import { Elysia, t } from "elysia";
import { db } from "#db";
import { ENTITY_EXPORT_MAX, entityDirectoryCsv } from "./account/admin.js";
import { addedBy } from "./account/blocking.js";
import { listCustomSignals } from "./account/custom-signals.js";
import { keyListEntries, keyListIndex } from "./account/list-pages.js";
import { accountsGate, readableKeys, scopeOf } from "./account/scope.js";
import { authBeforeHandle } from "./auth.js";
import { readEvents } from "./event-read.js";
import { expandRange, parseFilters, resolveRange } from "./events/analytics.js";
import {
  blockBotSources,
  botSources,
  listBots,
  SOURCE_KINDS,
} from "./events/bots.js";
import { checkActivity } from "./events/checks.js";
import { EXPORT_FORMATS, exportEvents } from "./events/export.js";
import { getQueries, getStore } from "./events/index.js";
import { movers } from "./events/movers.js";
import { profileQueries } from "./events/profile-queries.js";
import {
  EXPLORE_FIELDS,
  EXPLORE_GROUPS,
  EXPLORE_OPS,
  EXPLORE_SPLITS,
  ExploreError,
  LIST_KINDS,
  READ_LIMITS,
} from "./events/queries.js";
import { checkBudget } from "./events/query-engine.js";
import { ENUMS, SIGNALS } from "./events/schema.js";
import { coversProject, scopeGuard, usesList } from "./guards.js";
import { hidesPersonal, reachesKeys } from "./people/access.js";
import { asksForPersonal } from "./people/personal.js";
import { backtestAccountRules } from "./policy/backtest.js";
import { botMarks } from "./policy/bots.js";
import { eventContextDetail } from "./policy/event-context.js";
import { listHits } from "./policy/list-hits.js";
import { readViews } from "./policy/list-migration.js";
import {
  entriesMatching,
  getList,
  projectLists,
  updateItems,
} from "./policy/lists.js";
import { previewRules } from "./policy/preview.js";
import { ruleConditions } from "./policy/rule-order.js";
import { ruleStats } from "./policy/rule-stats.js";
import {
  isListField,
  keyRules,
  MAX_RULES,
  validateRules,
} from "./policy/rules.js";
import valkeyRateLimit from "./ratelimit.js";

const keyExists = async (siteKey) => !!(await db.exists(`key:${siteKey}`));

const sourceFields = {
  by: t.Union(Object.keys(SOURCE_KINDS).map((k) => t.Literal(k))),
  range: t.Optional(
    t.Union(["24h", "7d", "30d", "90d"].map((r) => t.Literal(r))),
  ),
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
};

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const EXPLORE_RANGES = ["1h", "24h", "7d", "30d", "90d", "1y", "all"];

export const EVENT_SCOPE = {
  keys: t.Optional(
    t.Literal("all", {
      description:
        "Read the events of every key in the project instead of only this one",
    }),
  ),
  tree: t.Optional(
    t.String({
      maxLength: 16_000,
      description:
        "JSON filter tree of $and and $or groups of { field, op, value }, on top of f and q",
    }),
  ),
};

const exploreRange = t.Optional(
  t.Union([
    t.Union(EXPLORE_RANGES.map((r) => t.Literal(r))),
    t.Object({ from: t.Number(), to: t.Number() }),
  ]),
);

export const resolveExploreRange = async (siteKey, range) =>
  resolveRange(
    await expandRange(
      siteKey,
      range && typeof range === "object"
        ? { from: range.from, to: range.to }
        : { range: range ?? "24h" },
    ),
  );

export const exploreReady = () => {
  const kind = getStore()?.kind;
  return !!getQueries()?.explore && kind !== "redis" && kind !== "off";
};

const LIST_KEYS = {
  ip: (e) => e.ip && `ip:${e.ip.toLowerCase()}`,
  asn: (e) => e.asn && `asn:${e.asn}`,
  org: (e) => e.asn_org && `org:${e.asn_org.toLowerCase()}`,
  country: (e) => e.country && `country:${e.country.toUpperCase()}`,
  visitor: (e) => e.fp && `visitor:${e.fp}`,
  account: (e) => e.account && `account:${e.account.toLowerCase()}`,
  origin: (e) =>
    e.origin && entriesMatching("origin", e.origin).map((v) => `origin:${v}`),
  lang: (e) =>
    e.lang && entriesMatching("lang", e.lang).map((v) => `lang:${v}`),
};

const listKeysOf = (e) =>
  Object.values(LIST_KEYS)
    .flatMap((f) => f(e))
    .filter(Boolean);

const listEntryLive = (raw) => {
  if (raw == null) return false;
  if (/^\d+$/.test(raw)) return !Number(raw) || Number(raw) > Date.now();
  try {
    const m = JSON.parse(raw);
    return !m.e || m.e > Date.now();
  } catch {
    return true;
  }
};

export async function attachLists(rows, siteKey, scope) {
  if (!rows.length) return rows;
  if (scope?.keyAccess && !scope.keyAccess.get(siteKey)?.rules) return rows;
  if (scope?.siteKeys && !(await coversProject(scope, siteKey))) return rows;
  const lists = (await keyLists(siteKey)).filter((l) => l.count);
  if (!lists.length) return rows.map((r) => ({ ...r, lists: [] }));
  const entries = [...new Set(rows.flatMap(listKeysOf))];
  if (!entries.length) return rows.map((r) => ({ ...r, lists: [] }));
  const hits = await Promise.all(
    lists.map(async (l) => {
      const values = await db.hmget(`list:${l.id}:items`, entries);
      return new Set(entries.filter((_, i) => listEntryLive(values?.[i])));
    }),
  );
  return rows.map((r) => {
    const mine = listKeysOf(r);
    return {
      ...r,
      lists: lists
        .filter((_, i) => mine.some((e) => hits[i].has(e)))
        .map((l) => ({ id: l.id, name: l.name })),
    };
  });
}

export const keyLists = async (siteKey) => projectLists(await scopeOf(siteKey));

const PAIRED = new Set(["origin", "lang"]);

export const filterLists = async (siteKey, filter) => {
  const ids = new Set();
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    for (const k of n.$and ?? n.$or ?? [n.$not]) walk(k);
    if (n.field === "list" && typeof n.value === "string") ids.add(n.value);
  };
  walk(filter);
  if (!ids.size) return {};
  if (ids.size > 5) throw new ExploreError("Filter on up to 5 lists at once");
  const visible = new Set((await keyLists(siteKey)).map((l) => l.id));
  const cap = getStore()?.kind === "d1" ? 60 : 2000;
  const shown = [...ids].filter((id) => visible.has(id));
  const sizes = await Promise.all(
    shown.map((id) => db.send("HLEN", [`list:${id}:items`])),
  );
  const over = shown.find((_, i) => Number(sizes[i]) > cap);
  if (over)
    throw new ExploreError(
      `${(await db.hget(`list:${over}`, "name")) || over} has ${Number(sizes[shown.indexOf(over)])} entries, and filters can use lists of up to ${cap}`,
    );
  const found = await Promise.all(shown.map((id) => getList(id)));
  const out = {};
  for (const list of found.filter(Boolean)) {
    const items = {};
    for (const { kind, value } of list.items) {
      if (!LIST_KINDS.includes(kind)) continue;
      items[kind] ??= [];
      items[kind].push(kind === "asn" ? Number(value) : value);
    }
    const size = Object.entries(items).reduce(
      (a, [kind, v]) => a + v.length * (PAIRED.has(kind) ? 2 : 1),
      0,
    );
    if (size > cap)
      throw new ExploreError(
        `${list.name} has ${size} entries, and filters can use lists of up to ${cap}`,
      );
    out[list.id] = items;
  }
  return out;
};

const VIEW_LIMIT = 30;

const filterNode = t.Recursive((self) =>
  t.Union([
    t.Object({
      $and: t.Array(self, { maxItems: 20 }),
      off: t.Optional(t.Boolean()),
    }),
    t.Object({ $not: self, off: t.Optional(t.Boolean()) }),
    t.Object({
      $or: t.Array(self, { maxItems: 20 }),
      off: t.Optional(t.Boolean()),
    }),
    t.Object({
      field: t.String({ maxLength: 40 }),
      op: t.String({ maxLength: 12 }),
      value: t.Optional(t.Any()),
      off: t.Optional(t.Boolean()),
    }),
  ]),
);

const viewSchema = t.Object({
  id: t.String({ minLength: 1, maxLength: 40, pattern: "^[A-Za-z0-9_-]+$" }),
  name: t.String({ minLength: 1, maxLength: 80 }),
  filters: t.Optional(t.Any()),
  groupBy: t.Optional(t.Union([t.String({ maxLength: 20 }), t.Null()])),
  columns: t.Optional(t.Array(t.String({ maxLength: 40 }), { maxItems: 30 })),
  range: t.Optional(t.Any()),
  split: t.Optional(t.Any()),
  chart: t.Optional(t.String({ maxLength: 10 })),
  f: t.Optional(t.Array(t.String({ maxLength: 240 }), { maxItems: 24 })),
  q: t.Optional(t.String({ maxLength: 200 })),
  keys: t.Optional(t.Union([t.Literal("this"), t.Literal("all")])),
});

const rangeSchema = t.Optional(
  t.Union([t.Literal("1h"), t.Literal("24h"), t.Literal("7d")]),
);

export const insightRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 240, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .post(
    "/keys/:siteKey/rules/preview",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const { rules, error } = validateRules(body.rules, {
        known: await keyRules(params.siteKey),
      });
      if (error) return fail(set, 400, error);
      const lists = new Set((await keyLists(params.siteKey)).map((l) => l.id));
      const missing = rules.find((r) =>
        ruleConditions(r).some(
          (c) => isListField(c.field) && !lists.has(c.value),
        ),
      );
      if (missing)
        return fail(
          set,
          400,
          `Rule "${missing.name}" uses a list that isn't in this key's project`,
        );
      return previewRules(params.siteKey, rules, { range: body.range });
    },
    {
      body: t.Object({
        rules: t.Array(t.Any(), { maxItems: MAX_RULES * 2 }),
        range: rangeSchema,
      }),
      detail: {
        tags: ["Rules"],
        summary: "Preview rules against recent traffic",
        description:
          "Replays a draft rule set against the key's recent redeems and stopped challenges, without saving it. Returns per-rule matches and how the outcome would change compared with the saved rules.",
      },
    },
  )
  .get(
    "/keys/:siteKey/analytics/movers",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return movers(params.siteKey, {
        range: query.range,
        filters: parseFilters(query.f),
        q: query.q?.trim() || undefined,
      });
    },
    {
      query: t.Object({
        range: t.Optional(
          t.Union([
            t.Literal("1h"),
            t.Literal("24h"),
            t.Literal("7d"),
            t.Literal("30d"),
          ]),
        ),
        f: t.Optional(t.Union([t.String(), t.Array(t.String())])),
        q: t.Optional(t.String({ maxLength: 120 })),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "What changed",
        description:
          "Countries, networks, signals, agents, block reasons, browsers and rules whose volume moved most against the previous period, after scaling for overall traffic change.",
      },
    },
  )
  .get(
    "/lists/:id/hits",
    async ({ params, query, set }) =>
      (await listHits(params.id, {
        range: query.range,
        entries: query.entries?.split("\n"),
      })) ?? fail(set, 404, "List not found"),
    {
      query: t.Object({
        entries: t.Optional(t.String({ maxLength: 16_000 })),
        range: t.Optional(
          t.Union([t.Literal("24h"), t.Literal("7d"), t.Literal("30d")]),
        ),
      }),
      detail: {
        tags: ["Lists"],
        summary: "List entry hits",
        description:
          "How many events on the keys of the list's project matched each IP, ASN, network, country and visitor entry over a range. CIDR and user agent entries aren't counted. entries counts only the ones it names, one kind:value per line. Without it, only the list's first 1,000 entries are counted, or 200 on D1.",
      },
    },
  )
  .patch(
    "/lists/:id/items",
    async ({ params, body, set }) => {
      const res = await updateItems(params.id, body.items);
      if (!res.success) set.status = 404;
      return res;
    },
    {
      body: t.Object({
        items: t.Array(
          t.Object({
            kind: t.String({ maxLength: 20 }),
            value: t.String({ maxLength: 256 }),
            ttl: t.Optional(t.Number({ minimum: 0, maximum: 315_360_000 })),
            expires: t.Optional(t.Number({ minimum: 0 })),
            note: t.Optional(t.String({ maxLength: 200 })),
          }),
          { minItems: 1, maxItems: 1_000 },
        ),
      }),
      detail: {
        tags: ["Lists"],
        summary: "Change list entries",
        description:
          "Change the expiry or note of entries already on a list, without changing when they were added or by whom. ttl is seconds from now, and 0 means the entry never expires. expires is a Unix time in milliseconds instead, and 0 also clears it. An empty note clears it. Entries that aren't on the list come back in missing.",
      },
    },
  )
  .get(
    "/keys/:siteKey/lists",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return keyListIndex(await scopeOf(params.siteKey));
    },
    {
      detail: {
        tags: ["Lists"],
        summary: "Lists on a key",
        description:
          "The lists this key can use: the ones you made in its project, the project's own block, challenge, allow and fraudulent email domain lists, and the disposable email domains, which Cap keeps for the whole server. Each list has its live entries per kind and the rules on this key and on the project's other keys that use it. keys is how many keys the project has.",
      },
    },
  )
  .get(
    "/keys/:siteKey/lists/:id",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const data = await keyListEntries(
        await scopeOf(params.siteKey),
        params.id,
        {
          ...(await expandRange(params.siteKey, {
            range: query.range ?? "7d",
            from: query.from,
            to: query.to,
          })),
          search: query.search,
          kind: query.kind,
          page: query.page,
          limit: query.limit,
        },
      );
      return data ?? fail(set, 404, "List not found");
    },
    {
      query: t.Object({
        range: t.Optional(
          t.Union([
            t.Literal("24h"),
            t.Literal("7d"),
            t.Literal("30d"),
            t.Literal("90d"),
            t.Literal("all"),
          ]),
        ),
        from: t.Optional(t.Numeric()),
        to: t.Optional(t.Numeric()),
        search: t.Optional(t.String({ maxLength: 120 })),
        kind: t.Optional(t.String({ maxLength: 20 })),
        page: t.Optional(t.Integer({ minimum: 1, maximum: 10_000 })),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
      }),
      detail: {
        tags: ["Lists"],
        summary: "A list's entries on a key",
        description:
          "One list with a page of its live entries, newest first, with each entry's note, who added it and when it expires. User, device and IP entries also carry this key's scores and activity in the range, 7 days by default. search matches the value, note or label, and kind narrows to one entry kind such as account, visitor or ip. The response also names the rules on this key that use the list.",
      },
    },
  )
  .get(
    "/keys/:siteKey/analytics/checks",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return checkActivity(params.siteKey, { range: query.range });
    },
    {
      query: t.Object({
        range: t.Optional(
          t.Union([t.Literal("24h"), t.Literal("7d"), t.Literal("30d")]),
        ),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "Check activity",
        description:
          "How often each risk signal and AI agent fired over a range, with blocks, a time series and the previous period's count, plus the number of solve attempts for rates.",
      },
    },
  )
  .get(
    "/keys/:siteKey/bots",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return listBots(params.siteKey, query);
    },
    {
      query: t.Object({
        range: t.Optional(
          t.Union([
            t.Literal("24h"),
            t.Literal("7d"),
            t.Literal("30d"),
            t.Literal("90d"),
          ]),
        ),
        from: t.Optional(t.Numeric()),
        to: t.Optional(t.Numeric()),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "Signal clusters",
        description:
          "Groups solve attempts that set off the same signals, whatever browser, IP or language it claims. Each cluster has its attempts, how many passed, its networks and claimed browsers, and 90 days of history. When a rule on the key blocks every attempt of a cluster, block has the rule's id and name, since (when the current block started, null when the rule history doesn't say), stopped (attempts that rule turned away since from, up to 90 days back) and last (the cluster's latest attempt). block.compare has the attempts and passes in the same number of days before and after the block, up to 30. block.disguise is a cluster that first showed up within 30 days after the block, shares at least three marks and two thirds of all marks with the blocked one, and used one of its networks. Everything in block covers the time up to now, whatever range you ask for. setting names the key setting that stops the cluster when no rule does: obvious, automation or signal:<id>. The same tool set up the same way gets the same id and name on every server. Visitors with only weak marks aren't listed.",
      },
    },
  )
  .get(
    "/keys/:siteKey/bots/:id/sources",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      if (!botMarks(params.id).length) return fail(set, 404, "Bot not found");
      return botSources(params.siteKey, params.id, query);
    },
    {
      query: t.Object({
        ...sourceFields,
        passed: t.Optional(t.BooleanString()),
        page: t.Optional(t.Integer({ minimum: 1, maximum: 10_000 })),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 1000 })),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "A signal cluster's sources",
        description:
          "The IPs, networks or countries a cluster used, busiest first, 50 per page or up to 1,000 with limit, with attempts, how many passed and whether each is on the key's block list. by is ip, network or country. passed keeps only sources with attempts that were flagged but not blocked.",
      },
    },
  )
  .post(
    "/keys/:siteKey/bots/:id/blocks",
    async ({ params, body, set, actor }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      if (!botMarks(params.id).length) return fail(set, 404, "Bot not found");
      if (body.action === "unblock" && !body.values && !body.restore)
        return fail(set, 400, "Pass the values to unblock");
      const res = await blockBotSources(params.siteKey, params.id, {
        ...body,
        actor: addedBy(actor),
      });
      return res.error ? fail(set, 400, res.error) : res;
    },
    {
      body: t.Object({
        ...sourceFields,
        action: t.Union([t.Literal("block"), t.Literal("unblock")]),
        passed: t.Optional(t.Boolean()),
        values: t.Optional(
          t.Array(t.String({ minLength: 1, maxLength: 64 }), {
            minItems: 1,
            maxItems: 10_000,
          }),
        ),
        restore: t.Optional(
          t.Array(
            t.Object({
              value: t.String({ minLength: 1, maxLength: 64 }),
              previous: t.Object({
                action: t.Union(
                  ["block", "challenge", "allow"].map((a) => t.Literal(a)),
                ),
                expiresAt: t.Union([t.Number({ minimum: 0 }), t.Null()]),
                note: t.String({ maxLength: 200 }),
              }),
            }),
            { minItems: 1, maxItems: 10_000 },
          ),
        ),
        expires: t.Optional(
          t.Union([t.Number({ minimum: 0, maximum: 315_360_000 }), t.Null()]),
        ),
      }),
      detail: {
        tags: ["Lists"],
        summary: "Block a signal cluster's sources",
        description:
          "Puts IPs, networks or countries a cluster used on the key's block list, or takes them off. values picks them. Leave it out to block every one the cluster used in the range that isn't blocked yet, up to 10,000. expires is seconds, or null for forever. changed lists what the call changed, with the entry it replaced in previous. To undo a block, send action unblock with the changed values, and pass the ones that have a previous entry in restore instead of values.",
      },
    },
  )
  .get(
    "/keys/:siteKey/analytics/unchecked-sites",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      try {
        return {
          sites: await getQueries().uncheckedSites({ siteKey: params.siteKey }),
        };
      } catch (e) {
        console.warn("[cap] unchecked sites:", e.message);
        return { sites: [] };
      }
    },
    {
      detail: {
        tags: ["Analytics"],
        summary: "Sites that never check tokens",
        description:
          "Sites where at least 20 people solved in a day and no token from the site reached siteverify. The day ends 2 hours ago, so open forms don't count.",
      },
    },
  )
  .get(
    "/keys/:siteKey/rules/stats",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return ruleStats(params.siteKey, { range: query.range });
    },
    {
      query: t.Object({
        range: t.Optional(
          t.Union([
            t.Literal("1h"),
            t.Literal("24h"),
            t.Literal("7d"),
            t.Literal("30d"),
          ]),
        ),
      }),
      detail: {
        tags: ["Rules"],
        summary: "Rule activity",
        description:
          "Hits per rule over a range, split by outcome, with a time series, unique IPs and visitors, the last hit and the previous period's total.",
      },
    },
  )
  .get(
    "/keys/:siteKey/explore/schema",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const regex = getStore()?.dialect?.name !== "d1";
      const [lists, customs] = await Promise.all([
        keyLists(params.siteKey),
        listCustomSignals(await scopeOf(params.siteKey)),
      ]);
      return {
        fields: Object.entries(EXPLORE_FIELDS).map(([id, def]) => ({
          id,
          type: def.kind,
          ops: EXPLORE_OPS[def.kind].filter((op) => regex || op !== "regex"),
          groupable: EXPLORE_GROUPS.includes(id),
          splittable: EXPLORE_SPLITS.includes(id),
          ...(ENUMS[id] && { values: ENUMS[id] }),
          ...(id === "signal" && {
            values: [...SIGNALS, ...customs.map((s) => `custom_${s.id}`)],
            labels: Object.fromEntries(
              customs.map((s) => [`custom_${s.id}`, s.name]),
            ),
          }),
          ...(id === "list" && {
            values: lists.map((l) => l.id),
            labels: Object.fromEntries(lists.map((l) => [l.id, l.name])),
          }),
        })),
        groups: EXPLORE_GROUPS,
        splits: EXPLORE_SPLITS,
        ranges: EXPLORE_RANGES,
      };
    },
    {
      detail: {
        tags: ["Analytics"],
        summary: "Event filter schema",
        description:
          "The fields events can be filtered, grouped and split by, with each field's type, its operators and the known values of enum fields.",
      },
    },
  )
  .post(
    "/keys/:siteKey/explore",
    async ({ params, body, set, scope }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      if (!exploreReady())
        return fail(set, 409, "This server doesn't keep single events");
      const r = await resolveExploreRange(params.siteKey, body.range);
      const pageSize = body.pageSize ?? 50;
      const page = body.page ?? 0;
      if (page * pageSize > 50_000)
        return fail(set, 400, "That page is too far back");
      const chart =
        body.chart === false
          ? "none"
          : typeof body.chart === "string"
            ? body.chart
            : "series";
      try {
        const ctx = {
          siteKey: await readableKeys(scope, params.siteKey),
          from: r.from,
          to: r.to,
        };
        await checkBudget(getStore(), ctx);
        const out = await getQueries().explore(ctx, {
          filter: body.filters,
          groupBy: body.groupBy || null,
          split: body.split ?? null,
          sort: body.sort,
          page,
          pageSize,
          bucket: chart === "series" ? r.bucket : null,
          chart,
          tz: body.tz,
          lists: await filterLists(params.siteKey, body.filters),
        });
        if (!body.groupBy)
          out.rows = await attachLists(out.rows, params.siteKey, scope);
        if (!body.groupBy) {
          const names = await profileQueries(getStore())?.asnNames(
            { siteKey: params.siteKey, to: r.to },
            out.rows
              .filter((e) => e.asn && /^AS\d+$/i.test(e.asn_org ?? ""))
              .map((e) => e.asn),
          );
          for (const e of out.rows)
            if (names?.[Number(e.asn)] && /^AS\d+$/i.test(e.asn_org ?? ""))
              e.asn_org = names[Number(e.asn)];
        }
        return {
          ...out,
          page,
          pageSize,
          range: { from: r.from, to: r.to, bucket: r.bucket },
        };
      } catch (e) {
        if (e instanceof ExploreError) return fail(set, 400, e.message);
        if (e?.status === 503) return fail(set, 503, e.message);
        throw e;
      }
    },
    {
      body: t.Object({
        range: exploreRange,
        filters: t.Optional(t.Union([filterNode, t.Null()])),
        groupBy: t.Optional(
          t.Union([
            t.Union(EXPLORE_GROUPS.map((g) => t.Literal(g))),
            t.Literal("none"),
            t.Literal(""),
            t.Null(),
          ]),
        ),
        split: t.Optional(
          t.Union([
            t.Object({
              field: t.Optional(t.String({ maxLength: 40 })),
              limit: t.Optional(t.Integer({ minimum: 1, maximum: 10 })),
            }),
            t.Null(),
          ]),
        ),
        sort: t.Optional(
          t.Union(
            ["events", "users", "devices", "ips", "last", "ato", "abuse"].map(
              (s) => t.Literal(s),
            ),
          ),
        ),
        columns: t.Optional(
          t.Array(t.String({ maxLength: 40 }), { maxItems: 30 }),
        ),
        chart: t.Optional(
          t.Union([
            t.Boolean(),
            ...["series", "top", "geo", "heatmap"].map((c) => t.Literal(c)),
          ]),
        ),
        tz: t.Optional(t.String({ maxLength: 64 })),
        page: t.Optional(t.Integer({ minimum: 0, maximum: 5000 })),
        pageSize: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "Explore events",
        description:
          "Filters the events of every key in the key's project that you can read, with a tree of $and and $or groups whose leaves are { field, op, value }, then returns totals, a time series that can be split by the top values of one field, and one page of raw events or of groups. Set chart to top, geo or heatmap to get a chart object instead of the series: the top 12 values of the split or group field, event counts per country, or 168 hourly counts from Monday 00:00 in the tz time zone. A list leaf has the field list, the op on or noton, and a list id as its value.",
      },
    },
  )
  .get(
    "/keys/:siteKey/explore/views",
    async ({ params, query, set, scope, access }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const views = await readViews(params.siteKey);
      if (!query.counts || !exploreReady()) return { views };
      const siteKey = await readableKeys(scope, params.siteKey);
      const seesLists =
        !scope?.siteKeys || (await coversProject(scope, params.siteKey));
      const counted = views.map((v) => ({ ...v, count: null }));
      const stopAt = Date.now() + READ_LIMITS.timeoutMs;
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(3, views.length) }, async () => {
          while (next < views.length && Date.now() < stopAt) {
            const v = counted[next++];
            if (!seesLists && usesList(v.filters)) continue;
            if (hidesPersonal({ scope, access }) && asksForPersonal(v))
              continue;
            try {
              const r = await resolveExploreRange(params.siteKey, v.range);
              const ctx = {
                siteKey: v.keys === "this" ? params.siteKey : siteKey,
                from: r.from,
                to: r.to,
                filters: parseFilters(v.f),
                q: v.q,
              };
              await checkBudget(getStore(), ctx);
              v.count = await getQueries().exploreCount(
                ctx,
                v.filters,
                await filterLists(params.siteKey, v.filters),
              );
            } catch {}
          }
        }),
      );
      return { views: counted };
    },
    {
      query: t.Object({ counts: t.Optional(t.BooleanString()) }),
      detail: {
        tags: ["Analytics"],
        summary: "Saved event views",
        description:
          "The key's saved views of the Events page, each with its filters, group, columns and range. With counts=true, each view also carries how many events match it now.",
      },
    },
  )
  .put(
    "/keys/:siteKey/explore/views",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const ids = new Set(body.views.map((v) => v.id));
      if (ids.size !== body.views.length)
        return fail(set, 400, "Two views share an id");
      const raw = JSON.stringify(body.views);
      if (raw.length > 64_000) return fail(set, 400, "These views are too big");
      await db.hmset(`key:${params.siteKey}`, ["views", raw]);
      return { success: true, views: body.views };
    },
    {
      body: t.Object({
        views: t.Array(viewSchema, { maxItems: VIEW_LIMIT }),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "Save event views",
        description:
          "Replaces the key's saved views of the Events page. Each view keeps its filters, group, columns, chart and range.",
      },
    },
  )
  .get(
    "/keys/:siteKey/events/:id/context",
    async ({ params, scope, set, access }) => {
      const out = await eventContextDetail(params.siteKey, params.id, {
        scoped: !reachesKeys(scope) || (!!access && !access.accounts),
      });
      return out ?? fail(set, 404, "Event not found");
    },
    {
      params: t.Object({
        siteKey: t.String(),
        id: t.String({ maxLength: 80 }),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "Event context",
        description:
          "History of the event's IP, network and visitor on this key, the lists its IP, network, country, user agent or visitor are on, and the saved rules that match it now.",
      },
    },
  );

export const backtestRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 20, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .post(
    "/keys/:siteKey/rules/backtest",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      if (!exploreReady())
        return fail(set, 409, "This server doesn't keep single events");
      const { rules, error } = validateRules(body.rules, {
        known: await keyRules(params.siteKey),
      });
      if (error) return fail(set, 400, error);
      const lists = new Set((await keyLists(params.siteKey)).map((l) => l.id));
      const missing = rules.find((r) =>
        ruleConditions(r).some(
          (c) => isListField(c.field) && !lists.has(c.value),
        ),
      );
      if (missing)
        return fail(
          set,
          400,
          `Rule "${missing.name}" uses a list that isn't in this key's project`,
        );
      try {
        return await backtestAccountRules(params.siteKey, rules, {
          range: body.range ?? "7d",
        });
      } catch (e) {
        if (e instanceof ExploreError) return fail(set, 400, e.message);
        if (e?.status === 503) return fail(set, 503, e.message);
        throw e;
      }
    },
    {
      body: t.Object({
        rules: t.Array(t.Any(), { maxItems: MAX_RULES * 2 }),
        range: t.Optional(
          t.Union([
            t.Literal("24h"),
            t.Literal("7d"),
            t.Literal("30d"),
            t.Literal("90d"),
          ]),
        ),
      }),
      detail: {
        tags: ["Rules"],
        summary: "Backtest account rules on stored account events",
        description:
          "Replays the account rules of a draft rule list over the key's stored account events, 7d by default, without saving it. Allow rules run first, then block, challenge and flag, and a rule is left out when one of its unless groups matches, so it also shows what adding, editing or turning off rules changes. Returns allow, challenge and deny counts before and after, the events and users that change outcome, a daily series, and per rule matches, decisions and the conditions left out because stored events can't replay them.",
      },
    },
  );

export const exportRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 6, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .get(
    "/keys/:siteKey/events/export",
    async (ctx) => {
      const { params, query, set } = ctx;
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return readEvents(ctx, (keys, opts) =>
        exportEvents(keys, {
          ...opts,
          format: query.format,
          name: params.siteKey,
          keyed: query.keys === "all",
        }),
      );
    },
    {
      query: t.Object({
        ...EVENT_SCOPE,
        format: t.Optional(t.Union(EXPORT_FORMATS.map((f) => t.Literal(f)))),
        range: t.Optional(
          t.Union([
            t.Literal("1h"),
            t.Literal("24h"),
            t.Literal("7d"),
            t.Literal("30d"),
            t.Literal("90d"),
            t.Literal("1y"),
            t.Literal("all"),
          ]),
        ),
        from: t.Optional(t.Numeric()),
        to: t.Optional(t.Numeric()),
        f: t.Optional(t.Union([t.String(), t.Array(t.String())])),
        q: t.Optional(t.String({ maxLength: 120 })),
      }),
      detail: {
        tags: ["Analytics"],
        summary: "Export events",
        description:
          "Streams the events that match a range, filters and search as CSV (default) or NDJSON, newest first, up to 100,000 rows (20,000 on Workers).",
      },
    },
  )
  .get(
    "/keys/:siteKey/entities/:kind/export",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const csv = await entityDirectoryCsv(await scopeOf(params.siteKey), {
        ...(await expandRange(params.siteKey, { range: "7d", ...query })),
        kind: params.kind,
        preset: query.preset,
        search: query.search,
        sort: query.sort,
        list: query.list,
        filters: parseFilters(query.f),
      });
      if (csv == null)
        return fail(
          set,
          501,
          "This analytics backend doesn't keep account events",
        );
      return new Response(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="cap-${params.siteKey}-${params.kind}s-${new Date().toISOString().slice(0, 10)}.csv"`,
          "cache-control": "no-store",
        },
      });
    },
    {
      beforeHandle: accountsGate,
      params: t.Object({
        siteKey: t.String(),
        kind: t.Union([
          t.Literal("user"),
          t.Literal("device"),
          t.Literal("ip"),
        ]),
      }),
      query: t.Object({
        range: t.Optional(
          t.Union(
            ["1h", "24h", "7d", "30d", "90d", "1y", "all"].map((r) =>
              t.Literal(r),
            ),
          ),
        ),
        from: t.Optional(t.Numeric()),
        to: t.Optional(t.Numeric()),
        list: t.Optional(t.String({ minLength: 1, maxLength: 64 })),
        f: t.Optional(t.Union([t.String(), t.Array(t.String())])),
        preset: t.Optional(
          t.Union(
            ["all", "risky", "new", "challenged", "denied", "failed"].map((p) =>
              t.Literal(p),
            ),
          ),
        ),
        search: t.Optional(t.String({ maxLength: 120 })),
        sort: t.Optional(
          t.Union(
            [
              "last",
              "first",
              "risk",
              "ato",
              "abuse",
              "bot",
              "events",
              "users",
              "devices",
              "ips",
            ].map((p) => t.Literal(p)),
          ),
        ),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Export users, devices or IPs as CSV",
        description: `The users, devices or IPs directory as CSV, up to ${ENTITY_EXPORT_MAX.toLocaleString("en-US")} rows, with the same range, preset, list, search and sort as the list. Rows carry the latest scores, counts, how Cap answered, the latest location, network and device, lists and signals.`,
      },
    },
  );
