import { Elysia, t } from "elysia";
import { db } from "#db";
import {
  getMetrics,
  METRIC_FIELDS,
  PRESETS,
  sameDefinition,
  saveCustomMetrics,
  tooMany,
  topValues,
  validateMetric,
  WINDOWS,
} from "./account/metrics.js";
import { scopeOf } from "./account/scope.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import { ruleConditions } from "./policy/rule-order.js";
import { getRules } from "./policy/rules.js";
import valkeyRateLimit from "./ratelimit.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const keyExists = async (siteKey) => !!(await db.exists(`key:${siteKey}`));

const customOf = (metrics) => metrics.filter((m) => !m.builtin);

const usedBy = (rules, id) =>
  rules
    .filter((r) => ruleConditions(r).some((c) => c.field === `metric:${id}`))
    .map((r) => ({ id: r.id, name: r.name, enabled: r.enabled }));

const present = (m, rules) => ({
  ...m,
  rev: undefined,
  builtin: !!m.builtin,
  rules: usedBy(rules, m.id),
});

const metricBody = t.Object({
  name: t.String({ maxLength: 80 }),
  count: t.Union([t.Literal("events"), t.Literal("distinct")], {
    description:
      "events counts matching account events, distinct counts different values of of",
  }),
  of: t.Optional(
    t.String({
      maxLength: 16,
      description: `With count distinct, the field to count: ${Object.keys(METRIC_FIELDS).join(", ")}`,
    }),
  ),
  per: t.String({
    maxLength: 16,
    description: `The field each value is kept for: ${Object.keys(METRIC_FIELDS).join(", ")}`,
  }),
  event: t.Optional(
    t.String({
      maxLength: 128,
      description:
        "Only count account actions that are this or start with it and a colon, such as login:failed or signup:attempt. Leave it out to count every account event.",
    }),
  ),
  window: t.Union(
    Object.keys(WINDOWS).map((w) => t.Literal(w)),
    { description: "The sliding window: 5m, 1h, 24h or 7d" },
  ),
});

export const metricRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .get(
    "/keys/:siteKey/metrics",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const pid = await scopeOf(params.siteKey);
      const [metrics, rules] = await Promise.all([
        getMetrics(pid),
        getRules(pid),
      ]);
      const limit = Math.min(Math.max(Number(query.top ?? 10) || 0, 0), 50);
      const tops = limit
        ? await Promise.all(metrics.map((m) => topValues(pid, m, limit)))
        : [];
      return {
        metrics: metrics.map((m, i) => ({
          ...present(m, rules),
          ...(tops[i] && { top: tops[i].values, saturated: tops[i].saturated }),
        })),
        fields: METRIC_FIELDS,
        windows: Object.fromEntries(
          Object.entries(WINDOWS).map(([id, w]) => [id, w.label]),
        ),
      };
    },
    {
      query: t.Object({
        top: t.Optional(t.Integer({ minimum: 0, maximum: 50 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "List account metrics",
        description:
          "List the built-in and custom metrics on a key. A metric counts account events, or distinct values of a field, per user, device, IP, network, country or email domain over a sliding window. Each comes with the rules that compare against it and its current top values, 10 by default, which top changes. Account rules use a metric with the field metric:<id>.",
      },
    },
  )
  .get(
    "/keys/:siteKey/metrics/:id",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const [metrics, rules] = await Promise.all([
        getMetrics(await scopeOf(params.siteKey)),
        getRules(await scopeOf(params.siteKey)),
      ]);
      const m = metrics.find((x) => x.id === params.id);
      if (!m) return fail(set, 404, "Metric not found");
      const top = await topValues(
        await scopeOf(params.siteKey),
        m,
        Math.min(Math.max(Number(query.top) || 25, 1), 50),
      );
      return {
        ...present(m, rules),
        top: top.values,
        saturated: top.saturated,
      };
    },
    {
      query: t.Object({
        top: t.Optional(t.Integer({ minimum: 1, maximum: 50 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Get one account metric",
        description:
          "Read one metric's definition, the rules that use it and its current top values, 25 by default and up to 50. saturated means a window bucket hit its cap of tracked values, so rare values may be missing.",
      },
    },
  )
  .post(
    "/keys/:siteKey/metrics",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const custom = customOf(await getMetrics(await scopeOf(params.siteKey)));
      if (tooMany(custom))
        return fail(set, 400, "A key holds at most 20 custom metrics");
      const taken = new Set([...PRESETS, ...custom].map((m) => m.id));
      const { metric, error } = validateMetric(body, taken);
      if (error) return fail(set, 400, error);
      await saveCustomMetrics(await scopeOf(params.siteKey), [
        ...custom,
        metric,
      ]);
      return { success: true, metric: present(metric, []) };
    },
    {
      body: metricBody,
      detail: {
        tags: ["Accounts"],
        summary: "Create an account metric",
        description:
          "Add a custom metric, such as failed logins per device in 5 minutes or distinct countries per IP in 24 hours. Cap derives the id from the name and starts counting from now.",
      },
    },
  )
  .put(
    "/keys/:siteKey/metrics/:id",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      if (PRESETS.some((m) => m.id === params.id))
        return fail(set, 400, "Built-in metrics can't be changed");
      const custom = customOf(await getMetrics(await scopeOf(params.siteKey)));
      const old = custom.find((m) => m.id === params.id);
      if (!old) return fail(set, 404, "Metric not found");
      const { metric, error } = validateMetric(body, new Set(), params.id);
      if (error) return fail(set, 400, error);
      const next = sameDefinition(old, metric)
        ? { ...metric, rev: old.rev }
        : metric;
      await saveCustomMetrics(
        await scopeOf(params.siteKey),
        custom.map((m) => (m.id === params.id ? next : m)),
      );
      return {
        success: true,
        metric: present(next, await getRules(await scopeOf(params.siteKey))),
      };
    },
    {
      body: metricBody,
      detail: {
        tags: ["Accounts"],
        summary: "Change an account metric",
        description:
          "Rename a custom metric or change what it counts. Changing count, of, per, event or window starts its counts again from zero.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/metrics/:id",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      if (PRESETS.some((m) => m.id === params.id))
        return fail(set, 400, "Built-in metrics can't be deleted");
      const custom = customOf(await getMetrics(await scopeOf(params.siteKey)));
      if (!custom.some((m) => m.id === params.id))
        return fail(set, 404, "Metric not found");
      const users = usedBy(
        await getRules(await scopeOf(params.siteKey)),
        params.id,
      );
      if (users.length)
        return fail(
          set,
          409,
          `Rules still use this metric: ${users.map((r) => r.name).join(", ")}`,
        );
      await saveCustomMetrics(
        await scopeOf(params.siteKey),
        custom.filter((m) => m.id !== params.id),
      );
      return { success: true };
    },
    {
      detail: {
        tags: ["Accounts"],
        summary: "Delete an account metric",
        description:
          "Delete a custom metric. Cap refuses while a rule still compares against it, and its counts expire with their window.",
      },
    },
  );
