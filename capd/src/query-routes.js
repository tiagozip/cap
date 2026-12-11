import { randomBytes } from "node:crypto";
import { Elysia, t } from "elysia";
import { db } from "#db";
import { applyBlocks, blockState } from "./account/blocking.js";
import { listCustomSignals } from "./account/custom-signals.js";
import { ACCOUNT_EVENTS, ACTION_STEPS } from "./account/policy.js";
import { eraseAccount } from "./account/privacy.js";
import { labels } from "./account/profiles.js";
import { markAccounts, reviewVerdicts } from "./account/review.js";
import { scopeOf as projectOf } from "./account/scope.js";
import { record, resolveActor } from "./audit.js";
import { authBeforeHandle } from "./auth.js";
import { getPublicSettings, getQueries, getStore } from "./events/index.js";
import { ExploreError } from "./events/queries.js";
import {
  asTree,
  checkBudget,
  EXAMPLE_QUERIES,
  MAX_OFFSET,
  matchedEntities,
  QUERY_AGGS,
  QUERY_BUDGET,
  QUERY_FIELDS,
  QUERY_FILTER_OPS,
  QUERY_MAX_ROWS,
  QUERY_RANGES,
  QUERY_STEPS,
  QUERY_TIMEOUT_MS,
  queryHash,
  resolveQueryRange,
  runQuery,
} from "./events/query-engine.js";
import { ENUMS, SIGNALS } from "./events/schema.js";
import { scopeGuard } from "./guards.js";
import { exploreReady, filterLists, keyLists } from "./insight-routes.js";
import { addItems, isOperatorList, normalizeEntry } from "./policy/lists.js";
import valkeyRateLimit from "./ratelimit.js";

export const ACT_ACTIONS = [
  "block",
  "challenge",
  "allow",
  "unblock",
  "add_to_list",
  "mark_fraud",
  "mark_legit",
  "erase",
];
const ACT_CAP = 10_000;
const ERASE_CAP = 1_000;
const PLAN_TTL = 300;
const SAMPLE = 20;
const COLUMN = { user: "account", device: "fp", ip: "ip" };
const LIST_KIND = { user: "account", device: "visitor", ip: "ip" };
const USER_ONLY = new Set(["mark_fraud", "mark_legit", "erase"]);
const MAX_EXPIRES = 315_360_000;
const NOUN = { user: "users", device: "devices", ip: "IPs" };
const DONE = {
  block: "blocked",
  challenge: "challenged",
  allow: "allowed",
  unblock: "unblocked",
  mark_fraud: "marked as fraud",
  mark_legit: "marked as legit",
  erase: "erased",
};

const fail = (set, status, error, extra) => {
  set.status = status;
  return { success: false, error, ...extra };
};

const noEvents = (set) =>
  fail(
    set,
    409,
    "This server doesn't keep single events, so there is nothing to query. Turn on event storage under data and storage settings.",
  );

const rangeBody = {
  range: t.Optional(t.String({ maxLength: 8 })),
  from: t.Optional(t.Union([t.Number(), t.String({ maxLength: 40 })])),
  to: t.Optional(t.Union([t.Number(), t.String({ maxLength: 40 })])),
  where: t.Optional(t.Any()),
};

const rangeOf = (sk, body) =>
  resolveQueryRange(body, {
    retentionDays: getPublicSettings().retentionDays,
    firstTs: () => getQueries().firstEventTs(sk),
  });

const treesIn = (body) => ({
  $and: [
    asTree(body.where),
    ...[body.select ?? []].flat().map((s) => asTree(s?.where)),
  ].filter(Boolean),
});

const cursorOf = (sk, body, offset) =>
  Buffer.from(
    JSON.stringify({
      o: offset,
      h: queryHash([sk, { ...body, cursor: undefined }]),
    }),
  ).toString("base64url");

const actorOf = (actor) =>
  actor?.type === "api"
    ? `api:${actor.id}`
    : actor?.type === "mcp"
      ? "mcp"
      : "dashboard";

const scopeOf = (actor) =>
  `${actor?.type ?? "none"}:${actor?.id ?? actor?.grant ?? actor?.session ?? ""}`;

const stateEntry = (entity, value) =>
  normalizeEntry(LIST_KIND[entity], value) ?? `${LIST_KIND[entity]}:${value}`;

async function currentState(sk, body, values) {
  const entries = values.map((v) => stateEntry(body.entity, v));
  if (body.action === "add_to_list") {
    const found = values.length
      ? await db.send("HMGET", [`list:${body.list}:items`, ...entries])
      : [];
    return values.map((_, i) => ({ onList: found?.[i] != null }));
  }
  if (body.action === "mark_fraud" || body.action === "mark_legit") {
    const verdicts = await reviewVerdicts(await projectOf(sk), values);
    return values.map((v) => ({ verdict: verdicts[v]?.verdict ?? null }));
  }
  const state = await blockState(await projectOf(sk), entries, {
    allow: true,
  });
  return values.map((_, i) => {
    const s = state[entries[i]];
    return { state: s ? { action: s.action, expiresAt: s.expiresAt } : null };
  });
}

const changes = (action, s) =>
  action === "add_to_list"
    ? !s.onList
    : action === "mark_fraud"
      ? s.verdict !== "fraud"
      : action === "mark_legit"
        ? s.verdict !== "legit"
        : action === "unblock"
          ? !!s.state
          : action === "erase"
            ? true
            : s.state?.action !== action;

async function makePlan(sk, body, range, matched, { scope, actor }) {
  const cap = body.action === "erase" ? ERASE_CAP : ACT_CAP;
  const states = await currentState(sk, body, matched.values);
  const sample = matched.values.slice(0, SAMPLE);
  const names =
    body.entity === "user"
      ? await labels(await projectOf(sk), sample)
      : Object.create(null);
  const count = Math.min(matched.values.length, cap);
  const tooMany = matched.values.length > cap;
  const plan = {
    plan: true,
    action: body.action,
    entity: body.entity,
    ...(body.list && { list: body.list }),
    range: { from: range.from, to: range.to },
    matched: {
      events: matched.events,
      users: matched.users,
      devices: matched.devices,
      ips: matched.ips,
    },
    targets: count,
    willChange: states.filter((s) => changes(body.action, s)).length,
    sample: sample.map((value, i) => ({
      value,
      ...(names[value] && { label: names[value] }),
      ...states[i],
    })),
  };
  if (tooMany)
    return {
      ...plan,
      targets: matched.values.length,
      error: `This matches more than ${cap.toLocaleString("en")} ${NOUN[body.entity]}, the most one ${body.action === "erase" ? "erase" : "write"} can change. Narrow the where or the range.`,
    };
  if (!count)
    return {
      ...plan,
      error: `No ${NOUN[body.entity]} match this where in this range.`,
    };
  if (scope?.readonly)
    return {
      ...plan,
      readOnly: true,
      note: "This key is read-only, so it can see plans but not apply them.",
    };
  const token = randomBytes(18).toString("base64url");
  await db.send("SET", [
    `actplan:${token}`,
    JSON.stringify({
      q: queryHash([sk, { ...body, confirmToken: undefined }]),
      s: scopeOf(actor),
      h: matched.hash,
      from: range.from,
      to: range.to,
      n: count,
    }),
    "EX",
    String(PLAN_TTL),
  ]);
  return {
    ...plan,
    confirmToken: token,
    expiresIn: PLAN_TTL,
    next: "Show the user this plan. To apply it, send the same body again with confirmToken. The token works once, for 5 minutes.",
  };
}

async function apply(sk, body, values, by) {
  const targets = values.map((value) => ({ kind: body.entity, value }));
  if (["block", "challenge", "allow", "unblock"].includes(body.action)) {
    const res = await applyBlocks(await projectOf(sk), {
      action: body.action,
      targets,
      expires: body.expires ?? null,
      note: body.note ?? "",
      by,
    });
    if (res.error) return { error: res.error };
    return {
      applied: res.applied,
      changed: res.changed,
      ...(res.skipped?.length && { skipped: res.skipped }),
      undo: "Each changed entry has its previous state. To undo, block, challenge or allow those entries again as they were, or unblock the ones whose previous state is null.",
    };
  }
  if (body.action === "add_to_list") {
    const states = await currentState(sk, body, values);
    const fresh = values.filter((_, i) => !states[i].onList);
    const kind = LIST_KIND[body.entity];
    if (fresh.length) {
      const res = await addItems(
        body.list,
        fresh.map((value) => ({
          kind,
          value,
          ttl: body.expires || 0,
          note: body.note ?? "",
        })),
        by,
      );
      if (!res.success) return { error: res.error };
    }
    return {
      applied: values.length,
      changed: fresh.map((value) => ({ kind, value, previous: null })),
      undo: "Remove the changed entries with the remove_list_items operation.",
    };
  }
  if (body.action === "mark_fraud" || body.action === "mark_legit") {
    const changed = await markAccounts(
      await projectOf(sk),
      values,
      body.action === "mark_fraud" ? "fraud" : "legit",
      { note: body.note ?? "", by },
    );
    return {
      applied: values.length,
      changed,
      undo: "Run undo_review_decision for each changed account to put its previous mark back.",
    };
  }
  const changed = [];
  const pid = await projectOf(sk);
  for (const short of values) {
    const full = await db.get(`ach:${pid}:${short}`);
    if (!full) continue;
    const res = await eraseAccount(pid, {
      account: full,
      ident: full,
      canonical: null,
    });
    changed.push({ kind: "user", value: short, events: res.events });
  }
  return {
    applied: values.length,
    changed,
    undo: "Erasing can't be undone.",
  };
}

export const queryRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }], tags: ["Analytics"] },
})
  .use(valkeyRateLimit({ max: 30, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(async ({ params, set }) => {
    if (params?.siteKey && !(await db.exists(`key:${params.siteKey}`)))
      return fail(set, 404, "Key not found. list_site_keys has the keys.");
  })
  .get(
    "/keys/:siteKey/query/schema",
    async ({ params }) => {
      const sk = params.siteKey;
      const kind = getStore()?.kind;
      const now = Date.now();
      const recent = exploreReady()
        ? {
            siteKey: sk,
            from: now - 30 * 86_400_000,
            to: now + 60_000,
          }
        : null;
      const [customs, lists, flags, actions] = await Promise.all([
        listCustomSignals(await projectOf(sk)),
        keyLists(sk),
        recent
          ? getQueries()
              .top(recent, "flag", 200)
              .catch(() => [])
          : [],
        recent
          ? getQueries()
              .top(recent, "action", 100)
              .catch(() => [])
          : [],
      ]);
      return {
        storage: kind,
        fields: QUERY_FIELDS.map((f) => ({
          ...f,
          ...(QUERY_FILTER_OPS[f.id] && { ops: QUERY_FILTER_OPS[f.id] }),
          ...(ENUMS[f.id] && { values: ENUMS[f.id] }),
        })),
        filterOnly: {
          flag: {
            ops: QUERY_FILTER_OPS.flag,
            note: "Any flag on the event, such as signal:datacenter_ip or a bot flag. Also a groupBy entry that splits events by each flag.",
          },
          signal: {
            ops: QUERY_FILTER_OPS.signal,
            note: "An account signal without the signal: prefix. Also a groupBy entry.",
          },
          list: {
            ops: QUERY_FILTER_OPS.list,
            note: "value is a list id. The IP, network, country, device or account is on that list.",
          },
        },
        notes: [
          "score, risk_ato and risk_abuse run from 0 to 100.",
          "ts is a Unix time in milliseconds.",
          "action is event:step[:reason], such as login:failed:bad_password. account_event and account_step split it.",
          "flags is the list of every flag on an event. Select it to read them, filter with flag or signal, group by flag or signal.",
        ],
        signals: [...SIGNALS, ...customs.map((s) => `custom_${s.id}`)],
        customSignals: customs.map((s) => ({
          id: `custom_${s.id}`,
          name: s.name,
        })),
        flagsSeen: flags.map((f) => ({ flag: f.value, events: f.n })),
        accountEvents: ACCOUNT_EVENTS,
        accountSteps: ACTION_STEPS,
        actionsSeen: actions.map((a) => ({ action: a.value, events: a.n })),
        lists: lists.map((l) => ({ id: l.id, name: l.name })),
        query: {
          ranges: [...Object.keys(QUERY_RANGES), "all"],
          aggs: QUERY_AGGS,
          steps: Object.keys(QUERY_STEPS),
          havingOps: ["eq", "neq", "gt", "gte", "lt", "lte", "between", "in"],
          maxRows: QUERY_MAX_ROWS,
          timeoutSeconds: QUERY_TIMEOUT_MS / 1000,
          budget: QUERY_BUDGET[kind] ?? null,
          retentionDays: getPublicSettings().retentionDays || null,
          ...(kind === "d1" && {
            unavailable: ["p50", "p90", "p99", "regex"],
          }),
        },
        act: {
          actions: ACT_ACTIONS,
          entities: Object.keys(COLUMN),
          maxTargets: ACT_CAP,
          maxErase: ERASE_CAP,
          note: "act_on_query never changes anything on the first call. It returns a plan and a confirmToken, and only a second call with that token applies it.",
        },
        examples: EXAMPLE_QUERIES,
      };
    },
    {
      detail: {
        summary: "Event query schema",
        description:
          "The fields, operators, aggregates, signals, flags, account actions and lists that the event query and act endpoints accept, with example queries.",
      },
    },
  )
  .post(
    "/keys/:siteKey/query",
    async ({ params, body, set }) => {
      if (!exploreReady()) return noEvents(set);
      const sk = params.siteKey;
      let offset = 0;
      if (body.cursor) {
        let c = null;
        try {
          c = JSON.parse(Buffer.from(body.cursor, "base64url").toString());
        } catch {}
        if (
          !Number.isInteger(c?.o) ||
          c.o < 0 ||
          c.o > MAX_OFFSET ||
          c.h !== queryHash([sk, { ...body, cursor: undefined }])
        )
          return fail(
            set,
            400,
            "This cursor belongs to a different query. Send the same query with the cursor from its last page.",
          );
        offset = c.o;
      }
      try {
        const range = await rangeOf(sk, body);
        const out = await runQuery(
          getStore(),
          { ...body, offset },
          {
            siteKey: sk,
            from: range.from,
            to: range.to,
            lists: await filterLists(sk, treesIn(body)),
          },
        );
        const arrays = body.format === "arrays";
        return {
          columns: out.columns,
          rows: arrays
            ? out.rows.map((r) => out.columns.map((c) => r[c.name]))
            : out.rows,
          range,
          estimate: out.estimate,
          ms: out.ms,
          ...(out.more && {
            next: cursorOf(sk, body, offset + out.rows.length),
          }),
        };
      } catch (e) {
        if (e instanceof ExploreError) return fail(set, 400, e.message);
        if (e?.status === 503) return fail(set, 503, e.message);
        throw e;
      }
    },
    {
      body: t.Object({
        ...rangeBody,
        select: t.Optional(t.Any()),
        groupBy: t.Optional(t.Any()),
        having: t.Optional(t.Any()),
        orderBy: t.Optional(t.Any()),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: QUERY_MAX_ROWS })),
        cursor: t.Optional(t.String({ maxLength: 300 })),
        format: t.Optional(
          t.Union([t.Literal("objects"), t.Literal("arrays")]),
        ),
      }),
      detail: {
        summary: "Query events",
        description:
          "Runs a structured JSON query over a key's stored events and returns rows with their column types. Takes range or from and to, where as an Explore filter tree, select as fields or aggregates, groupBy, having, orderBy and limit up to 10,000. Read the event query schema first.",
      },
    },
  )
  .post(
    "/keys/:siteKey/act",
    async ({ params, body, set, scope, actor }) => {
      if (!exploreReady()) return noEvents(set);
      const sk = params.siteKey;
      if (asTree(body.where) == null)
        return fail(
          set,
          400,
          'Send a where. To act on everyone in the range, use { field: "ts", op: "exists" }.',
        );
      if (USER_ONLY.has(body.action) && body.entity !== "user")
        return fail(set, 400, `${body.action} only works with entity user.`);
      if (body.action === "add_to_list") {
        if (scope?.siteKeys)
          return fail(
            set,
            403,
            "Operator lists are shared across keys, so only unscoped API keys can add to them.",
          );
        if (!body.list)
          return fail(
            set,
            400,
            "add_to_list needs list, a list id from list_lists.",
          );
        const [name, source] = await db.hmget(`list:${body.list}`, [
          "name",
          "source",
        ]);
        if (!name)
          return fail(
            set,
            404,
            "That list doesn't exist. list_lists has them.",
          );
        if (!isOperatorList({ id: body.list, source }))
          return fail(
            set,
            400,
            "That list is managed by Cap. Use the block, challenge or allow actions for the key's own lists.",
          );
      }
      if (body.confirmToken && scope?.readonly)
        return fail(
          set,
          403,
          "This key is read-only, so it can see plans but not apply them.",
        );
      const ctx = { scope, actor };
      try {
        const lists = await filterLists(sk, asTree(body.where));
        const cap = body.action === "erase" ? ERASE_CAP : ACT_CAP;
        const match = async (range) => {
          await checkBudget(getStore(), {
            siteKey: sk,
            from: range.from,
            to: range.to,
          });
          return matchedEntities(getStore(), {
            siteKey: sk,
            from: range.from,
            to: range.to,
            where: body.where,
            lists,
            column: COLUMN[body.entity],
            cap,
          });
        };
        if (!body.confirmToken) {
          const range = await rangeOf(sk, body);
          return makePlan(sk, body, range, await match(range), ctx);
        }
        const raw = await db.getdel(`actplan:${body.confirmToken}`);
        const saved = raw ? JSON.parse(raw) : null;
        const replan = async (status, error) => {
          const range = saved ?? (await rangeOf(sk, body));
          set.status = status;
          return {
            success: false,
            error,
            ...(await makePlan(sk, body, range, await match(range), ctx)),
          };
        };
        if (!saved)
          return replan(
            409,
            "This confirmToken expired or was already used. Here is a fresh plan.",
          );
        if (
          saved.s !== scopeOf(actor) ||
          saved.q !== queryHash([sk, { ...body, confirmToken: undefined }])
        )
          return replan(
            409,
            "This confirmToken was made for a different query or sign-in. Send the exact body the plan came from. Here is a plan for this one.",
          );
        const matched = await match(saved);
        if (matched.hash !== saved.h || matched.values.length > cap)
          return replan(
            409,
            `The matching ${NOUN[body.entity]} changed since the plan, ${saved.n.toLocaleString("en")} then and ${matched.values.length.toLocaleString("en")} now. Review this new plan and confirm it.`,
          );
        const by = actorOf(actor);
        const out = await apply(sk, body, matched.values, by);
        if (out.error) return fail(set, 400, out.error);
        const n = out.changed.length;
        const what = `${n.toLocaleString("en")} ${n === 1 ? body.entity : NOUN[body.entity]}`;
        await record({
          siteKey: sk,
          kind:
            body.action === "add_to_list"
              ? "lists"
              : USER_ONLY.has(body.action)
                ? "accounts"
                : "blocks",
          summary:
            body.action === "add_to_list"
              ? `added ${what} to a list from a query`
              : `${DONE[body.action]} ${what} from a query`,
          count: n,
          actor: await resolveActor(actor),
          route: "POST /keys/:siteKey/act",
          params,
          detail: {
            action: body.action,
            entity: body.entity,
            matched: matched.values.length,
            ...(body.list && { list: body.list }),
            ...(body.note && { note: body.note }),
            ...(body.expires && { expires: body.expires }),
            range: { from: saved.from, to: saved.to },
            where: body.where,
            sample: out.changed.slice(0, 5).map((c) => c.value),
          },
        });
        return { success: true, action: body.action, ...out };
      } catch (e) {
        if (e instanceof ExploreError) return fail(set, 400, e.message);
        if (e?.status === 503) return fail(set, 503, e.message);
        throw e;
      }
    },
    {
      body: t.Object({
        ...rangeBody,
        entity: t.Union(Object.keys(COLUMN).map((k) => t.Literal(k))),
        action: t.Union(ACT_ACTIONS.map((a) => t.Literal(a))),
        list: t.Optional(t.String({ maxLength: 64 })),
        expires: t.Optional(
          t.Union([t.Number({ minimum: 0, maximum: MAX_EXPIRES }), t.Null()]),
        ),
        note: t.Optional(t.String({ maxLength: 200 })),
        confirmToken: t.Optional(t.String({ maxLength: 64 })),
      }),
      detail: {
        summary: "Act on the users, devices or IPs a query matches",
        description:
          "Takes a where filter and range like the event query, an entity (user, device or ip) and an action: block, challenge, allow, unblock, add_to_list, mark_fraud, mark_legit or erase. The first call changes nothing and returns a plan: counts, a sample with labels and current state, and a confirmToken that lasts 5 minutes. A second call with the same body and that token applies it, unless the matching set changed, in which case it returns a new plan. One call changes at most 10,000 targets, or 1,000 for erase. The response lists what changed so it can be undone.",
      },
    },
  );
