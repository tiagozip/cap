import {
  BEHAVIOR_WEIGHTS,
  DEFAULT_BEHAVIOR_THRESHOLD,
  WEAK_CAP,
} from "capjs-core";
import { Elysia, t } from "elysia";
import { db } from "#db";
import {
  accountDirectory,
  accountDirectoryCsv,
  accountInsight,
  accountRisk,
  accountTimeline,
  accountTrust,
  deviceProfile,
  entityDirectory,
  INSIGHT_EVENTS,
  ipProfile,
  revokeTrust,
  SORTS,
  signalCatalog,
  signalDetail,
  userProfile,
} from "./account/admin.js";
import { listCustomSignals } from "./account/custom-signals.js";
import { resolveIdentity } from "./account/identity.js";
import { integrationStatus } from "./account/integration.js";
import { integrationPrompt } from "./account/integration-prompt.js";
import { getMetrics } from "./account/metrics.js";
import { eraseAccount } from "./account/privacy.js";
import { labels, people } from "./account/profiles.js";
import { isEmptyProject, listProjects } from "./account/projects.js";
import { parseAccountInput } from "./account/routes.js";
import {
  accountsGate,
  keysOf,
  scopeOf as projectOf,
  readableKeys,
  storeOf,
} from "./account/scope.js";
import {
  accountDetail,
  accountSignals,
  integrationCounts,
} from "./account/store.js";
import { resolveActor } from "./audit.js";
import { authBeforeHandle } from "./auth.js";
import { readEvents } from "./event-read.js";
import {
  accountOverview,
  eventDetail,
  expandRange,
  insights,
  listEvents,
  overview,
  parseFilters,
  resolveRange,
  sampleEvents,
  topDimensions,
} from "./events/analytics.js";
import {
  getPublicSettings,
  getQueries,
  storageStatus,
  updateSettings,
} from "./events/index.js";
import { gateOverview } from "./gate-events.js";
import { coversProject, scopeGuard } from "./guards.js";
import { attachLists, EVENT_SCOPE, keyLists } from "./insight-routes.js";
import { mailReady } from "./mail/index.js";
import { publicOrigin } from "./oauth.js";
import { canSeeLists, reachesKeys } from "./people/access.js";
import { unmapIpv4 } from "./policy/address.js";
import { isIp } from "./policy/ip.js";
import {
  addItems,
  createList,
  deleteList,
  download,
  ENTRY_KINDS,
  entityListCounts,
  fillList,
  getList,
  isKeyList,
  LIST_KINDS,
  listLists,
  projectLists,
  refreshDisposableList,
  refreshList,
  removeItems,
  setListUrl,
  updateList,
} from "./policy/lists.js";
import { currentRevision } from "./policy/revisions.js";
import { listOf, ruleConditions } from "./policy/rule-order.js";
import {
  ACTIONS,
  dropListRules,
  isAccountRule,
  isListField,
  keyRules,
  MAX_RULES,
  OPS,
  presentRules,
  RULE_FIELDS,
  rulesIn,
  saveKeyRules,
  validateRules,
} from "./policy/rules.js";
import {
  DEFAULT_OFF_SIGNALS,
  KNOWN_AGENTS,
  SIGNAL_GROUPS,
  SIGNED_AGENTS,
} from "./policy/signals.js";
import { WEBHOOK_SERVICES } from "./policy/webhook-services.js";
import {
  cleanHookKeys,
  deliver,
  deliveryLog,
  getWebhooks,
  INSTANCE,
  INSTANCE_TRIGGERS,
  newWebhookId,
  newWebhookSecret,
  publicWebhook,
  resendEvent,
  saveWebhooks,
  testPayload,
  validateWebhook,
  WEBHOOK_DIGESTS,
  WEBHOOK_MIN_COUNTS,
  WEBHOOK_TRIGGERS,
} from "./policy/webhooks.js";
import { settingsSchemas } from "./settings-schemas.js";

const keyExists = async (siteKey) => !!(await db.exists(`key:${siteKey}`));

const addedBy = (actor) =>
  actor?.type === "api"
    ? `api:${actor.id}`
    : actor?.type === "mcp"
      ? "mcp"
      : "dashboard";

const unscopedOnly = ({ scope, set }) => {
  if (reachesKeys(scope)) return;
  set.status = 403;
  return {
    success: false,
    error: "Only admin sessions and unscoped API keys can manage webhooks.",
  };
};

const notFound = (set, what = "Key") => {
  set.status = 404;
  return { success: false, error: `${what} not found` };
};

const rangeQuery = t.Object({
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
  dims: t.Optional(t.String({ maxLength: 300 })),
  limit: t.Optional(t.Integer()),
  cursor: t.Optional(t.String({ maxLength: 80 })),
});

const eventQuery = t.Composite([rangeQuery, t.Object(EVENT_SCOPE)]);

const directoryQuery = t.Object({
  range: rangeQuery.properties.range,
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
  search: t.Optional(
    t.String({
      maxLength: 120,
      description: "Part of a synced label, or the start of an account hash",
    }),
  ),
  sort: t.Optional(
    t.Union(
      SORTS.map((s) => t.Literal(s)),
      {
        description:
          "last, login, failed (in the last 24 hours), attempts, challenged or networks",
      },
    ),
  ),
  dir: t.Optional(t.Union([t.Literal("asc"), t.Literal("desc")])),
  page: t.Optional(t.Integer({ minimum: 1, maximum: 10_000 })),
  limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
});

const EVENT_KEYS = t.Object({
  keys: EVENT_SCOPE.keys,
  lists: t.Optional(t.BooleanString()),
});

const queryOpts = async (siteKey, query) => ({
  ...(await expandRange(siteKey, query)),
  filters: parseFilters(query.f),
  q: query.q?.trim() || undefined,
});

const HOUR = 3_600_000;
const DAY = 86_400_000;

const scopeActivity = async (siteKey, query, filters, opts) => {
  const queries = getQueries();
  if (!queries?.accountScope) return null;
  const r = resolveRange(await expandRange(siteKey, query));
  const bucket =
    r.span <= DAY
      ? HOUR
      : r.span <= 7 * DAY
        ? 6 * HOUR
        : r.span <= 90 * DAY
          ? DAY
          : 7 * DAY;
  return {
    range: { from: r.from, to: r.to, bucket },
    ...(await queries.accountScope(
      { siteKey, from: r.from, to: r.to, filters },
      bucket,
      opts,
    )),
  };
};

const noAccountEvents = (set) => {
  set.status = 501;
  return {
    success: false,
    error: "This analytics backend doesn't keep account events",
  };
};

const scopeRange = t.Object({
  range: rangeQuery.properties.range,
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
});

const profileQuery = t.Object({
  range: rangeQuery.properties.range,
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
  cursor: t.Optional(t.String({ maxLength: 80 })),
  limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
  only: t.Optional(
    t.Literal("events", { description: "Return just the page of events" }),
  ),
  event: t.Optional(
    t.String({
      maxLength: 120,
      description:
        "Narrow the events to one event name, such as login or custom:checkout, or a source such as type:redeem",
    }),
  ),
  status: t.Optional(
    t.Union(
      ["attempt", "succeeded", "failed", "requested"].map((s) => t.Literal(s)),
    ),
  ),
  outcome: t.Optional(
    t.Union(["pass", "challenge", "block"].map((s) => t.Literal(s))),
  ),
  changes: t.Optional(
    t.Literal("1", {
      description:
        "Only events with a new device, country, ISP or operating system, or impossible travel",
    }),
  ),
});

const narrowOf = (query) => ({
  event: query.event,
  status: query.status,
  outcome: query.outcome,
  changes: query.changes,
});

const itemSchema = t.Object({
  kind: t.String(),
  value: t.String({ maxLength: 256 }),
  ttl: t.Optional(t.Number({ minimum: 0, maximum: 315_360_000 })),
  note: t.Optional(t.String({ maxLength: 200 })),
});

const listUrl = {
  url: t.Optional(
    t.String({
      pattern: "^(https?://[^\\s@]+)?$",
      maxLength: 2048,
      description:
        "Where to download entries from, as text with one entry per line or as JSON with a prefixes array, like the files search engines publish for their crawlers. Cap downloads it again every few hours and replaces only the entries that came from it. Empty stops the downloads and keeps the entries",
    }),
  ),
  hours: t.Optional(
    t.Integer({
      minimum: 1,
      maximum: 8760,
      description: "Hours between downloads of url. 24 unless you set it",
    }),
  ),
};

const noDownload = (set, message) => {
  set.status = 400;
  return {
    success: false,
    field: "url",
    error: `Couldn't download the list: ${message}.`,
  };
};

const keyScope = async ({ siteKey }) =>
  (await keyExists(siteKey)) ? siteKey : null;

const strangeKeys = (set) => {
  set.status = 400;
  return {
    success: false,
    field: "keys",
    error:
      "None of these keys are in this project. Pick at least one that is, or send an empty list for every key.",
  };
};

const webhookRoutes = (base, scopeOf, tag) => (app) =>
  app
    .get(
      base,
      async ({ params, set }) => {
        const scope = await scopeOf(params);
        if (!scope) return notFound(set);
        return (await getWebhooks(scope)).map(publicWebhook);
      },
      { beforeHandle: unscopedOnly, detail: { tags: [tag] } },
    )
    .post(
      base,
      async ({ params, body, set }) => {
        const scope = await scopeOf(params);
        if (!scope) return notFound(set);
        const { hook, error, field } = validateWebhook(body, null, scope);
        if (error) {
          set.status = 400;
          return { success: false, error, field };
        }
        const keys = await cleanHookKeys(scope, body?.keys);
        if (!keys) return strangeKeys(set);
        const hooks = await getWebhooks(scope);
        const secret = newWebhookSecret();
        const created = {
          ...hook,
          ...(scope !== INSTANCE && { keys }),
          id: newWebhookId(),
          secret,
          created: Date.now(),
        };
        if (!(await saveWebhooks(scope, [...hooks, created]))) {
          set.status = 400;
          return {
            success: false,
            error: "You can add at most 10 webhooks here",
          };
        }
        return {
          success: true,
          webhook: publicWebhook(created),
          ...(hook.service === "generic" && { secret }),
        };
      },
      {
        body: t.Any(),
        beforeHandle: unscopedOnly,
        detail: { tags: [tag] },
      },
    )
    .put(
      `${base}/:id`,
      async ({ params, body, set }) => {
        const scope = await scopeOf(params);
        if (!scope) return notFound(set);
        const hooks = await getWebhooks(scope);
        const current = hooks.find((h) => h.id === params.id);
        if (!current) return notFound(set, "Webhook");
        if (current.unreadable) {
          set.status = 409;
          return {
            success: false,
            error:
              "Cap can't read this webhook's saved secrets because ADMIN_KEY changed. Start Cap once with the old key in ADMIN_KEY_PREVIOUS, or delete this webhook and add it again.",
          };
        }
        const { hook, error, field } = validateWebhook(
          { ...current, ...body, headers: body?.headers },
          current,
          scope,
        );
        if (error) {
          set.status = 400;
          return { success: false, error, field };
        }
        const keys = await cleanHookKeys(scope, body?.keys, current.keys);
        if (!keys) return strangeKeys(set);
        const { paused, ...rest } = current;
        const next = {
          ...rest,
          ...hook,
          ...(!hook.enabled && paused && { paused }),
          ...(scope !== INSTANCE && Array.isArray(body?.keys) && { keys }),
        };
        if (next.service !== "generic") delete next.headers;
        else delete next.config;
        await saveWebhooks(
          scope,
          hooks.map((h) => (h.id === params.id ? next : h)),
        );
        return { success: true, webhook: publicWebhook(next) };
      },
      {
        body: t.Any(),
        beforeHandle: unscopedOnly,
        detail: { tags: [tag] },
      },
    )
    .delete(
      `${base}/:id`,
      async ({ params, set }) => {
        const scope = await scopeOf(params);
        if (!scope) return notFound(set);
        const hooks = await getWebhooks(scope);
        if (!hooks.some((h) => h.id === params.id))
          return notFound(set, "Webhook");
        await saveWebhooks(
          scope,
          hooks.filter((h) => h.id !== params.id),
        );
        await db.del(`webhook:${params.id}:log`);
        return { success: true };
      },
      { beforeHandle: unscopedOnly, detail: { tags: [tag] } },
    )
    .post(
      `${base}/:id/test`,
      async ({ params, set }) => {
        const scope = await scopeOf(params);
        const hook =
          scope && (await getWebhooks(scope)).find((h) => h.id === params.id);
        if (!hook) return notFound(set, "Webhook");
        return deliver(hook, testPayload(scope, hook));
      },
      { beforeHandle: unscopedOnly, detail: { tags: [tag] } },
    )
    .post(
      `${base}/:id/rotate`,
      async ({ params, set }) => {
        const scope = await scopeOf(params);
        if (!scope) return notFound(set);
        const hooks = await getWebhooks(scope);
        const current = hooks.find((h) => h.id === params.id);
        if (!current) return notFound(set, "Webhook");
        if (current.unreadable) {
          set.status = 409;
          return {
            success: false,
            error:
              "Cap can't read this webhook's saved secrets because ADMIN_KEY changed. Start Cap once with the old key in ADMIN_KEY_PREVIOUS, or delete this webhook and add it again.",
          };
        }
        const secret = newWebhookSecret();
        const next = { ...current, secret };
        await saveWebhooks(
          scope,
          hooks.map((h) => (h.id === params.id ? next : h)),
        );
        return { success: true, webhook: publicWebhook(next), secret };
      },
      { beforeHandle: unscopedOnly, detail: { tags: [tag] } },
    )
    .get(
      `${base}/:id/deliveries`,
      async ({ params, set }) => {
        const scope = await scopeOf(params);
        const hook =
          scope && (await getWebhooks(scope)).find((h) => h.id === params.id);
        if (!hook) return notFound(set, "Webhook");
        return deliveryLog(params.id);
      },
      { beforeHandle: unscopedOnly, detail: { tags: [tag] } },
    );

export const policyRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(accountsGate)
  .get(
    "/keys/:siteKey/analytics",
    async (ctx) => {
      if (!(await keyExists(ctx.params.siteKey))) return notFound(ctx.set);
      return readEvents(ctx, overview);
    },
    { query: eventQuery, detail: { tags: ["Analytics"] } },
  )
  .get(
    "/keys/:siteKey/gate",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey))) return notFound(set);
      return gateOverview(
        params.siteKey,
        await queryOpts(params.siteKey, query),
      );
    },
    { query: rangeQuery, detail: { tags: ["Analytics"] } },
  )
  .get(
    "/keys/:siteKey/analytics/insights",
    async (ctx) => {
      if (!(await keyExists(ctx.params.siteKey))) return notFound(ctx.set);
      return readEvents(ctx, (keys, opts) =>
        insights(keys, { ...opts, only: ctx.query.only }),
      );
    },
    {
      query: t.Composite([
        eventQuery,
        t.Object({
          only: t.Optional(t.Union([t.Literal("hours"), t.Literal("solve")])),
        }),
      ]),
      detail: { tags: ["Analytics"] },
    },
  )
  .get(
    "/keys/:siteKey/analytics/top",
    async (ctx) => {
      const { params, query, set } = ctx;
      if (!(await keyExists(params.siteKey))) return notFound(set);
      return readEvents(ctx, (keys, opts) =>
        topDimensions(keys, {
          ...opts,
          dims: (
            query.dims ?? "country,asn_org,flag,agent,reason,browser,os"
          ).split(","),
          limit: Number(query.limit) || 10,
        }),
      );
    },
    { query: eventQuery, detail: { tags: ["Analytics"] } },
  )
  .get(
    "/keys/:siteKey/events",
    async (ctx) => {
      const { params, query, scope, set } = ctx;
      if (!(await keyExists(params.siteKey))) return notFound(set);
      return readEvents(ctx, async (keys, opts) => {
        const page = await listEvents(keys, {
          ...opts,
          cursor: query.cursor,
          limit: Number(query.limit) || 50,
        });
        if (query.lists)
          page.events = await attachLists(page.events, params.siteKey, scope);
        return page;
      });
    },
    {
      query: t.Composite([
        eventQuery,
        t.Object({ lists: t.Optional(t.BooleanString()) }),
      ]),
      detail: { tags: ["Analytics"] },
    },
  )
  .get(
    "/keys/:siteKey/events/sample",
    async ({ params, query, set }) => {
      if (!(await keyExists(params.siteKey))) return notFound(set);
      return sampleEvents(
        params.siteKey,
        await queryOpts(params.siteKey, query),
      );
    },
    {
      query: rangeQuery,
      detail: {
        tags: ["Analytics"],
        summary: "Sample events",
        description:
          "Splits a range into 12 equal parts and returns the newest 100 events of each. `total` is how many events the part has.",
      },
    },
  )
  .get(
    "/keys/:siteKey/events/:id",
    async ({ params, query, scope, set }) => {
      const detail = await eventDetail(
        query.keys === "all"
          ? await readableKeys(scope, params.siteKey)
          : params.siteKey,
        params.id,
      );
      if (!detail) return notFound(set, "Event");
      if (query.lists)
        [detail.event] = await attachLists(
          [detail.event],
          params.siteKey,
          scope,
        );
      return detail;
    },
    { query: EVENT_KEYS, detail: { tags: ["Analytics"] } },
  )
  .get(
    "/keys/:siteKey/rules",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey))) return notFound(set);
      return presentRules(await keyRules(params.siteKey));
    },
    {
      detail: {
        tags: ["Rules"],
        summary: "Read a key's rules",
        description:
          "The rules in the order Cap checks them. scope says what a rule belongs to: key for the key's own rules, or project for account rules, which every key in the project shares. stage says when it runs: challenge, redeem or account.",
      },
    },
  )
  .put(
    "/keys/:siteKey/rules",
    async (ctx) => {
      const { params, body, set, actor } = ctx;
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const known = await keyRules(params.siteKey);
      const hidden =
        body.clearAccountRules ||
        body.rules.some((r) => Array.isArray(r?.conditions) && isAccountRule(r))
          ? []
          : rulesIn(known, "project");
      const { rules, error } = validateRules(body.rules, {
        taken: hidden.map((r) => r.id),
        known,
      });
      if (error) {
        set.status = 400;
        return { success: false, error };
      }
      const lists = new Set((await keyLists(params.siteKey)).map((l) => l.id));
      for (const r of rules) {
        const missing = ruleConditions(r).find(
          (c) => isListField(c.field) && !lists.has(c.value),
        );
        if (missing) {
          set.status = 400;
          return {
            success: false,
            error: `Rule "${r.name}" uses a list that isn't in this key's project`,
          };
        }
      }
      const metrics = new Set(
        (await getMetrics(await projectOf(params.siteKey))).map(
          (m) => `metric:${m.id}`,
        ),
      );
      const stray = rules.find((r) =>
        ruleConditions(r).some(
          (c) => c.field.startsWith("metric:") && !metrics.has(c.field),
        ),
      );
      if (stray) {
        set.status = 400;
        return {
          success: false,
          error: `Rule "${stray.name}" uses a metric that doesn't exist`,
        };
      }
      const done = await saveKeyRules(
        params.siteKey,
        rules,
        await resolveActor(actor),
        body,
      );
      if (done.conflict) {
        set.status = 409;
        return {
          success: false,
          conflict: done.conflict,
          error:
            "The rules changed since you opened them, so nothing was saved. Check the latest ones and save again.",
        };
      }
      ctx.auditRules = done.saved;
      const revisionOf = (scope) =>
        done.saved.find((x) => x.scope === scope)?.revision;
      return {
        success: true,
        rules: presentRules(done.rules),
        revision: revisionOf("key") ?? (await currentRevision(params.siteKey)),
        ...(revisionOf("project") && {
          projectRevision: revisionOf("project"),
        }),
        ...(done.kept && { keptAccountRules: done.kept }),
      };
    },
    {
      body: t.Object({
        rules: t.Array(t.Any()),
        clearAccountRules: t.Optional(
          t.Boolean({
            description:
              "Delete every account rule of the project when rules has none",
          }),
        ),
        base: t.Optional(
          t.Array(t.Any(), {
            maxItems: MAX_RULES * 2,
            description:
              "The rules as you read them before editing. If someone changed the ones you edited since, Cap saves nothing and answers 409",
          }),
        ),
      }),
      detail: {
        tags: ["Rules"],
        summary: "Replace a key's rules",
        description:
          "Takes the whole list, and rules you leave out are deleted. expires on a rule is a time in milliseconds since 1970, and the rule is removed once it passes. Account rules, the ones that check an account field, belong to the project, so changing one changes it for every key in the project. A list without any account rule leaves the project's account rules alone and returns how many it kept in keptAccountRules. Send clearAccountRules: true to delete them all. scope and stage from a read are ignored. projectRevision is set when the account rules changed. Each rule has a name, an action, match (all or any) and up to 12 conditions, and can have unless, an array of up to 100 { match, conditions } groups. A rule doesn't match when any of its unless groups does. Rules run by action: a block rule on the key's own blocklist, then allow, block, challenge, harder and flag. If the order you send would let through or block different visitors, Cap adds unless groups that keep your result, so save the rules from the response.",
      },
    },
  )
  .get(
    "/policy/catalog",
    async () => {
      const mailOn = await mailReady();
      return {
        fields: RULE_FIELDS,
        ops: OPS,
        actions: ACTIONS,
        signals: SIGNAL_GROUPS,
        defaultOff: [...DEFAULT_OFF_SIGNALS],
        agents: KNOWN_AGENTS,
        signedAgents: [...SIGNED_AGENTS],
        risk: {
          weights: BEHAVIOR_WEIGHTS,
          weakCap: WEAK_CAP,
          threshold: DEFAULT_BEHAVIOR_THRESHOLD,
        },
        listKinds: ENTRY_KINDS,
        webhookTriggers: WEBHOOK_TRIGGERS,
        webhookInstanceTriggers: INSTANCE_TRIGGERS,
        webhookDigests: WEBHOOK_DIGESTS,
        webhookMinCounts: WEBHOOK_MIN_COUNTS,
        webhookServices: Object.entries(WEBHOOK_SERVICES).map(
          ([id, { name, blurb, fields, mail }]) => ({
            id,
            name,
            blurb,
            fields,
            ...(mail && !mailOn && { off: true }),
          }),
        ),
      };
    },
    { detail: { tags: ["Rules"] } },
  )
  .get(
    "/lists",
    async ({ scope, query, set }) => {
      if (query.project) {
        const project = await projectOf(query.project);
        if (
          !scope?.siteKeys ||
          ((await canSeeLists(scope, project)) &&
            (reachesKeys(scope) || (await coversProject(scope, project))))
        )
          return projectLists(project);
        set.status = 403;
        return {
          success: false,
          error: "Forbidden. This needs access to every key in this project.",
        };
      }
      const lists = await listLists();
      if (!scope?.siteKeys) return lists;
      const covered = await Promise.all(
        lists.map(
          async (l) =>
            l.project &&
            (await canSeeLists(scope, l.project)) &&
            (reachesKeys(scope) || (await coversProject(scope, l.project))),
        ),
      );
      return lists.filter((_, i) => covered[i]);
    },
    {
      query: t.Object({ project: t.Optional(t.String({ maxLength: 64 })) }),
      detail: {
        tags: ["Lists"],
        summary: "Lists on this server",
        description:
          "Every list with the project it belongs to, or with project, which takes a project ID or a site key, only the lists that project can use. The disposable email domains have no project, because Cap keeps that list for the whole server.",
      },
    },
  )
  .post(
    "/lists/disposable",
    async ({ set }) => {
      const res = await refreshDisposableList().catch((e) => ({
        success: false,
        error: `Couldn't download the domain list: ${e.message}`,
      }));
      if (!res.success) set.status = 502;
      return res;
    },
    { detail: { tags: ["Lists"] } },
  )
  .post(
    "/lists",
    async ({ body, actor, scope, set }) => {
      let project = body.project;
      if (!project) {
        const projects = await listProjects(scope?.siteKeys);
        if (projects.length !== 1) {
          set.status = 400;
          return {
            success: false,
            error: projects.length
              ? "A list belongs to one project, and there are several here. Send project with a project ID or a site key from it."
              : "A list belongs to a project. Create a site key first.",
          };
        }
        project = projects[0].id;
      } else if (await keyExists(project)) project = await projectOf(project);
      else if (!(await isEmptyProject(project)))
        return notFound(set, "Project");
      if (!reachesKeys(scope) && !(await coversProject(scope, project))) {
        set.status = 403;
        return {
          success: false,
          error: "Forbidden. This needs access to every key in this project.",
        };
      }
      let entries;
      try {
        entries = body.url && (await download(body.url, body.kind));
      } catch (e) {
        return noDownload(set, e.message);
      }
      const id = await createList({
        project,
        name: body.name.trim(),
        description: body.description?.trim() ?? "",
        kind: body.kind,
      });
      if (!id) {
        set.status = 409;
        return {
          success: false,
          error: "This project already has a list with this name",
        };
      }
      const added = await addItems(id, body.items ?? [], addedBy(actor));
      if (entries) {
        try {
          await fillList(id, entries);
        } catch (e) {
          await deleteList(id);
          return noDownload(set, e.message);
        }
        await setListUrl(id, body);
      }
      return { ...added, id, ...(entries && { downloaded: entries.length }) };
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1, maxLength: 80 }),
        description: t.Optional(t.String({ maxLength: 300 })),
        kind: t.Optional(
          t.Union(
            LIST_KINDS.map((k) => t.Literal(k)),
            {
              description:
                "What the list mostly holds, which the dashboard uses to pick how you add entries. A list takes entries of any kind whatever you choose",
            },
          ),
        ),
        items: t.Optional(t.Array(itemSchema, { maxItems: 10_000 })),
        ...listUrl,
        project: t.Optional(
          t.String({
            maxLength: 64,
            description:
              "The project the list belongs to, as a project ID or the site key of one of its keys. You can leave it out when there is only one project",
          }),
        ),
      }),
      detail: {
        tags: ["Lists"],
        summary: "Create a list",
        description:
          "Creates a list in one project. Only rules and custom signals on that project's keys can use it, and its name must be unique in the project.",
      },
    },
  )
  .get(
    "/lists/:id",
    async ({ params, set }) =>
      (await getList(params.id)) ?? notFound(set, "List"),
    { detail: { tags: ["Lists"] } },
  )
  .put(
    "/lists/:id",
    async ({ params, body, set }) => {
      const [url, kind, source] = await db.hmget(`list:${params.id}`, [
        "url",
        "kind",
        "source",
      ]);
      if (body.url && (source || isKeyList(params.id))) {
        set.status = 400;
        return {
          success: false,
          field: "url",
          error: "Cap manages this list, so it can't download entries.",
        };
      }
      const moved = body.url !== undefined && body.url !== (url ?? "");
      let entries;
      try {
        entries = moved && body.url && (await download(body.url, kind));
      } catch (e) {
        return noDownload(set, e.message);
      }
      const res = await updateList(params.id, body);
      if (res === "duplicate") {
        set.status = 409;
        return {
          success: false,
          error: "This project already has a list with this name",
        };
      }
      if (!res) return notFound(set, "List");
      try {
        if (entries) await fillList(params.id, entries);
      } catch (e) {
        return noDownload(set, e.message);
      }
      if (moved || body.hours) await setListUrl(params.id, body);
      return { success: true };
    },
    {
      body: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 80 })),
        description: t.Optional(t.String({ maxLength: 300 })),
        ...listUrl,
      }),
      detail: { tags: ["Lists"] },
    },
  )
  .post(
    "/lists/:id/refresh",
    async ({ params, set }) => {
      const res = await refreshList(params.id);
      if (!res.success) set.status = 502;
      return res.success
        ? res
        : { ...res, error: `Couldn't download the list: ${res.error}.` };
    },
    {
      detail: {
        tags: ["Lists"],
        summary: "Download a list again",
        description:
          "Downloads the list's url now instead of waiting for the next time. If it fails, the entries stay as they were.",
      },
    },
  )
  .delete(
    "/lists/:id",
    async ({ params, set }) => {
      const scopes = new Set();
      for (const sk of await db.smembers("keys")) {
        const project = await projectOf(sk);
        scopes.add(sk).add(await storeOf(project));
        const users = [
          ...(await keyRules(sk)).filter((r) => listOf(r) !== params.id),
          ...(await listCustomSignals(project)),
        ];
        if (
          users.some((r) =>
            ruleConditions(r).some(
              (c) => isListField(c.field) && c.value === params.id,
            ),
          )
        ) {
          set.status = 409;
          return {
            success: false,
            error:
              "A rule or custom signal still uses this list. Remove the list from it first.",
          };
        }
      }
      await dropListRules(scopes, params.id);
      await deleteList(params.id);
      return { success: true };
    },
    { detail: { tags: ["Lists"] } },
  )
  .post(
    "/lists/:id/items",
    async ({ params, body, set, actor }) => {
      const res = await addItems(params.id, body.items, addedBy(actor));
      if (!res.success) set.status = res.error === "List not found" ? 404 : 400;
      return res;
    },
    {
      body: t.Object({ items: t.Array(itemSchema, { maxItems: 10_000 }) }),
      detail: { tags: ["Lists"] },
    },
  )
  .delete(
    "/lists/:id/items",
    async ({ params, body }) => removeItems(params.id, body.items),
    {
      body: t.Object({
        items: t.Array(t.Object({ kind: t.String(), value: t.String() }), {
          maxItems: 10_000,
        }),
      }),
      detail: { tags: ["Lists"] },
    },
  )
  .use(webhookRoutes("/keys/:siteKey/webhooks", keyScope, "Webhooks"))
  .post(
    "/keys/:siteKey/webhooks/:id/resend",
    async ({ params, body, set }) => {
      const scope = await keyScope(params);
      const hook =
        scope && (await getWebhooks(scope)).find((h) => h.id === params.id);
      if (!hook) return notFound(set, "Webhook");
      const sent = await resendEvent(scope, hook, String(body?.event ?? ""));
      if (!sent) {
        set.status = 404;
        return {
          success: false,
          error: "Cap doesn't have this event anymore, so it can't resend it",
        };
      }
      return { success: sent.ok, ...sent };
    },
    {
      body: t.Object({ event: t.String({ maxLength: 64 }) }),
      beforeHandle: unscopedOnly,
      detail: { tags: ["Webhooks"] },
    },
  )
  .use(webhookRoutes("/settings/webhooks", () => INSTANCE, "Instance webhooks"))
  .get(
    "/keys/:siteKey/accounts/overview",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const opts = await queryOpts(params.siteKey, query);
      if (query.only === "risk") {
        const risk = await accountRisk(sk, opts);
        return risk ? { risk } : noAccountEvents(set);
      }
      const [data, risk] = await Promise.all([
        accountOverview(await keysOf(sk), opts),
        accountRisk(sk, opts),
      ]);
      if (!data) {
        set.status = 501;
        return {
          success: false,
          error: "This analytics backend doesn't keep account events",
        };
      }
      const [names, counts] = await Promise.all([
        labels(sk, [
          ...data.accounts.map((a) => a.v),
          ...data.recent.map((e) => e.account),
        ]),
        integrationCounts(sk, 7),
      ]);
      for (const a of data.accounts) if (names[a.v]) a.label = names[a.v];
      for (const e of data.recent)
        if (names[e.account]) e.label = names[e.account];
      data.stepups = {
        issued: counts.stepup_issued ?? 0,
        confirmed: counts.stepup_ok ?? 0,
        wrong: counts.stepup_wrong_code ?? 0,
        locked: counts.stepup_too_many_attempts ?? 0,
        trusted: counts.trust ?? 0,
        devices: counts.sv_device ?? 0,
      };
      if (risk) data.risk = risk;
      return data;
    },
    {
      query: t.Composite([
        rangeQuery,
        t.Object({ only: t.Optional(t.Literal("risk")) }),
      ]),
      detail: {
        tags: ["Accounts"],
        summary: "Account activity",
        description:
          "Login, failure and signup totals from account events, with the accounts and networks behind the most failures and a time series. risk compares the range with the previous period of the same length and lists the users and devices whose takeover or abuse score reached 70 or more. only=risk answers with risk alone.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/insight",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await accountInsight(sk, {
        ...(await expandRange(params.siteKey, query)),
        event: query.event,
      });
      return data ?? noAccountEvents(set);
    },
    {
      query: t.Object({
        ...scopeRange.properties,
        event: t.Optional(t.Union(INSIGHT_EVENTS.map((e) => t.Literal(e)))),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Login and signup insight",
        description:
          "For login or signup: attempts, failures, step-ups and outcomes against the previous period of the same length, with time series and the top rules, signals, failure reasons and login methods. attack counts login attempts Cap flagged as part of a site-wide wave, site_under_attack or site_stuffing, in the range, the previous period and the last 15 minutes.",
      },
    },
  )
  .get(
    "/keys/:siteKey/entities/:kind",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await entityDirectory(sk, {
        ...(await expandRange(params.siteKey, { range: "7d", ...query })),
        kind: params.kind,
        preset: query.preset,
        search: query.search,
        sort: query.sort,
        page: query.page,
        limit: query.limit,
        list: query.list,
        filters: parseFilters(query.f),
      });
      return data ?? noAccountEvents(set);
    },
    {
      params: t.Object({
        siteKey: t.String(),
        kind: t.Union([
          t.Literal("user"),
          t.Literal("device"),
          t.Literal("ip"),
        ]),
      }),
      query: t.Object({
        ...scopeRange.properties,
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
        page: t.Optional(t.Integer({ minimum: 1, maximum: 1000 })),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "List users, devices or IPs",
        description:
          "Page through the users, devices or IPs behind account events in a range, 7 days by default, with scores from 0 to 100, outcomes, signals and lists. preset narrows to risky, meaning a score of 70 or more, or to new, challenged, denied or failed, and counts gives each preset's size. search matches a user's synced label or the start of a hash, a pawprint or an IP. A search that starts with a dot, such as .co.uk, matches the end of a label. list narrows to the entries of one list, or to entries on no list with `none`. f filters by what their events have, such as country:DE, browser:Firefox or flag:signal:vpn_ip, in the form the events endpoint takes: one event has to match every field, and a leading - drops everyone with such an event.",
      },
    },
  )
  .get(
    "/keys/:siteKey/entity-lists",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey))) return notFound(set);
      return entityListCounts(await projectOf(params.siteKey));
    },
    {
      detail: {
        tags: ["Lists"],
        summary: "Lists of users, devices and IPs",
        description:
          "The lists you made in this key's project that hold users, devices or IPs, with how many live entries of each kind they have and the kind they mostly hold. Lists that only hold other kinds, such as countries or networks, are left out.",
      },
    },
  )
  .get(
    "/keys/:siteKey/signals",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await signalCatalog(
        sk,
        await expandRange(params.siteKey, { range: "7d", ...query }),
      );
      return data ?? noAccountEvents(set);
    },
    {
      params: t.Object({ siteKey: t.String() }),
      query: scopeRange,
      detail: {
        tags: ["Accounts"],
        summary: "List account signals",
        description:
          "List every signal Cap can put on account events, including ones that never fired, for a range that is 7 days by default, with what each means, how much it raises the takeover, abuse and bot scores from 0 to 100, and its counts against the previous period. Series buckets start at range.start. adds names the signal an account reason also turns on.",
      },
    },
  )
  .get(
    "/keys/:siteKey/signals/:name",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await signalDetail(sk, params.name, {
        ...(await expandRange(params.siteKey, { range: "7d", ...query })),
        cursor: query.cursor,
        limit: query.limit,
        only: query.only,
      });
      if (data?.unsupported) return noAccountEvents(set);
      return data ?? notFound(set, "Signal");
    },
    {
      params: t.Object({ siteKey: t.String(), name: t.String() }),
      query: profileQuery,
      detail: {
        tags: ["Accounts"],
        summary: "Get one account signal",
        description:
          "Takes a signal name such as datacenter_ip, or an account reason such as site_stuffing, and returns what it means, how much it raises each score, its counts against the previous period, who it fired for most, the rules that name it or matched with it, and the first page of its events. The range is 7 days by default.",
      },
    },
  )
  .get(
    "/keys/:siteKey/users/:account",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await userProfile(sk, params.account, {
        ...(await expandRange(params.siteKey, { range: "30d", ...query })),
        cursor: query.cursor,
        limit: query.limit,
        only: query.only,
        ...narrowOf(query),
      });
      if (data?.unsupported) return noAccountEvents(set);
      return data ?? notFound(set, "Account");
    },
    {
      query: profileQuery,
      detail: {
        tags: ["Accounts"],
        summary: "Read a user profile",
        description:
          "Everything Cap knows about one account hash, 30 days by default: scores from 0 to 100, synced traits, linked devices, IPs and networks, trust, lists, a time series and a page of its events. explain names the events and signals behind the latest and highest scores, takeover summarizes the events with a takeover score of 70 or more, and facets counts events by name, status and outcome. event, status, outcome and changes narrow the page of events.",
      },
    },
  )
  .get(
    "/keys/:siteKey/devices/:fp",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await deviceProfile(sk, params.fp, {
        ...(await expandRange(params.siteKey, { range: "30d", ...query })),
        cursor: query.cursor,
        limit: query.limit,
        only: query.only,
        ...narrowOf(query),
      });
      if (data?.unsupported) return noAccountEvents(set);
      return data ?? notFound(set, "Device");
    },
    {
      query: profileQuery,
      detail: {
        tags: ["Accounts"],
        summary: "Read a device",
        description:
          "For one pawprint, 30 days by default: the accounts seen on it and whether they trust it, its IPs, networks, lists, a time series and a page of its events. explain, takeover and facets work like the user profile's. Add it to a list with the visitor kind.",
      },
    },
  )
  .get(
    "/keys/:siteKey/ips/:ip",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await ipProfile(sk, params.ip, {
        ...(await expandRange(params.siteKey, { range: "30d", ...query })),
        cursor: query.cursor,
        limit: query.limit,
        only: query.only,
      });
      if (data?.unsupported) return noAccountEvents(set);
      return data ?? notFound(set, "IP");
    },
    {
      params: t.Object({
        siteKey: t.String(),
        ip: t.String({ maxLength: 64 }),
      }),
      query: profileQuery,
      detail: {
        tags: ["Accounts"],
        summary: "Read an IP",
        description:
          "For one IP address, 30 days by default: its network and location, whether Cap sees it as a datacenter, VPN, Tor or proxy address, its scores from 0 to 100, the users and devices seen on it, its lists, a time series and a page of its events. Add it to a list with the ip kind.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/directory",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await accountDirectory(sk, {
        ...(await expandRange(params.siteKey, query)),
        search: query.search,
        sort: query.sort,
        dir: query.dir,
        page: query.page,
        limit: query.limit,
      });
      if (data) return data;
      set.status = 501;
      return {
        success: false,
        error: "This analytics backend doesn't keep account events",
      };
    },
    {
      query: directoryQuery,
      detail: {
        tags: ["Accounts"],
        summary: "List accounts",
        description:
          "Pages through the accounts with account events in the range, with login, trust and risk details for each.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/export",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const csv = await accountDirectoryCsv(sk, {
        ...(await expandRange(params.siteKey, query)),
        search: query.search,
        sort: query.sort,
        dir: query.dir,
      });
      if (csv == null) {
        set.status = 501;
        return {
          success: false,
          error: "This analytics backend doesn't keep account events",
        };
      }
      return new Response(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="cap-${params.siteKey}-accounts-${new Date().toISOString().slice(0, 10)}.csv"`,
          "cache-control": "no-store",
        },
      });
    },
    {
      query: directoryQuery,
      detail: {
        tags: ["Accounts"],
        summary: "Export accounts as CSV",
        description:
          "The account list as CSV, up to 10,000 rows, with the same search and sort as the list.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/network",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const ip = query.ip ? unmapIpv4(query.ip.trim()).toLowerCase() : null;
      const asn = Number(String(query.asn ?? "").replace(/^AS/i, ""));
      if ((ip ? 1 : 0) + (query.asn ? 1 : 0) !== 1) {
        set.status = 400;
        return { success: false, error: "Send either ip or asn" };
      }
      if (ip && !isIp(ip)) {
        set.status = 400;
        return { success: false, error: "That isn't an IP address" };
      }
      if (!ip && !(Number.isInteger(asn) && asn > 0 && asn < 2 ** 32)) {
        set.status = 400;
        return { success: false, error: "That isn't an ASN" };
      }
      const data = await scopeActivity(await keysOf(sk), query, [
        ip
          ? { field: "ip", neg: false, value: ip }
          : { field: "asn", neg: false, value: String(asn) },
      ]);
      if (!data) return noAccountEvents(set);
      return { ...(ip ? { ip } : { asn }), ...data };
    },
    {
      query: t.Object({
        ...scopeRange.properties,
        ip: t.Optional(
          t.String({ maxLength: 64, description: "One IP address" }),
        ),
        asn: t.Optional(
          t.String({
            maxLength: 12,
            description: "One network number, like 64500 or AS64500",
          }),
        ),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Investigate an IP or network",
        description:
          "For one IP or ASN, the account events in the range: totals, a time series of attempts, failures and step-ups, the 50 accounts it tried with outcomes per account, and the countries, networks, IPs, user agents and built-in reasons seen. Send exactly one of ip or asn.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/:account/activity",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      if (!/^[0-9a-f]{16}$/.test(params.account))
        return notFound(set, "Account");
      const data = await scopeActivity(
        sk,
        { range: "30d", ...query },
        [{ field: "account", neg: false, value: params.account }],
        { accounts: false },
      );
      return data ?? noAccountEvents(set);
    },
    {
      query: scopeRange,
      detail: {
        tags: ["Accounts"],
        summary: "Read an account's activity",
        description:
          "For one account, 30 days by default: totals, a time series of attempts, failures and step-ups, and the countries, networks, user agents and built-in reasons seen.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/:account/trust",
    async ({ params, set }) =>
      (await accountTrust(await projectOf(params.siteKey), params.account)) ??
      notFound(set, "Account"),
    {
      detail: {
        tags: ["Accounts"],
        summary: "Read an account's trust",
        description:
          "Lists the networks and browsers Cap trusts for an account, with when each was trusted, and the lists the account is on.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/accounts/:account/trust",
    async ({ params, body, set }) => {
      const sk = await projectOf(params.siteKey);
      const res = await revokeTrust(sk, params.account, body);
      if (res.error) {
        set.status = res.status;
        return { success: false, error: res.error };
      }
      return { success: true, ...res };
    },
    {
      body: t.Object({
        kind: t.Union([
          t.Literal("network"),
          t.Literal("browser"),
          t.Literal("all"),
        ]),
        value: t.Optional(t.String({ maxLength: 64 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Revoke an account's trust",
        description:
          "Stops trusting one network for an account, with kind network and value asn:country, one browser, with kind browser and a value from the trust list, or everything, with kind all. The next login from there may be asked for a code. It never locks the account.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/:account/timeline",
    async ({ params, query, set }) => {
      const sk = await projectOf(params.siteKey);
      if (!(await keyExists(params.siteKey))) return notFound(set);
      const data = await accountTimeline(
        sk,
        params.account,
        await expandRange(params.siteKey, { range: "30d", ...query }),
      );
      if (data) return data;
      set.status = 501;
      return {
        success: false,
        error: "This analytics backend doesn't keep account events",
      };
    },
    {
      query: t.Object({
        range: rangeQuery.properties.range,
        from: t.Optional(t.Numeric()),
        to: t.Optional(t.Numeric()),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Read an account's sessions",
        description:
          "Groups an account's events by token into sessions, 30 days by default: what Cap decided and why, whether it asked for a code and how that went, the login result, the network and the browser.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/:account",
    async ({ params, set }) => {
      const sk = await projectOf(params.siteKey);
      const detail = await accountDetail(sk, params.account);
      return detail ?? notFound(set, "Account");
    },
    {
      detail: {
        tags: ["Accounts"],
        summary: "Read one account",
        description:
          "Takes the 16-character account hash from events and returns its label, login history, factors, trusted networks and live counters.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/labels",
    async ({ params, query }) =>
      (query.profile ? people : labels)(
        await projectOf(params.siteKey),
        String(query.h ?? "")
          .split(",")
          .slice(0, 200),
      ),
    {
      query: t.Object({
        h: t.Optional(t.String()),
        profile: t.Optional(t.String()),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Account labels",
        description:
          "Maps up to 200 16-character account hashes from events to the labels the site synced. With profile=1, each hash maps to an object with label, name and avatar instead.",
      },
    },
  )
  .get(
    "/keys/:siteKey/accounts/integration",
    async ({ params, request, set }) => {
      const sk = await projectOf(params.siteKey);
      const raw = await db.hget(`key:${sk}`, "config");
      if (raw == null) return notFound(set);
      let keyConfig = {};
      try {
        keyConfig = JSON.parse(raw || "{}");
      } catch {}
      const endpoint = publicOrigin(request);
      return {
        success: true,
        ...(await integrationStatus(sk, keyConfig)),
        prompt: integrationPrompt({
          siteKey: params.siteKey,
          endpoint,
          docs: "https://trycap.dev/guide/capd/accounts",
        }),
      };
    },
    {
      detail: {
        tags: ["Accounts"],
        summary: "Check the account integration",
        description:
          "Says which parts of the account flow Cap has seen from this site in the last 7 days, what's missing and how to fix it. Each check has an id, a status of ok, missing, warning, recommended, waiting or info, a title and a fix. ready is true once siteverify and reports both arrive, and prompt holds step-by-step instructions to hand a coding agent.",
      },
    },
  )
  .post(
    "/keys/:siteKey/accounts/lookup",
    async ({ params, body, set }) => {
      const sk = await projectOf(params.siteKey);
      const input = parseAccountInput(body);
      if (!input) {
        set.status = 400;
        return { success: false, error: "Send an identifier or an id" };
      }
      const identity = await resolveIdentity(sk, input);
      if (!identity) {
        set.status = 400;
        return { success: false, error: "Send an identifier or an id" };
      }
      const short = identity.account.slice(0, 16);
      const [signals, names] = await Promise.all([
        accountSignals(sk, identity, null),
        labels(sk, [short]),
      ]);
      return {
        success: true,
        account: short,
        identifier: identity.ident?.slice(0, 16) ?? null,
        label: names[short] ?? null,
        mapped: identity.mapped,
        signals,
      };
    },
    {
      body: t.Object({
        identifier: t.Optional(t.String({ maxLength: 320 })),
        id: t.Optional(t.String({ maxLength: 256 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Look up an account",
        description:
          "Hashes the identifier the same way siteverify does and returns what Cap knows about the account. Cap doesn't store the identifier.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/accounts",
    async ({ params, body, set }) => {
      const sk = await projectOf(params.siteKey);
      const input = parseAccountInput(body);
      const full =
        !input && /^[0-9a-f]{16}$/.test(body?.account ?? "")
          ? await db.get(`ach:${sk}:${body.account}`)
          : null;
      if (!input && !full) {
        set.status = 400;
        return {
          success: false,
          error: "Send an identifier, an id or an account hash",
        };
      }
      const identity = full
        ? { account: full, ident: full, canonical: null }
        : await resolveIdentity(sk, input);
      if (!identity) {
        set.status = 400;
        return { success: false, error: "Send an identifier or an id" };
      }
      return { success: true, ...(await eraseAccount(sk, identity)) };
    },
    {
      body: t.Object({
        identifier: t.Optional(t.String({ maxLength: 320 })),
        id: t.Optional(t.String({ maxLength: 256 })),
        account: t.Optional(t.String({ maxLength: 16 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Erase an account",
        description:
          "Deletes everything Cap holds about an account: its counters, profile, known networks, review decision, list entries and account events. Use it for erasure requests.",
      },
    },
  )
  .get(
    "/settings/analytics",
    async () => ({
      settings: getPublicSettings(),
      status: await storageStatus(),
    }),
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/analytics",
    async ({ body, set }) => {
      const res = await updateSettings(body);
      if (!res.success) set.status = 400;
      return res;
    },
    {
      body: settingsSchemas.analytics,
      detail: { tags: ["Settings"] },
    },
  );
