import { Elysia, t } from "elysia";
import { db } from "#db";
import { ENTITY_EXPORT_MAX, entityDirectoryCsv } from "./account/admin.js";
import { listCustomSignals } from "./account/custom-signals.js";
import { keyListEntries, keyListIndex } from "./account/list-pages.js";
import { accountsGate, readableKeys, scopeOf } from "./account/scope.js";
import { authBeforeHandle } from "./auth.js";
import { expandRange, parseFilters, resolveRange } from "./events/analytics.js";
import { checkActivity } from "./events/checks.js";
import { exportEvents } from "./events/export.js";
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
import { scopeGuard } from "./guards.js";
import { backtestAccountRules } from "./policy/backtest.js";
import { eventContextDetail } from "./policy/event-context.js";
import { listHits } from "./policy/list-hits.js";
import { getList, projectLists, updateItems } from "./policy/lists.js";
import { previewRules } from "./policy/preview.js";
import { ruleStats } from "./policy/rule-stats.js";
import { isListField, validateRules } from "./policy/rules.js";
import valkeyRateLimit from "./ratelimit.js";

const keyExists = async (siteKey) => !!(await db.exists(`key:${siteKey}`));

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const EXPLORE_RANGES = ["1h", "24h", "7d", "30d", "90d", "1y", "all"];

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
};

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

async function attachLists(rows, siteKey) {
  if (!rows.length) return rows;
  const lists = (await keyLists(siteKey)).filter((l) => l.count);
  if (!lists.length) return rows.map((r) => ({ ...r, lists: [] }));
  const entries = [
    ...new Set(
      rows.flatMap((r) =>
        Object.values(LIST_KEYS)
          .map((f) => f(r))
          .filter(Boolean),
      ),
    ),
  ];
  if (!entries.length) return rows.map((r) => ({ ...r, lists: [] }));
  const hits = await Promise.all(
    lists.map(async (l) => {
      const values = await db.hmget(`list:${l.id}:items`, entries);
      return new Set(entries.filter((_, i) => listEntryLive(values?.[i])));
    }),
  );
  return rows.map((r) => {
    const mine = Object.values(LIST_KEYS)
      .map((f) => f(r))
      .filter(Boolean);
    return {
      ...r,
      lists: lists
        .filter((_, i) => mine.some((e) => hits[i].has(e)))
        .map((l) => ({ id: l.id, name: l.name })),
    };
  });
}

export const keyLists = async (siteKey) => projectLists(await scopeOf(siteKey));

export const filterLists = async (siteKey, filter) => {
  const ids = new Set();
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    for (const k of n.$and ?? n.$or ?? []) walk(k);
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
      `${(await db.hget(`list:${over}`, "name")) || over} has ${Number(sizes[shown.indexOf(over)])} entries, and Explore can filter on lists of up to ${cap}`,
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
    const size = Object.values(items).reduce((a, v) => a + v.length, 0);
    if (size > cap)
      throw new ExploreError(
        `${list.name} has ${size} entries, and Explore can filter on lists of up to ${cap}`,
      );
    out[list.id] = items;
  }
  return out;
};

const VIEW_LIMIT = 30;

const readViews = async (siteKey) => {
  try {
    const raw = await db.hget(`key:${siteKey}`, "views");
    const views = JSON.parse(raw || "[]");
    return Array.isArray(views) ? views : [];
  } catch {
    return [];
  }
};

const filterNode = t.Recursive((self) =>
  t.Union([
    t.Object({
      $and: t.Array(self, { maxItems: 20 }),
      off: t.Optional(t.Boolean()),
    }),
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
});

const rangeSchema = t.Optional(
  t.Union([t.Literal("1h"), t.Literal("24h"), t.Literal("7d")]),
);

export const insightRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .post(
    "/keys/:siteKey/rules/preview",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const { rules, error } = validateRules(body.rules);
      if (error) return fail(set, 400, error);
      const lists = new Set((await keyLists(params.siteKey)).map((l) => l.id));
      const missing = rules.find((r) =>
        r.conditions.some((c) => isListField(c.field) && !lists.has(c.value)),
      );
      if (missing)
        return fail(
          set,
          400,
          `Rule "${missing.name}" points at a list that doesn't exist`,
        );
      return previewRules(params.siteKey, rules, { range: body.range });
    },
    {
      body: t.Object({
        rules: t.Array(t.Any(), { maxItems: 100 }),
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
      (await listHits(params.id, { range: query.range })) ??
      fail(set, 404, "List not found"),
    {
      query: t.Object({
        range: t.Optional(
          t.Union([t.Literal("24h"), t.Literal("7d"), t.Literal("30d")]),
        ),
      }),
      detail: {
        tags: ["Lists"],
        summary: "List entry hits",
        description:
          "How many events across all keys matched each IP, ASN, network, country and visitor entry of a list over a range. CIDR and user agent entries aren't counted.",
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
          "The shared lists this key can use: every operator list, the disposable email domains, and the project's own block, challenge, allow and fraudulent email domain lists. Counts cover the whole instance. Each list has its live entries per kind and the rules on this key and on other keys that use it. keys is how many keys the instance has.",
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
          "One shared list with a page of its live entries, newest first, with each entry's note, who added it and when it expires. User, device and IP entries also carry this key's scores and activity in the range, 7 days by default. search matches the value, note or label, and kind narrows to one entry kind such as account, visitor or ip. The response also names the rules on this key that use the list.",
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
        listCustomSignals(params.siteKey),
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
        summary: "Explore schema",
        description:
          "The fields Explore can filter, group and split by, with each field's type, its operators and the known values of enum fields.",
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
          out.rows = await attachLists(out.rows, params.siteKey);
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
          "Filters a key's events with a tree of $and and $or groups whose leaves are { field, op, value }, then returns totals, a time series that can be split by the top values of one field, and one page of raw events or of groups. Set chart to top, geo or heatmap to get a chart object instead of the series: the top 12 values of the split or group field, event counts per country, or 168 hourly counts from Monday 00:00 in the tz time zone. A list leaf has the field list, the op on or noton, and a list id as its value.",
      },
    },
  )
  .get(
    "/keys/:siteKey/explore/views",
    async ({ params, query, set, scope }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const views = await readViews(params.siteKey);
      if (!query.counts || !exploreReady()) return { views };
      const siteKey = await readableKeys(scope, params.siteKey);
      const counted = views.map((v) => ({ ...v, count: null }));
      const stopAt = Date.now() + READ_LIMITS.timeoutMs;
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(3, views.length) }, async () => {
          while (next < views.length && Date.now() < stopAt) {
            const v = counted[next++];
            try {
              const r = await resolveExploreRange(params.siteKey, v.range);
              const ctx = { siteKey, from: r.from, to: r.to };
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
        summary: "Saved Explore views",
        description:
          "The key's saved Explore views, each with its filters, group, columns and range. With counts=true, each view also carries how many events match it now.",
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
        summary: "Save Explore views",
        description:
          "Replaces the key's saved Explore views. Each view keeps its filters, group, columns, chart and range.",
      },
    },
  )
  .get(
    "/keys/:siteKey/events/:id/context",
    async ({ params, scope, set }) => {
      const out = await eventContextDetail(params.siteKey, params.id, {
        scoped: !!scope?.siteKeys,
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
      const { rules, error } = validateRules(body.rules);
      if (error) return fail(set, 400, error);
      const lists = new Set((await keyLists(params.siteKey)).map((l) => l.id));
      const missing = rules.find((r) =>
        r.conditions.some((c) => isListField(c.field) && !lists.has(c.value)),
      );
      if (missing)
        return fail(
          set,
          400,
          `Rule "${missing.name}" points at a list that doesn't exist`,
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
        rules: t.Array(t.Any(), { maxItems: 100 }),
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
          "Replays the account rules of a draft rule list over the key's stored account events, 7d by default, without saving it. Rules run in order, so it also shows what adding, editing, reordering or turning off rules changes. Returns allow, challenge and deny counts before and after, the events and users that change outcome, a daily series, and per rule matches, decisions and the conditions left out because stored events can't replay them.",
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
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return exportEvents(params.siteKey, {
        format: query.format,
        ...(await expandRange(params.siteKey, query)),
        filters: parseFilters(query.f),
        q: query.q?.trim() || undefined,
      });
    },
    {
      query: t.Object({
        format: t.Optional(t.Union([t.Literal("csv"), t.Literal("ndjson")])),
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
