import { Elysia, t } from "elysia";
import { db } from "#db";
import { getMetrics } from "./account/metrics.js";
import { isEmptyProject, projectExists } from "./account/projects.js";
import { keysOf, scopeOf, storeOf } from "./account/scope.js";
import {
  readInstanceLog,
  readKeyLog,
  readProjectLog,
  resolveActor,
} from "./audit.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import { copiesIn, projectLists, swapListIds } from "./policy/lists.js";
import {
  currentRevision,
  diffRules,
  getRevision,
  listRevisions,
} from "./policy/revisions.js";
import { ruleConditions } from "./policy/rule-order.js";
import {
  isListField,
  presentRules,
  rawRules,
  restoreRules,
  rulesIn,
  validateRules,
} from "./policy/rules.js";
import valkeyRateLimit from "./ratelimit.js";
import { getServerSettings } from "./server-settings.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const logQuery = t.Object({
  kind: t.Optional(t.String({ maxLength: 200 })),
  actor: t.Optional(t.String({ maxLength: 120 })),
  siteKey: t.Optional(t.String({ maxLength: 64 })),
  q: t.Optional(t.String({ maxLength: 120 })),
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
  cursor: t.Optional(t.String({ maxLength: 64 })),
  limit: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
});

const logDescription =
  "Newest first, 50 per page. Each entry has id, at, kind, summary (what happened, without the actor), actor { type: dashboard, api, mcp, sync, feed, cap or unknown, name, id }, count, route, params, and detail with before and after values for settings and the changed rules with the revision number for rules. kind takes a comma list of keys, projects, config, rules, lists, blocks, webhooks, feeds, metrics, signals, shares, views, accounts, apikeys, access and settings. actor takes a type, or type:id, or type:name such as dashboard:alice. q searches the summary, the key name, who made the change and the detail. Pass next back as cursor for the next page. days is how many days entries are kept, 0 for forever, up to 100,000 per log and 10,000 failed sign-ins.";

const kept = async (reading) => ({
  ...(await reading),
  days: getServerSettings().auditDays,
});

const keyExists = (sk) => db.exists(`key:${sk}`);

const scopeQuery = t.Object({
  scope: t.Optional(
    t.Union([t.Literal("key"), t.Literal("project")], {
      description:
        "key, the default, for the key's own rules, or project for the account rules every key in the project shares",
    }),
  ),
});

const historyOf = async (sk, scope) =>
  scope === "project" ? storeOf(await scopeOf(sk)) : sk;

async function findRevision({ siteKey, revision }, query) {
  const n = Number(revision);
  if (!Number.isInteger(n) || !(await keyExists(siteKey))) return null;
  const target = await historyOf(siteKey, query.scope);
  const rev = await getRevision(target, n);
  return rev && { rev, target, scope: query.scope ?? rev.scope ?? "key" };
}

export const auditRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .get("/audit", async ({ query }) => kept(readInstanceLog(query)), {
    query: logQuery,
    detail: {
      tags: ["Settings"],
      summary: "Read the change log for this server",
      description: `Every change to keys, rules, lists, blocks, webhooks, feeds, metrics, custom signals, share links, API keys and server settings, with who made it, plus every dashboard sign-in, sign-out and failed attempt. The kinds signins and failed_signins are only in this log. from has the IP address, country, city, network, browser, system and user agent the request came from. ${logDescription}`,
    },
  })
  .get(
    "/keys/:siteKey/audit",
    async ({ params, query, set, scope }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      return kept(
        readKeyLog(params.siteKey, await scopeOf(params.siteKey), {
          ...query,
          sources: !scope,
        }),
      );
    },
    {
      query: logQuery,
      detail: {
        tags: ["Keys"],
        summary: "Read a key's change log",
        description: `Changes to this key's settings, rules, blocks, webhooks, feeds, metrics, custom signals and share links, and to the account rules it shares with its project. Entries for account rules carry project and no siteKey. ${logDescription}`,
      },
    },
  )
  .get(
    "/projects/:pid/audit",
    async ({ params, query, set, scope }) => {
      if (
        !(await projectExists(params.pid)) &&
        !(await isEmptyProject(params.pid))
      )
        return fail(set, 404, "Project not found");
      return kept(
        readProjectLog(params.pid, await keysOf(params.pid), {
          ...query,
          sources: !scope,
        }),
      );
    },
    {
      params: t.Object({ pid: t.String({ maxLength: 64 }) }),
      query: logQuery,
      detail: {
        tags: ["Projects"],
        summary: "Read a project's change log",
        description: `Changes to every key in the project plus the project itself: account settings and rules, lists, blocks, webhooks, feeds, renames and keys moving in or out. Entries made on a key carry siteKey and keyName, entries on the project carry neither. siteKey filters to one key and the project's account rules, or pass project for the project's own entries. ${logDescription}`,
      },
    },
  )
  .get(
    "/keys/:siteKey/rules/revisions",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const scope = query.scope ?? "key";
      const revisions = await listRevisions(
        await historyOf(params.siteKey, scope),
        scope,
        (rules) => rulesIn(rules, scope),
      );
      return { scope, current: revisions[0]?.n ?? 0, revisions };
    },
    {
      query: scopeQuery,
      detail: {
        tags: ["Rules"],
        summary: "List rule revisions",
        description:
          "Every change to the rules makes a numbered revision. The key's own rules and the project's account rules have separate histories, so pass scope=project for the account rules, which every key in the project shares. Newest first, each with n, at, by (who saved it, null for the rules from before history started), scope, count of rules and changes { added, removed, changed, moved } against the revision before it. current is the live revision.",
      },
    },
  )
  .get(
    "/keys/:siteKey/rules/revisions/:revision",
    async ({ params, query, set }) => {
      const found = await findRevision(params, query);
      if (!found) return fail(set, 404, "Revision not found");
      const { rev, scope, target } = found;
      const pick = (rules) => rulesIn(rules, scope);
      const [current] = await listRevisions(target, scope, pick);
      const live = pick(await rawRules(target));
      const rules = pick(rev.rules ?? []);
      return {
        ...rev,
        scope,
        rules,
        current: current?.n ?? 0,
        live,
        diff: diffRules(rules, live),
      };
    },
    {
      params: t.Object({ siteKey: t.String(), revision: t.String() }),
      query: scopeQuery,
      detail: {
        tags: ["Rules"],
        summary: "Read a rule revision",
        description:
          "The key's own rules in a revision, or the project's account rules with scope=project, the live rules of the same scope, and diff { added, removed, changed, moved } going from the revision to the live rules.",
      },
    },
  )
  .post(
    "/keys/:siteKey/rules/revisions/:revision/restore",
    async (ctx) => {
      const { params, query, set, actor } = ctx;
      const sk = params.siteKey;
      const found = await findRevision(params, query);
      if (!found) return fail(set, 404, "Revision not found");
      const { rev, scope, target } = found;
      if (rev.truncated)
        return fail(
          set,
          409,
          "This revision was too large to keep in full, so it can't be restored",
        );
      const { rules: saved, error } = validateRules(rulesIn(rev.rules, scope));
      if (error) return fail(set, 400, error);
      const pid = await scopeOf(sk);
      const lists = new Set((await projectLists(pid)).map((l) => l.id));
      const rules = swapListIds(
        saved,
        await copiesIn(
          pid,
          saved
            .flatMap(ruleConditions)
            .filter((c) => isListField(c.field) && !lists.has(c.value))
            .map((c) => c.value),
        ),
      );
      const gone = rules.find((r) =>
        ruleConditions(r).some(
          (c) => isListField(c.field) && !lists.has(c.value),
        ),
      );
      if (gone)
        return fail(
          set,
          400,
          `Rule "${gone.name}" uses a list this project no longer has`,
        );
      const metrics = new Set(
        (await getMetrics(pid)).map((m) => `metric:${m.id}`),
      );
      const stray = rules.find((r) =>
        ruleConditions(r).some(
          (c) => c.field.startsWith("metric:") && !metrics.has(c.field),
        ),
      );
      if (stray)
        return fail(
          set,
          400,
          `Rule "${stray.name}" uses a metric that was deleted since`,
        );
      ctx.auditRules = await restoreRules(
        sk,
        scope,
        rules,
        await resolveActor(actor),
      );
      return {
        success: true,
        scope,
        revision:
          ctx.auditRules[0]?.revision ?? (await currentRevision(target)),
        rules: presentRules(rules),
      };
    },
    {
      params: t.Object({ siteKey: t.String(), revision: t.String() }),
      query: scopeQuery,
      detail: {
        tags: ["Rules"],
        summary: "Restore a rule revision",
        description:
          "Puts the key's own rules from a revision back live and leaves the project's account rules alone. With scope=project it restores the project's account rules instead, for every key in the project. This saves a new revision, so the restore can be undone the same way.",
      },
    },
  );
