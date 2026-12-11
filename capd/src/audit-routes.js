import { Elysia, t } from "elysia";
import { db } from "#db";
import { getMetrics } from "./account/metrics.js";
import { projectExists } from "./account/projects.js";
import { keysOf, scopeOf } from "./account/scope.js";
import {
  INSTANCE_LOG,
  keyLog,
  readLog,
  readProjectLog,
  resolveActor,
} from "./audit.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import { projectLists } from "./policy/lists.js";
import {
  currentRevision,
  diffRules,
  getRevision,
  listRevisions,
} from "./policy/revisions.js";
import {
  isAccountRule,
  isListField,
  rawRules,
  saveKeyRules,
  validateRules,
} from "./policy/rules.js";
import valkeyRateLimit from "./ratelimit.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const logQuery = t.Object({
  kind: t.Optional(t.String({ maxLength: 200 })),
  actor: t.Optional(t.String({ maxLength: 120 })),
  siteKey: t.Optional(t.String({ maxLength: 64 })),
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
  cursor: t.Optional(t.String({ maxLength: 64 })),
  limit: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
});

const logDescription =
  "Newest first, 50 per page. Each entry has id, at, kind, summary (what happened, without the actor), actor { type: dashboard, api, mcp, sync, feed or cap, name, id }, count, route, params, and detail with before and after values for settings and the changed rules with the revision number for rules. kind takes a comma list of keys, projects, config, rules, lists, blocks, webhooks, feeds, metrics, signals, shares, views, accounts, apikeys, access and settings. actor takes a type, or type:id, or type:name such as dashboard:alice. Pass next back as cursor for the next page. Entries are kept for 90 days, up to 10,000 per log.";

const keyExists = (sk) => db.exists(`key:${sk}`);

export const auditRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .get("/audit", async ({ query }) => readLog(INSTANCE_LOG, query), {
    query: logQuery,
    detail: {
      tags: ["Settings"],
      summary: "Read the change log for this server",
      description: `Every change to keys, rules, lists, blocks, webhooks, feeds, metrics, custom signals, share links, API keys and server settings, with who made it. ${logDescription}`,
    },
  })
  .get(
    "/keys/:siteKey/audit",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return readLog(keyLog(params.siteKey), query);
    },
    {
      query: logQuery,
      detail: {
        tags: ["Keys"],
        summary: "Read a key's change log",
        description: `Changes to this key's settings, rules, blocks, webhooks, feeds, metrics, custom signals and share links. ${logDescription}`,
      },
    },
  )
  .get(
    "/projects/:pid/audit",
    async ({ params, query, set }) => {
      if (!(await projectExists(params.pid)))
        return fail(set, 404, "Project not found");
      return readProjectLog(params.pid, await keysOf(params.pid), query);
    },
    {
      params: t.Object({ pid: t.String({ maxLength: 64 }) }),
      query: logQuery,
      detail: {
        tags: ["Projects"],
        summary: "Read a project's change log",
        description: `Changes to every key in the project plus the project itself: account settings and rules, lists, blocks, webhooks, feeds, renames and keys moving in or out. Entries made on a key carry siteKey and keyName, entries on the project carry neither. siteKey filters to one key, or pass project for the project's own entries. ${logDescription}`,
      },
    },
  )
  .get(
    "/keys/:siteKey/rules/revisions",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return {
        current: await currentRevision(params.siteKey),
        revisions: await listRevisions(params.siteKey),
      };
    },
    {
      detail: {
        tags: ["Rules"],
        summary: "List rule revisions",
        description:
          "Every save of the rules makes a numbered revision. Newest first, the last 200, each with n, at, by (who saved it, null for the rules from before history started), count of rules and changes { added, removed, changed } against the revision before it. current is the live revision.",
      },
    },
  )
  .get(
    "/keys/:siteKey/rules/revisions/:revision",
    async ({ params, set }) => {
      const n = Number(params.revision);
      const rev = Number.isInteger(n)
        ? await getRevision(params.siteKey, n)
        : null;
      if (!rev) return fail(set, 404, "Revision not found");
      let live = [];
      try {
        live = JSON.parse((await db.get(`rules:${params.siteKey}`)) || "[]");
      } catch {}
      return {
        ...rev,
        current: await currentRevision(params.siteKey),
        live,
        diff: diffRules(rev.rules, live),
      };
    },
    {
      params: t.Object({ siteKey: t.String(), revision: t.String() }),
      detail: {
        tags: ["Rules"],
        summary: "Read a rule revision",
        description:
          "The full rule set saved in a revision, the live rules, and diff { added, removed, changed } going from the revision to the live rules.",
      },
    },
  )
  .post(
    "/keys/:siteKey/rules/revisions/:revision/restore",
    async ({ params, set, actor }) => {
      const sk = params.siteKey;
      const rev = await getRevision(sk, Number(params.revision));
      if (!rev) return fail(set, 404, "Revision not found");
      if (rev.truncated)
        return fail(
          set,
          409,
          "This revision was too large to keep in full, so it can't be restored",
        );
      const { rules, error } = validateRules(rev.rules);
      if (error) return fail(set, 400, error);
      const pid = await scopeOf(sk);
      const lists = new Set((await projectLists(pid)).map((l) => l.id));
      const gone = rules.find((r) =>
        r.conditions.some((c) => isListField(c.field) && !lists.has(c.value)),
      );
      if (gone)
        return fail(
          set,
          400,
          `Rule "${gone.name}" points at a list that was deleted since`,
        );
      const metrics = new Set(
        (await getMetrics(pid)).map((m) => `metric:${m.id}`),
      );
      const stray = rules.find((r) =>
        r.conditions.some(
          (c) => c.field.startsWith("metric:") && !metrics.has(c.field),
        ),
      );
      if (stray)
        return fail(
          set,
          400,
          `Rule "${stray.name}" uses a metric that was deleted since`,
        );
      const kept =
        pid !== sk && !rules.some(isAccountRule)
          ? (await rawRules(pid)).filter(isAccountRule)
          : [];
      const revision = await saveKeyRules(
        sk,
        [...rules, ...kept],
        await resolveActor(actor),
      );
      return { success: true, revision, rules };
    },
    {
      params: t.Object({ siteKey: t.String(), revision: t.String() }),
      detail: {
        tags: ["Rules"],
        summary: "Restore a rule revision",
        description:
          "Puts the rules from a revision back live. This saves them as a new revision, so the restore can be undone the same way.",
      },
    },
  );
