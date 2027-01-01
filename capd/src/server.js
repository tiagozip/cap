import { createHash, randomBytes } from "node:crypto";
import { Elysia, t } from "elysia";
import { db } from "#db";
import {
  checkIpList,
  deleteDB,
  downloadDB,
  freshenIpLists,
  getDownloadProgress,
  getStatus as getIPDBStatus,
  IP_LIST_URLS,
  ipdbUnsupported,
} from "#ipdb";
import { runtime, runtimeVersion } from "#platform";
import {
  ACCOUNT_BOUNDS,
  ALIAS_WINDOW,
  accountConfig,
  EMAIL_ACTIONS,
  EMAIL_CLASSES,
  SENSITIVE_EVENTS,
} from "./account/policy.js";
import {
  describeProject,
  fillEmptyProject,
  filledInto,
  isEmptyProject,
  leaveOnDelete,
  listProjects,
  moveKey,
  projectExists,
  setProjectAccount,
} from "./account/projects.js";
import { keysOf, projectConfig, scopeOf, storeOf } from "./account/scope.js";
import { agentAllowed } from "./agent-access.js";
import {
  assetStatus,
  latestVersions,
  manualWidget,
  refreshAssets,
  saveAssetSettings,
} from "./assets.js";
import { keepLogsFor, record, recordSignIn, resolveActor } from "./audit.js";
import { authBeforeHandle } from "./auth.js";
import { invalidateKeyCache, resolveProtocol } from "./cap.js";
import {
  legacyGeoStats,
  legacyKeyStats,
  solvesByKey,
} from "./events/analytics.js";
import { sourceOf } from "./events/context.js";
import { getStore } from "./events/index.js";
import { siteActivity } from "./events/site-activity.js";
import { isFlag } from "./flags.js";
import { gateCountDays, gateCountsKey } from "./gate-events.js";
import { scopeGuard } from "./guards.js";
import { readJson } from "./oauth-tokens.js";
import { reachesKeys } from "./people/access.js";
import { hasUserMethods, signInSettings } from "./people/sign-in-settings.js";
import { apiKeysOf, getPerson, listPeople } from "./people/store.js";
import { LEVELS, levelConfig } from "./policy/levels.js";
import { startListMigration } from "./policy/list-migration.js";
import {
  addItems,
  ensureKeyBlocklist,
  getList,
  keyBlocklistId,
  legacyEntry,
  refreshDisposableList,
  removeItems,
} from "./policy/lists.js";
import { deleteRevisions } from "./policy/revisions.js";
import { ensureBlocklistRule, invalidateRules } from "./policy/rules.js";
import {
  cleanAgentActions,
  cleanBypass,
  cleanIgnore,
  cleanSignalActions,
  DETECTION_ACTIONS,
} from "./policy/signals.js";
import {
  DEFAULT_PROXY_HEADER,
  headerMatches,
  PROXY_MODES,
  proxyAuthSettings,
  rotateProxySecret,
  saveProxyAuth,
  signsPeopleIn,
  validProxyHeader,
} from "./proxy-auth.js";
import { openSecret, sealSecret } from "./secret-box.js";
import { hashSecret, isCurrentHash } from "./secret-hash.js";
import { getServerSettings, saveServerSettings } from "./server-settings.js";
import {
  invalidateCorsCache,
  LOGIN_BACKGROUND_MAX_BYTES,
  loadLoginBackground,
  loginBackgroundImageKey,
  saveLoginBackground,
  setCorsDefault,
  setFiltering,
  setHeaders,
  setRatelimit,
  sniffImageType,
} from "./settings-cache.js";
import { headerName, settingsSchemas } from "./settings-schemas.js";
import {
  createShare,
  deleteSharesForKey,
  listShares,
  revokeShare,
} from "./share.js";
import { strictActive } from "./strict.js";
import {
  sendUpdateCheck,
  setUpdateCheck,
  updateCheckStatus,
  updateNotices,
} from "./update-check.js";

const keyDefaults = {
  difficulty: 4,
  challengeCount: 80,
  saltSize: 32,
  instrumentation: true,
  obfuscationLevel: 5,
  blockAutomatedBrowsers: false,
  obviousBots: null,
  detectAutomatedInteractions: false,
  blockAutomatedInteractions: false,
  behavior: "off",
  blockAgents: "off",
  allowVerifiedAgents: false,
  protocol: "hashwx",
  hashwxDifficulty: 1_000_000,
  sha256Fallback: false,
  bypass: [],
  harder: [],
  ignore: [],
  signalActions: {},
  agentActions: {},
  behaviorThreshold: null,
  behaviorStrict: false,
  requireInteraction: false,
};

const obviousBotsSchema = t.Optional(
  t.Union([...DETECTION_ACTIONS.map((a) => t.Literal(a)), t.Null()]),
);

export async function deleteKey(sk, { keepProject = false } = {}) {
  const left = await leaveOnDelete(sk, { keepProject });
  if (left?.status) return left;
  await Promise.all([
    db.del(`key:${sk}`),
    db.del(`metrics:verified:${sk}`),
    db.del(`metrics:failed:${sk}`),
    db.del(`metrics:ratelimited:${sk}`),
    db.del(`metrics:latency_sum:${sk}`),
    db.del(`metrics:latency_count:${sk}`),
    db.del(`metrics:country:${sk}`),
    db.del(`metrics:asn:${sk}`),
    db.del(`metrics:platform:${sk}`),
    db.del(`metrics:os:${sk}`),
    db.del(`blocked:${sk}`),
    db.send(
      "DEL",
      gateCountDays(0, Date.now() + 86_400_000).map((day) =>
        gateCountsKey(sk, day),
      ),
    ),
    db.del(`rules:${sk}`),
    deleteRevisions(sk),
    db.del(`audit:key:${sk}`),
    db.del(`webhooks:${sk}`),
    db.srem("keys", sk),
    deleteSharesForKey(sk),
    getStore()?.deleteSite(sk),
  ]);
  invalidateRules();
  invalidateKeyCache(sk);
  return left?.emptyProject ? { emptyProject: left.emptyProject } : null;
}

export const accountSchema = t.Object({
  enabled: t.Optional(t.Boolean()),
  mode: t.Optional(t.Union([t.Literal("observe"), t.Literal("enforce")])),
  maxFactor: t.Optional(t.Number({ minimum: 1, maximum: 10 })),
  sitePressure: t.Optional(t.Boolean()),
  ...Object.fromEntries(
    Object.entries(ACCOUNT_BOUNDS)
      .filter(([k]) => k !== "maxFactor")
      .map(([k, [minimum, maximum]]) => [
        k,
        t.Optional(t.Integer({ minimum, maximum })),
      ]),
  ),
  sensitiveEvents: t.Optional(
    t.Array(t.Union(SENSITIVE_EVENTS.map((e) => t.Literal(e))), {
      maxItems: SENSITIVE_EVENTS.length,
      uniqueItems: true,
    }),
  ),
  networkProof: t.Optional(t.Boolean()),
  mailProof: t.Optional(t.Boolean()),
  challengeWhenSlow: t.Optional(t.Boolean()),
  refusePaidNumbers: t.Optional(t.Boolean()),
  email: t.Optional(
    t.Object({
      ...Object.fromEntries(
        EMAIL_CLASSES.map((k) => [
          k,
          t.Optional(t.Union(EMAIL_ACTIONS.map((a) => t.Literal(a)))),
        ]),
      ),
      allowDomains: t.Optional(
        t.Array(t.String({ maxLength: 253 }), { maxItems: 200 }),
      ),
      blockDomains: t.Optional(
        t.Array(t.String({ maxLength: 253 }), { maxItems: 200 }),
      ),
      aliasWindow: t.Optional(
        t.String({
          pattern: ALIAS_WINDOW.source,
          description: "Hours or days up to 30 days, such as 12h or 7d",
        }),
      ),
      onLogin: t.Optional(t.Boolean()),
    }),
  ),
});

export const mergeAccount = (current = {}, patch = {}) => ({
  ...current,
  ...patch,
  ...((current.email || patch.email) && {
    email: { ...current.email, ...patch.email },
  }),
});

export const server = new Elysia({
  prefix: "/server",
  detail: {
    security: [
      {
        apiKey: [],
      },
    ],
  },
})
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .get(
    "/keys",
    async ({ scope }) => {
      const siteKeys = (await db.smembers("keys")).filter(
        (sk) => !scope?.siteKeys || scope.siteKeys.includes(sk),
      );
      const describe = Promise.all(
        siteKeys.map(async (sk) => {
          const fields = await db.hmget(`key:${sk}`, [
            "name",
            "config",
            "created",
            "secretHash",
            "gateSeen",
          ]);
          return {
            siteKey: sk,
            name: fields[0],
            created: Number(fields[2]),
            secretOutdated: !!fields[3] && !isCurrentHash(fields[3]),
            gateSeen: Number(fields[4]) || 0,
            accounts: accountConfig(
              await projectConfig(sk, JSON.parse(fields[1] || "{}")),
            ).enabled,
          };
        }),
      );
      const [keys, counts, grouped] = await Promise.all([
        describe,
        solvesByKey(siteKeys),
        listProjects(scope?.siteKeys),
      ]);
      keys.sort((a, b) => b.created - a.created);
      const projects = new Map(
        grouped.flatMap((p) => p.keys.map((k) => [k.siteKey, p])),
      );
      return keys.map((key) => {
        const { current = 0, previous = 0 } = counts[key.siteKey] ?? {};
        const change =
          previous > 0
            ? ((current - previous) / previous) * 100
            : current > 0
              ? 100
              : 0;
        return {
          siteKey: key.siteKey,
          name: key.name,
          created: key.created,
          ...(key.secretOutdated && { secretOutdated: true }),
          ...(key.gateSeen && { gate: true, gateSeen: key.gateSeen }),
          project: projects.get(key.siteKey),
          accounts: key.accounts,
          solvesLast24h: current,
          solvesPrevious24h: previous,
          difference: {
            value: change.toFixed(2),
            direction:
              current > previous ? "up" : current < previous ? "down" : "",
          },
        };
      });
    },
    {
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .get(
    "/keys/activity",
    async ({ scope }) =>
      siteActivity(
        (await db.smembers("keys")).filter(
          (sk) => !scope?.siteKeys || scope.siteKeys.includes(sk),
        ),
      ),
    {
      detail: {
        tags: ["Keys"],
        summary: "Recent activity of every key",
        description:
          "For each key, its solves in the last 24 hours. status is quiet when solves stopped at a time the key normally has some, and down when they are at most half of its usual day and below each of the last 14 days.",
      },
    },
  )
  .post(
    "/keys",
    async ({ body, set }) => {
      const emptyProject = await isEmptyProject(body?.project);
      const project = emptyProject
        ? body.project
        : (await filledInto(body?.project)) || body?.project;
      if (project && !emptyProject && !(await projectExists(project))) {
        set.status = 404;
        return { success: false, error: "Project not found" };
      }
      const siteKey = randomBytes(5).toString("hex");
      const secretKey = `sk-${randomBytes(32)
        .toString("base64")
        .replace(/\+/g, "")
        .replace(/\//g, "")
        .replace(/=+$/, "")}`;
      const jwtSecret = randomBytes(32).toString("base64url");
      const sealed = sealSecret(siteKey, secretKey);

      const config = {
        ...keyDefaults,
        ...levelConfig(body),
      };

      if (
        body?.corsOrigins &&
        Array.isArray(body.corsOrigins) &&
        body.corsOrigins.length
      ) {
        config.corsOrigins = body.corsOrigins;
      }

      await db.hmset(`key:${siteKey}`, [
        "name",
        body?.name || siteKey,
        "secretHash",
        hashSecret(secretKey),
        ...(sealed ? ["secretEnc", sealed] : []),
        "jwtSecret",
        jwtSecret,
        "config",
        JSON.stringify(config),
        "created",
        String(Date.now()),
      ]);
      await db.sadd("keys", siteKey);
      const pid = emptyProject
        ? await fillEmptyProject(project, siteKey)
        : project;
      if (project && !emptyProject)
        await moveKey(project, siteKey, { fresh: true });
      await startListMigration();

      return {
        siteKey,
        secretKey,
        ...(pid && { project: await describeProject(pid) }),
      };
    },
    {
      body: t.Object({
        name: t.Optional(t.String()),
        level: t.Union(
          Object.keys(LEVELS).map((l) => t.Literal(l)),
          {
            description:
              "The protection level. Ask the person you're setting this up for which one they want. relaxed flags bots and blocks nothing, balanced blocks obvious bots such as Puppeteer and Selenium and flags the rest, and strict blocks every bot Cap detects and has a puzzle three times as long as balanced. Any other setting you send overrides the level's.",
          },
        ),
        project: t.Optional(t.String({ maxLength: 64 })),
        instrumentation: t.Optional(t.Boolean()),
        blockAutomatedBrowsers: t.Optional(t.Boolean()),
        obviousBots: obviousBotsSchema,
        detectAutomatedInteractions: t.Optional(t.Boolean()),
        blockAutomatedInteractions: t.Optional(t.Boolean()),
        behavior: t.Optional(
          t.Union([t.Literal("off"), t.Literal("report"), t.Literal("block")]),
        ),
        blockAgents: t.Optional(
          t.Union([
            t.Literal("off"),
            t.Literal("identified"),
            t.Literal("all"),
          ]),
        ),
        allowVerifiedAgents: t.Optional(t.Boolean()),
        corsOrigins: t.Optional(t.Array(t.String())),
        protocol: t.Optional(
          t.Union([t.Literal("sha256-pow"), t.Literal("hashwx")]),
        ),
        hashwxDifficulty: t.Optional(
          t.Number({ minimum: 50000, maximum: 22500000 }),
        ),
        sha256Fallback: t.Optional(t.Boolean()),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .get(
    "/keys/:siteKey",
    async ({ params, query, set, scope, access }) => {
      const sk = params.siteKey;
      const keyFields = await db.hmget(`key:${sk}`, [
        "name",
        "config",
        "created",
        "secretHash",
        "strictUntil",
      ]);

      if (!keyFields[0]) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }

      const pid = await scopeOf(sk);
      const allowed = scope?.siteKeys;
      const partial =
        allowed && (await keysOf(pid)).some((k) => !allowed.includes(k));
      const [project, config, stats] = await Promise.all([
        describeProject(pid, partial && allowed),
        projectConfig(sk, JSON.parse(keyFields[1])),
        query.stats === false
          ? null
          : legacyKeyStats(sk, query.chartDuration || "today"),
      ]);
      if (partial || (access && !access.accounts)) delete config.account;

      return {
        key: {
          siteKey: sk,
          name: keyFields[0],
          created: Number(keyFields[2]),
          config,
          project,
          ...(keyFields[3] &&
            !isCurrentHash(keyFields[3]) && { secretOutdated: true }),
          ...(strictActive(keyFields[4]) && {
            strictUntil: Number(keyFields[4]),
          }),
        },
        ...stats,
      };
    },
    {
      params: t.Object({
        siteKey: t.String(),
      }),
      query: t.Object({
        chartDuration: t.Optional(
          t.Union([
            t.Literal("today"),
            t.Literal("yesterday"),
            t.Literal("last7days"),
            t.Literal("last28days"),
            t.Literal("last91days"),
            t.Literal("alltime"),
          ]),
        ),
        stats: t.Optional(
          t.BooleanString({
            description: "false leaves out stats, prevStats and chartData",
          }),
        ),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .put(
    "/keys/:siteKey/strict",
    async ({ params, body, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`))) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }
      const strictUntil = Date.now() + body.hours * 3_600_000;
      await db.hmset(`key:${params.siteKey}`, [
        "strictUntil",
        String(strictUntil),
      ]);
      invalidateKeyCache(params.siteKey);
      return { success: true, strictUntil };
    },
    {
      body: t.Object({ hours: t.Integer({ minimum: 1, maximum: 87_600 }) }),
      detail: {
        tags: ["Keys"],
        summary: "Use Strict for a while",
        description:
          "Runs a key with the Strict default for the hours you pick, without changing its saved settings. They apply again when the time is up.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/strict",
    async ({ params, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`))) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }
      await db.hdel(`key:${params.siteKey}`, "strictUntil");
      invalidateKeyCache(params.siteKey);
      return { success: true };
    },
    {
      detail: {
        tags: ["Keys"],
        summary: "End temporary Strict",
        description: "Goes back to the key's saved settings right away.",
      },
    },
  )
  .put(
    "/keys/:siteKey/config",
    async ({ params, body, set, scope }) => {
      const [configStr, currentName] = await db.hmget(`key:${params.siteKey}`, [
        "config",
        "name",
      ]);

      if (!configStr) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }

      const existingConfig = JSON.parse(configStr);
      const pid = await scopeOf(params.siteKey);
      const shared = (await storeOf(pid)) !== params.siteKey;
      if (
        (shared || body.account !== undefined) &&
        scope?.siteKeys &&
        !(await keysOf(pid)).every((k) => scope.siteKeys.includes(k))
      ) {
        set.status = 403;
        return {
          success: false,
          error: "Forbidden. This needs access to every key in this project.",
        };
      }
      const {
        name,
        difficulty,
        challengeCount,
        instrumentation,
        obfuscationLevel,
        blockAutomatedBrowsers,
        obviousBots,
        detectAutomatedInteractions,
        blockAutomatedInteractions,
        behavior,
        blockAgents,
        allowVerifiedAgents,
        ratelimitMax,
        ratelimitDuration,
        corsOrigins,
        blockNonBrowserUA,
        requiredHeaders,
        protocol,
        hashwxDifficulty,
        sha256Fallback,
        bypass,
        harder,
        ignore,
        signalActions,
        agentActions,
        behaviorThreshold,
        behaviorStrict,
        requireInteraction,
        account,
      } = body;

      const config = {
        ...keyDefaults,
        ...existingConfig,
        name: name ?? existingConfig.name,
        difficulty: difficulty ?? existingConfig.difficulty,
        challengeCount: challengeCount ?? existingConfig.challengeCount,
        saltSize: 32,
        instrumentation:
          instrumentation ?? existingConfig.instrumentation ?? true,
        obfuscationLevel:
          obfuscationLevel ?? existingConfig.obfuscationLevel ?? 3,
        blockAutomatedBrowsers:
          blockAutomatedBrowsers ??
          existingConfig.blockAutomatedBrowsers ??
          false,
        obviousBots:
          obviousBots !== undefined
            ? obviousBots
            : (existingConfig.obviousBots ?? null),
        detectAutomatedInteractions:
          detectAutomatedInteractions ??
          existingConfig.detectAutomatedInteractions ??
          false,
        blockAutomatedInteractions:
          blockAutomatedInteractions ??
          existingConfig.blockAutomatedInteractions ??
          false,
        behavior: behavior ?? existingConfig.behavior ?? "off",
        blockAgents: blockAgents ?? existingConfig.blockAgents ?? "off",
        allowVerifiedAgents:
          allowVerifiedAgents ?? existingConfig.allowVerifiedAgents ?? false,
        ratelimitMax:
          ratelimitMax !== undefined
            ? ratelimitMax
            : (existingConfig.ratelimitMax ?? null),
        ratelimitDuration:
          ratelimitDuration !== undefined
            ? ratelimitDuration
            : (existingConfig.ratelimitDuration ?? null),
        corsOrigins:
          corsOrigins !== undefined
            ? corsOrigins
            : (existingConfig.corsOrigins ?? null),
        blockNonBrowserUA:
          blockNonBrowserUA !== undefined
            ? blockNonBrowserUA
            : (existingConfig.blockNonBrowserUA ?? null),
        requiredHeaders:
          requiredHeaders !== undefined
            ? requiredHeaders
            : (existingConfig.requiredHeaders ?? null),
        protocol: protocol ?? resolveProtocol(existingConfig),
        hashwxDifficulty:
          hashwxDifficulty ??
          existingConfig.hashwxDifficulty ??
          keyDefaults.hashwxDifficulty,
        sha256Fallback:
          sha256Fallback ?? existingConfig.sha256Fallback ?? false,
        bypass:
          bypass !== undefined
            ? cleanBypass(bypass)
            : (existingConfig.bypass ?? []),
        harder:
          harder !== undefined
            ? cleanBypass(harder)
            : (existingConfig.harder ?? []),
        ignore:
          ignore !== undefined
            ? cleanIgnore(ignore)
            : (existingConfig.ignore ?? []),
        signalActions:
          signalActions !== undefined
            ? cleanSignalActions(signalActions)
            : (existingConfig.signalActions ?? {}),
        agentActions:
          agentActions !== undefined
            ? cleanAgentActions(agentActions)
            : (existingConfig.agentActions ?? {}),
        behaviorThreshold:
          behaviorThreshold !== undefined
            ? behaviorThreshold
            : (existingConfig.behaviorThreshold ?? null),
        behaviorStrict:
          behaviorStrict ?? existingConfig.behaviorStrict ?? false,
        requireInteraction:
          requireInteraction ?? existingConfig.requireInteraction ?? false,
        account: shared
          ? undefined
          : account
            ? mergeAccount(existingConfig.account, account)
            : existingConfig.account,
      };

      if (shared && account) await setProjectAccount(pid, account);
      await db.hmset(`key:${params.siteKey}`, [
        "name",
        config.name || currentName,
        "config",
        JSON.stringify(config),
      ]);

      invalidateCorsCache(params.siteKey);
      invalidateKeyCache(params.siteKey);

      return { success: true };
    },
    {
      body: t.Object({
        name: t.Optional(t.String({ maxLength: 600 })),
        difficulty: t.Optional(t.Integer({ minimum: 1, maximum: 8 })),
        challengeCount: t.Optional(t.Integer({ minimum: 1, maximum: 500 })),
        instrumentation: t.Optional(t.Boolean()),
        obfuscationLevel: t.Optional(t.Number({ minimum: 1, maximum: 10 })),
        blockAutomatedBrowsers: t.Optional(t.Boolean()),
        obviousBots: obviousBotsSchema,
        detectAutomatedInteractions: t.Optional(t.Boolean()),
        blockAutomatedInteractions: t.Optional(t.Boolean()),
        behavior: t.Optional(
          t.Union([t.Literal("off"), t.Literal("report"), t.Literal("block")]),
        ),
        blockAgents: t.Optional(
          t.Union([
            t.Literal("off"),
            t.Literal("identified"),
            t.Literal("all"),
          ]),
        ),
        allowVerifiedAgents: t.Optional(t.Boolean()),
        ratelimitMax: t.Optional(
          t.Union([t.Number({ minimum: 1, maximum: 10000 }), t.Null()]),
        ),
        ratelimitDuration: t.Optional(
          t.Union([t.Number({ minimum: 1000, maximum: 3600000 }), t.Null()]),
        ),
        corsOrigins: t.Optional(t.Union([t.Array(t.String()), t.Null()])),
        blockNonBrowserUA: t.Optional(t.Union([t.Boolean(), t.Null()])),
        requiredHeaders: t.Optional(t.Union([t.Array(headerName), t.Null()])),
        protocol: t.Optional(
          t.Union([t.Literal("sha256-pow"), t.Literal("hashwx")]),
        ),
        hashwxDifficulty: t.Optional(
          t.Number({ minimum: 50000, maximum: 22500000 }),
        ),
        sha256Fallback: t.Optional(t.Boolean()),
        bypass: t.Optional(t.Array(t.String(), { maxItems: 8 })),
        harder: t.Optional(t.Array(t.String(), { maxItems: 8 })),
        ignore: t.Optional(t.Array(t.String(), { maxItems: 8 })),
        signalActions: t.Optional(t.Record(t.String(), t.String())),
        agentActions: t.Optional(t.Record(t.String(), t.String())),
        behaviorThreshold: t.Optional(
          t.Union([t.Number({ minimum: 0.1, maximum: 1 }), t.Null()]),
        ),
        behaviorStrict: t.Optional(t.Boolean()),
        requireInteraction: t.Optional(t.Boolean()),
        account: t.Optional(accountSchema),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .delete(
    "/keys/:siteKey",
    async ({ params, set }) => {
      const exists = await db.exists(`key:${params.siteKey}`);

      if (!exists) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }

      const done = await deleteKey(params.siteKey, { keepProject: true });
      if (done?.status) {
        set.status = done.status;
        return { success: false, error: done.error };
      }
      return {
        success: true,
        ...(done?.emptyProject && { project: done.emptyProject }),
      };
    },
    {
      params: t.Object({
        siteKey: t.String(),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .post(
    "/keys/:siteKey/rotate-secret",
    async ({ params, scope, set }) => {
      set.headers["cache-control"] = "no-store";
      if (!reachesKeys(scope) || scope?.readonly) {
        set.status = 403;
        return {
          success: false,
          error:
            "Only admin sessions and unscoped API keys with write access can reset secrets.",
        };
      }
      const exists = await db.exists(`key:${params.siteKey}`);

      if (!exists) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }

      const newSecretKey = `sk-${randomBytes(32)
        .toString("base64")
        .replace(/\+/g, "")
        .replace(/\//g, "")
        .replace(/=+$/, "")}`;

      const sealed = sealSecret(params.siteKey, newSecretKey);
      await db.hmset(`key:${params.siteKey}`, [
        "secretHash",
        hashSecret(newSecretKey),
        ...(sealed ? ["secretEnc", sealed] : []),
      ]);
      if (!sealed) await db.hdel(`key:${params.siteKey}`, "secretEnc");

      return {
        secretKey: newSecretKey,
      };
    },
    {
      params: t.Object({
        siteKey: t.String(),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .get(
    "/keys/:siteKey/secret",
    async ({ params, scope, set, actor, route, request, server: srv }) => {
      set.headers["cache-control"] = "no-store";
      if (!reachesKeys(scope) || scope?.readonly) {
        set.status = 403;
        return {
          success: false,
          error:
            "Only admin sessions and unscoped API keys with write access can reveal secrets.",
        };
      }
      const [secretHash, sealed] = await db.hmget(`key:${params.siteKey}`, [
        "secretHash",
        "secretEnc",
      ]);
      if (!secretHash) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }
      const secretKey = sealed ? openSecret(params.siteKey, sealed) : null;
      if (!secretKey) {
        set.status = 409;
        return {
          success: false,
          error:
            "Cap can't show this secret. Reset it to get one you can reveal.",
        };
      }
      await record({
        siteKey: params.siteKey,
        kind: "keys",
        summary: "revealed the secret key",
        actor: await resolveActor(actor),
        from: await sourceOf(request, srv),
        route,
      }).catch(() => {});
      return { secretKey };
    },
    {
      params: t.Object({ siteKey: t.String() }),
      detail: {
        tags: ["Keys"],
        description:
          "Returns the secret key. Needs an admin session or an unscoped API key that isn't read-only.",
      },
    },
  )
  .get(
    "/keys/:siteKey/geo-stats",
    async ({ params }) => {
      return legacyGeoStats(params.siteKey);
    },
    {
      params: t.Object({ siteKey: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .get(
    "/keys/:siteKey/shares",
    async ({ params, set, scope, access }) => {
      if (!(await db.exists(`key:${params.siteKey}`))) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }
      const shares = await listShares(params.siteKey);
      return scope?.readonly || access?.keys < 2
        ? shares.map((share) => ({ ...share, token: null }))
        : shares;
    },
    {
      params: t.Object({ siteKey: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .post(
    "/keys/:siteKey/shares",
    async ({ params, body, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`))) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }
      return createShare(params.siteKey, body);
    },
    {
      params: t.Object({ siteKey: t.String() }),
      body: t.Object({
        name: t.Optional(t.String({ maxLength: 64 })),
        expiresIn: t.Optional(t.Number({ minimum: 0, maximum: 315_360_000 })),
        indexed: t.Optional(t.Boolean()),
      }),
      detail: { tags: ["Keys"] },
    },
  )
  .delete(
    "/keys/:siteKey/shares/:id",
    async ({ params, set }) => {
      if (!(await revokeShare(params.siteKey, params.id))) {
        set.status = 404;
        return { success: false, error: "Share link not found" };
      }
      return { success: true };
    },
    {
      params: t.Object({ siteKey: t.String(), id: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .post(
    "/keys/:siteKey/block-ip",
    async ({ params, body, set, scope }) => {
      const sk = params.siteKey;
      if (scope?.siteKeys) {
        const covered = (await keysOf(await scopeOf(sk))).every((k) =>
          scope.siteKeys.includes(k),
        );
        if (!covered) {
          set.status = 403;
          return {
            success: false,
            error: "Forbidden. This needs access to every key in this project.",
          };
        }
      }
      const exists = await db.exists(`key:${sk}`);
      if (!exists) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }

      const value = body.ip || body.value;
      if (!value) {
        set.status = 400;
        return { success: false, error: "Missing value" };
      }
      if (
        !["ip", "cidr", "asn", "country", "device"].includes(body.type || "ip")
      ) {
        set.status = 400;
        return { success: false, error: "Invalid block type" };
      }
      const [kind, v] = legacyEntry(body.type || "ip", value);
      const pid = await scopeOf(sk);
      const listId = await ensureKeyBlocklist(pid);
      for (const key of await keysOf(pid))
        await ensureBlocklistRule(key, listId);
      const res = await addItems(listId, [
        { kind, value: v, ttl: body.duration || 0 },
      ]);
      if (!res.added) {
        set.status = 400;
        return { success: false, error: "Invalid value" };
      }

      return { success: true };
    },
    {
      params: t.Object({ siteKey: t.String() }),
      body: t.Object({
        ip: t.Optional(t.String()),
        value: t.Optional(t.String()),
        type: t.Optional(t.String()),
        duration: t.Optional(t.Number()),
      }),
      detail: {
        tags: ["Keys"],
        summary: "Block an IP, range, ASN, country or device",
        description:
          "Adds an entry to the block list of the key's project, so it applies to every key in the project. type is ip, cidr, asn, country or device, and a device is its 16 character device ID. duration is in seconds, and 0 or nothing blocks for good.",
      },
    },
  )
  .post(
    "/keys/:siteKey/unblock-ip",
    async ({ params, body, set, scope }) => {
      const sk = params.siteKey;
      if (scope?.siteKeys) {
        const covered = (await keysOf(await scopeOf(sk))).every((k) =>
          scope.siteKeys.includes(k),
        );
        if (!covered) {
          set.status = 403;
          return {
            success: false,
            error: "Forbidden. This needs access to every key in this project.",
          };
        }
      }
      const exists = await db.exists(`key:${sk}`);
      if (!exists) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }

      const value = body.ip || body.value;
      if (!value) {
        set.status = 400;
        return { success: false, error: "Missing value" };
      }
      const [kind, v] = legacyEntry(body.type || "ip", value);
      await removeItems(keyBlocklistId(await scopeOf(sk)), [
        { kind, value: v },
      ]);
      return { success: true };
    },
    {
      params: t.Object({ siteKey: t.String() }),
      body: t.Object({
        ip: t.Optional(t.String()),
        value: t.Optional(t.String()),
        type: t.Optional(t.String()),
      }),
      detail: {
        tags: ["Keys"],
        summary: "Unblock an IP, range, ASN, country or device",
        description:
          "Removes an entry from the block list of the key's project, for every key in the project.",
      },
    },
  )
  .get(
    "/keys/:siteKey/blocked-ips",
    async ({ params }) => {
      const list = await getList(keyBlocklistId(await scopeOf(params.siteKey)));
      const result = (list?.items ?? []).map((item) => ({
        ip: item.value,
        type: { org: "asn", visitor: "device" }[item.kind] ?? item.kind,
        permanent: !item.expires,
        expires: item.expires,
      }));
      return result;
    },
    {
      params: t.Object({ siteKey: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .get(
    "/settings/sessions",
    async ({ actor, person, scope }) => {
      const own =
        actor.person &&
        !person?.admin &&
        !agentAllowed(actor, scope, process.env.MCP_ADMIN_IDS)
          ? actor.person
          : null;
      const hashes = own
        ? await db.smembers(`person-sessions:${own}`)
        : await db.smembers("sessions");
      const sessions = [];
      const stale = [];

      const results = await Promise.all(
        hashes.map(async (hash) => {
          const [data, seen] = await Promise.all([
            db.get(`session:${hash}`),
            db.get(`session-seen:${hash}`),
          ]);
          return { hash, data, seen: Number(seen) || null };
        }),
      );

      for (const { hash, data, seen } of results) {
        if (data && /^[0-9a-f]{64}$/.test(hash)) {
          const parsed = JSON.parse(data);
          if (own && parsed.person !== own) continue;
          sessions.push({
            token: hash,
            ...parsed,
            seen: seen ?? parsed.created,
          });
        } else {
          stale.push(hash);
        }
      }

      if (stale.length > 0) {
        await Promise.all(
          stale.flatMap((h) => [
            db.srem("sessions", h),
            db.del(`session:${h}`),
            db.del(`session-seen:${h}`),
          ]),
        );
      }

      const people = new Map(
        (await listPeople()).map((p) => [p.id, p.name || p.email]),
      );
      return sessions.map((session) => ({
        token: session.token.slice(-14),
        current: session.token === actor.session,
        expires: new Date(session.expires).toISOString(),
        created: new Date(session.created).toISOString(),
        seen: session.seen ? new Date(session.seen).toISOString() : null,
        ua: session.ua || null,
        browser: session.browser || null,
        os: session.os || null,
        country: session.country || null,
        ...(session.ip && { ip: session.ip }),
        ...(session.person && {
          personId: session.person,
          person: people.get(session.person) ?? null,
        }),
        ...(session.method && { method: session.method }),
      }));
    },
    {
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .get(
    "/settings/apikeys",
    async ({ actor, person }) => {
      const ids =
        actor.person && !person?.admin
          ? await apiKeysOf(actor.person)
          : await db.smembers("apikeys");
      const used = ids.length ? await db.hmget("apikeys:used", ids) : [];
      const apikeys = await Promise.all(
        ids.map(async (id, i) => {
          const fields = await db.hmget(`apikey:${id}`, [
            "name",
            "created",
            "siteKeys",
            "readonly",
            "tokenHash",
            "projects",
            "grant",
            "app",
            "person",
          ]);
          return {
            id,
            name: fields[0],
            created: Number(fields[1]),
            lastUsed: used[i] == null ? undefined : Number(used[i]) || null,
            siteKeys: fields[2] ? JSON.parse(fields[2]) : null,
            readonly: fields[3] === "true",
            person: fields[8] ? await getPerson(fields[8]) : null,
            outdated: !!fields[4] && !isCurrentHash(fields[4]),
            projects: fields[5] ? JSON.parse(fields[5]) : null,
            app: fields[6]
              ? {
                  name: fields[7] || "An MCP app",
                  connected: !!(await db.exists(`oauth:grant:${fields[6]}`)),
                }
              : null,
          };
        }),
      );

      return apikeys
        .sort((a, b) => b.created - a.created)
        .map((key) => ({
          name: key.name,
          id: key.id,
          created: new Date(key.created).toISOString(),
          siteKeys: key.siteKeys,
          projects: key.projects,
          readonly: key.readonly,
          ...(key.lastUsed !== undefined && {
            lastUsed: key.lastUsed && new Date(key.lastUsed).toISOString(),
          }),
          ...(key.app && { app: key.app }),
          ...(key.person && { person: key.person.name || key.person.email }),
          ...(key.outdated && { outdated: true }),
        }));
    },
    {
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .post(
    "/settings/apikeys",
    async ({ body, set, scope, actor }) => {
      const grant = scope?.grant ?? actor?.grant;
      const siteKeys = [...new Set(body.siteKeys || [])];
      for (const sk of siteKeys) {
        if (!(await db.exists(`key:${sk}`))) {
          set.status = 400;
          return { success: false, error: `Unknown site key: ${sk}` };
        }
      }
      const projects = [...new Set(body.projects || [])];
      for (const pid of projects) {
        if (!(await projectExists(pid))) {
          set.status = 400;
          return { success: false, error: `Unknown project: ${pid}` };
        }
      }

      const id = randomBytes(16).toString("hex");
      const token = randomBytes(32)
        .toString("base64")
        .replace(/\+/g, "")
        .replace(/\//g, "")
        .replace(/=+$/, "");

      const name = body.name;

      await db.hmset(`apikey:${id}`, [
        "name",
        name,
        "tokenHash",
        hashSecret(token),
        "created",
        String(Date.now()),
        ...(siteKeys.length ? ["siteKeys", JSON.stringify(siteKeys)] : []),
        ...(projects.length ? ["projects", JSON.stringify(projects)] : []),
        ...(body.readonly ? ["readonly", "true"] : []),
        ...(actor?.person ? ["person", actor.person] : []),
        ...(grant
          ? [
              "grant",
              grant,
              "app",
              (await readJson(`oauth:grant:${grant}`))?.clientName ??
                actor?.app ??
                "",
            ]
          : []),
      ]);
      await db.hset("apikeys:used", id, "0");
      await db.sadd("apikeys", id);

      return {
        apiKey: `${id}_${token}`,
      };
    },
    {
      body: t.Object({
        name: t.String(),
        siteKeys: t.Optional(t.Array(t.String())),
        projects: t.Optional(t.Array(t.String(), { maxItems: 500 })),
        readonly: t.Optional(t.Boolean()),
      }),
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .delete(
    "/settings/apikeys/:id",
    async ({ params, set, actor, person }) => {
      const [exists, owner] = await db.hmget(`apikey:${params.id}`, [
        "name",
        "person",
      ]);

      if (
        exists == null ||
        (actor.person && !person?.admin && owner !== actor.person)
      ) {
        set.status = 404;
        return { success: false, error: "API key not found" };
      }

      await db.del(`apikey:${params.id}`);
      await db.srem("apikeys", params.id);
      await db.hdel("apikeys:used", params.id);

      return { success: true };
    },
    {
      params: t.Object({
        id: t.String(),
      }),
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .get(
    "/settings/headers",
    async () => {
      const raw = await db.get("settings:headers");
      if (!raw) return { ipHeader: "", countryHeader: "", asnHeader: "" };
      try {
        return JSON.parse(raw);
      } catch {
        return { ipHeader: "", countryHeader: "", asnHeader: "" };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/headers",
    async ({ body }) => {
      const newSettings = {
        ipHeader: body.ipHeader?.trim() || "",
        countryHeader: body.countryHeader?.trim() || "",
        asnHeader: body.asnHeader?.trim() || "",
      };
      await db.set("settings:headers", JSON.stringify(newSettings));
      setHeaders(newSettings);
      return { success: true };
    },
    {
      body: settingsSchemas.headers,
      detail: { tags: ["Settings"] },
    },
  )
  .get("/settings/server", () => getServerSettings(), {
    detail: { tags: ["Settings"] },
  })
  .put(
    "/settings/server",
    async ({ body, set }) => {
      if (body.eventMapUrl && !URL.canParse(body.eventMapUrl)) {
        set.status = 400;
        return { success: false, error: "Enter a valid map style address." };
      }
      const before = getServerSettings();
      const newIpLists = IP_LIST_URLS.filter(
        (field) => body[field] && body[field] !== before[field],
      );
      for (const field of newIpLists)
        try {
          await checkIpList(field, body[field]);
        } catch (e) {
          set.status = 400;
          return {
            success: false,
            error: `Couldn't download the list: ${e.message}.`,
            field,
          };
        }
      const settings = await saveServerSettings({
        ...body,
        ...(body.webBotAuthHosts && {
          webBotAuthHosts: [
            ...new Set(body.webBotAuthHosts.map((h) => h.trim().toLowerCase())),
          ].filter(Boolean),
        }),
      });
      const moved = settings.disposableUrl !== before.disposableUrl;
      if (moved && settings.disposableUrl) {
        const res = await refreshDisposableList().catch((e) => ({
          success: false,
          error: e.message,
        }));
        if (!res.success) {
          await saveServerSettings(before);
          set.status = 400;
          return {
            success: false,
            error: `Couldn't download the list: ${res.error}.`,
            field: "disposableUrl",
          };
        }
      } else if (
        settings.disposableUpdates &&
        (moved || !before.disposableUpdates)
      )
        refreshDisposableList().catch(() => {});
      if (
        ["ipListUpdates", "ipListHours", ...IP_LIST_URLS].some(
          (field) => settings[field] !== before[field],
        )
      )
        freshenIpLists();
      if (settings.auditDays !== before.auditDays) await keepLogsFor();
      return { success: true, settings };
    },
    { body: settingsSchemas.server, detail: { tags: ["Settings"] } },
  )
  .get(
    "/settings/proxy-auth",
    async ({ request }) => {
      const { mode, header, emailHeader, secretHash } =
        await proxyAuthSettings();
      return {
        mode,
        header,
        emailHeader,
        hasSecret: !!secretHash,
        requestPasses: headerMatches(request, header, secretHash),
      };
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/proxy-auth",
    async ({ body, request, scope, set, actor }) => {
      if (actor.type !== "dashboard" || scope) {
        set.status = 403;
        return {
          success: false,
          error: "Only admin sessions can change proxy sign-in.",
        };
      }
      const header = body.header?.trim() || DEFAULT_PROXY_HEADER;
      if (!validProxyHeader(header)) {
        set.status = 422;
        return {
          success: false,
          error:
            "Use a header name made of letters, digits and dashes that isn't a standard header, such as X-Cap-Proxy-Secret.",
        };
      }
      const { secretHash, ...saved } = await proxyAuthSettings();
      const emailHeader = (body.emailHeader ?? saved.emailHeader).trim();
      if (
        emailHeader &&
        (!validProxyHeader(emailHeader) ||
          emailHeader.toLowerCase() === header.toLowerCase())
      ) {
        set.status = 422;
        return {
          success: false,
          error:
            "Use an email header made of letters, digits and dashes, such as Remote-Email.",
        };
      }

      if (
        signsPeopleIn(body.mode) &&
        !emailHeader &&
        hasUserMethods(await signInSettings())
      ) {
        set.status = 422;
        return {
          success: false,
          error:
            "Enter the header your proxy sends the person's email in, such as Remote-Email.",
        };
      }
      if (body.mode !== "off" && !secretHash) {
        set.status = 409;
        return {
          success: false,
          error: "Generate a proxy secret before turning proxy sign-in on.",
        };
      }
      const needed = body.mode === "require" || body.mode === "guard";
      if (needed && !headerMatches(request, header, secretHash)) {
        set.status = 409;
        return {
          success: false,
          error: `This request didn't carry a valid ${header} header, so this would lock you out. Open the dashboard through your proxy, then try again.`,
        };
      }
      if (!signsPeopleIn(body.mode)) {
        const session = await readJson(`session:${actor.session}`);
        const settings = await signInSettings();
        if (
          settings.adminKey === "off" &&
          (!hasUserMethods(settings) || session?.method === "Sign-in proxy")
        ) {
          set.status = 409;
          return {
            success: false,
            error:
              "This would lock you out, because your proxy signed you in. Turn the admin key on, or sign in another way first.",
          };
        }
      }
      await saveProxyAuth({ mode: body.mode, header, emailHeader });
      return { success: true };
    },
    {
      body: t.Object({
        mode: t.Union(PROXY_MODES.map((m) => t.Literal(m))),
        header: t.Optional(t.String({ maxLength: 64 })),
        emailHeader: t.Optional(t.String({ maxLength: 64 })),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .post(
    "/settings/proxy-auth/secret",
    async ({ scope, set, actor }) => {
      if (actor.type !== "dashboard" || scope) {
        set.status = 403;
        return {
          success: false,
          error: "Only admin sessions can change proxy sign-in.",
        };
      }
      if (["guard", "require"].includes((await proxyAuthSettings()).mode)) {
        set.status = 409;
        return {
          success: false,
          error:
            "A new secret would lock everyone out, because every request has to come through your proxy. Turn that off, replace the secret, update your proxy, then turn it back on.",
        };
      }
      return { success: true, secret: await rotateProxySecret() };
    },
    { detail: { tags: ["Settings"] } },
  )
  .get(
    "/settings/ratelimit",
    async () => {
      const raw = await db.get("settings:ratelimit");
      if (!raw) return { max: 30, duration: 5000 };
      try {
        return JSON.parse(raw);
      } catch {
        return { max: 30, duration: 5000 };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/ratelimit",
    async ({ body }) => {
      const newSettings = {
        max: body.max ?? 30,
        duration: body.duration ?? 5000,
      };
      await db.set("settings:ratelimit", JSON.stringify(newSettings));
      setRatelimit(newSettings);
      return { success: true };
    },
    {
      body: settingsSchemas.ratelimit,
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/settings/cors",
    async () => {
      const raw = await db.get("settings:cors");
      if (!raw) return { origins: null };
      try {
        return JSON.parse(raw);
      } catch {
        return { origins: null };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/cors",
    async ({ body }) => {
      const newSettings = {
        origins: body.origins ?? null,
      };
      await db.set("settings:cors", JSON.stringify(newSettings));
      setCorsDefault(newSettings);
      invalidateCorsCache();
      return { success: true };
    },
    {
      body: settingsSchemas.cors,
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/settings/filtering",
    async () => {
      const raw = await db.get("settings:filtering");
      if (!raw) return { blockNonBrowserUA: false, requiredHeaders: [] };
      try {
        return JSON.parse(raw);
      } catch {
        return { blockNonBrowserUA: false, requiredHeaders: [] };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/filtering",
    async ({ body }) => {
      const newSettings = {
        blockNonBrowserUA: body.blockNonBrowserUA ?? false,
        requiredHeaders: body.requiredHeaders ?? [],
      };
      await db.set("settings:filtering", JSON.stringify(newSettings));
      setFiltering(newSettings);
      return { success: true };
    },
    {
      body: settingsSchemas.filtering,
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/settings/ipdb",
    async () => {
      return { ...getIPDBStatus(), progress: getDownloadProgress() };
    },
    { detail: { tags: ["Settings"] } },
  )
  .post(
    "/settings/ipdb/download",
    async ({ body, set }) => {
      if (ipdbUnsupported) {
        set.status = 400;
        return { success: false, error: ipdbUnsupported };
      }
      const progress = getDownloadProgress();
      if (progress.active) {
        set.status = 409;
        return { success: false, error: "Download already in progress" };
      }
      const mode = body.mode;
      if (!["dbip", "maxmind", "ipinfo"].includes(mode)) {
        set.status = 400;
        return { success: false, error: "Invalid mode" };
      }
      if (mode === "maxmind" && (!body.maxmindAccountId || !body.maxmindKey)) {
        set.status = 400;
        return {
          success: false,
          error: "MaxMind account ID and license key required",
        };
      }
      if (mode === "ipinfo" && !body.ipinfoToken) {
        set.status = 400;
        return { success: false, error: "IPInfo token required" };
      }
      downloadDB(mode, {
        maxmindAccountId: body.maxmindAccountId,
        maxmindKey: body.maxmindKey,
        ipinfoToken: body.ipinfoToken,
        cities: !!body.cities,
      }).catch((e) => {
        console.error("[cap] IP DB download failed:", e.message);
      });
      return { success: true };
    },
    {
      body: t.Object({
        mode: t.String(),
        maxmindAccountId: t.Optional(t.String()),
        maxmindKey: t.Optional(t.String()),
        ipinfoToken: t.Optional(t.String()),
        cities: t.Optional(t.Boolean()),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .get("/settings/ipdb/progress", () => getDownloadProgress(), {
    detail: { tags: ["Settings"] },
  })
  .delete(
    "/settings/ipdb",
    async ({ set }) => {
      if (ipdbUnsupported) {
        set.status = 400;
        return { success: false, error: ipdbUnsupported };
      }
      await deleteDB();
      return { success: true };
    },
    { detail: { tags: ["Settings"] } },
  )
  .get("/settings/assets", () => assetStatus(), {
    detail: { tags: ["Settings"] },
  })
  .put(
    "/settings/assets",
    async ({ body, set }) => {
      const r = await saveAssetSettings(body);
      if (r.error) {
        set.status = 400;
        return { success: false, error: r.error };
      }
      return { success: true, status: await assetStatus() };
    },
    {
      body: settingsSchemas.assets,
      detail: { tags: ["Settings"] },
    },
  )
  .post(
    "/settings/assets/refresh",
    async () => {
      await refreshAssets({ force: true });
      return { success: true, status: await assetStatus() };
    },
    { detail: { tags: ["Settings"] } },
  )
  .get(
    "/settings/assets/latest",
    async ({ set }) => {
      try {
        return { success: true, ...(await latestVersions()) };
      } catch (e) {
        set.status = 502;
        return {
          success: false,
          error: `Couldn't check for new versions: ${e.message}`,
        };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .get(
    "/settings/updates",
    async () => ({ ...(await updateNotices()), widget: manualWidget() }),
    { detail: { tags: ["Settings"] } },
  )
  .get(
    "/settings/update-check",
    ({ query }) => updateCheckStatus({ impact: query.impact === "1" }),
    {
      query: t.Object({
        impact: t.Optional(
          t.String({
            description:
              "1 adds the sites, signed-in users, logins and solves of the last 30 days.",
          }),
        ),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .put(
    "/settings/update-check",
    async ({ body, actor }) => {
      await setUpdateCheck(body, actor && (await resolveActor(actor)));
      if (body.enabled) sendUpdateCheck().catch(() => {});
      return { success: true, ...(await updateCheckStatus()) };
    },
    {
      body: settingsSchemas.updateCheck,
      detail: { tags: ["Settings"] },
    },
  )
  .get("/settings/login-background", () => loadLoginBackground(), {
    detail: { tags: ["Settings"] },
  })
  .put(
    "/settings/login-background",
    async ({ body, set }) => {
      const current = await loadLoginBackground();
      const color = body.color?.toLowerCase() ?? current.color;
      if (body.mode === "color" && !/^#[0-9a-f]{6}$/.test(color ?? "")) {
        set.status = 400;
        return { success: false, error: "Pick a color like #1d3b5a." };
      }
      const flag = body.flag ?? current.flag;
      if (body.mode === "flag" && !isFlag(flag)) {
        set.status = 400;
        return { success: false, error: "Pick one of the pride flags." };
      }
      if (body.mode === "image" && !current.image) {
        set.status = 400;
        return { success: false, error: "Upload an image first." };
      }
      const next = await saveLoginBackground({
        ...current,
        mode: body.mode,
        color: /^#[0-9a-f]{6}$/.test(color ?? "") ? color : current.color,
        flag: isFlag(flag) ? flag : current.flag,
        image:
          current.image && body.focus
            ? { ...current.image, focus: body.focus }
            : current.image,
      });
      return { success: true, ...next };
    },
    {
      body: t.Object({
        mode: t.Union([
          t.Literal("default"),
          t.Literal("color"),
          t.Literal("image"),
          t.Literal("flag"),
        ]),
        color: t.Optional(t.String({ maxLength: 7 })),
        flag: t.Optional(
          t.String({
            maxLength: 40,
            description:
              "Which pride flag to show, such as rainbow, progress, transgender or bisexual.",
          }),
        ),
        focus: t.Optional(
          t.Tuple([
            t.Integer({ minimum: 0, maximum: 100 }),
            t.Integer({ minimum: 0, maximum: 100 }),
          ]),
        ),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .put(
    "/settings/login-background/image",
    async ({ body, set }) => {
      const data = body.data.replace(/^data:[\w/+.-]+;base64,/, "");
      if (data.length > Math.ceil(LOGIN_BACKGROUND_MAX_BYTES / 3) * 4) {
        set.status = 413;
        return { success: false, error: "Use an image under 750 KB." };
      }
      if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
        set.status = 400;
        return { success: false, error: "That file couldn't be read." };
      }
      const bytes = Buffer.from(data, "base64");
      const type = sniffImageType(bytes);
      if (!type) {
        set.status = 415;
        return { success: false, error: "Use a JPEG, PNG or WebP image." };
      }
      const etag = createHash("sha256")
        .update(bytes)
        .digest("hex")
        .slice(0, 20);
      await db.set(loginBackgroundImageKey(etag), bytes);
      const current = await loadLoginBackground();
      const next = await saveLoginBackground({
        ...current,
        mode: "image",
        image: {
          type,
          size: bytes.length,
          etag,
          updated: Date.now(),
          focus: [50, 50],
        },
      });
      if (current.image && current.image.etag !== etag)
        await db.del(loginBackgroundImageKey(current.image.etag));
      return { success: true, ...next };
    },
    {
      body: t.Object({ data: t.String() }),
      detail: { tags: ["Settings"] },
    },
  )
  .delete(
    "/settings/login-background/image",
    async ({ query }) => {
      const current = await loadLoginBackground();
      if (query.etag && current.image?.etag !== query.etag)
        return { success: true, ...current };
      const next = await saveLoginBackground({
        ...current,
        mode: current.mode === "image" ? "default" : current.mode,
        image: null,
      });
      if (current.image)
        await db.del(loginBackgroundImageKey(current.image.etag));
      return { success: true, ...next };
    },
    {
      query: t.Object({ etag: t.Optional(t.String({ maxLength: 64 })) }),
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/about",
    async () => {
      const pkg = await import("../package.json", { assert: { type: "json" } });

      return {
        bun: runtimeVersion(),
        runtime,
        ver: pkg.default.version,
      };
    },
    {},
  )
  .post(
    "/logout",
    async ({
      body,
      set,
      cookie,
      actor,
      person,
      scope,
      request,
      server: srv,
    }) => {
      const delegated = agentAllowed(
        actor,
        scope,
        process.env.MCP_ADMIN_IDS,
        true,
      );
      if (
        actor.type !== "dashboard" &&
        (!delegated || !/^[0-9a-f]{14}$/.test(body?.session ?? ""))
      ) {
        set.status = 400;
        return {
          success: false,
          error:
            "Use a dashboard session or an authorized connection with a session ID.",
        };
      }
      const hash = actor.session;
      const ownOnly =
        body?.own || (actor.person && !person?.admin && !delegated);
      let session = hash;

      if (body?.session) {
        if (body.session.length < 10) {
          return { success: false, error: "Session code too short" };
        }

        if (body.own && !actor.person) {
          set.status = 403;
          return { success: false, error: "Sign in with your own account." };
        }
        const allHashes = ownOnly
          ? await db.smembers(`person-sessions:${actor.person}`)
          : await db.smembers("sessions");
        const match = allHashes.find((h) => h.endsWith(body.session));

        if (!match) {
          set.status = 404;
          return { success: false, error: "Session not found" };
        }

        session = match;
      }
      const ended = (await readJson(`session:${session}`)) ?? {};
      const { person: whose } = ended;
      if (body?.session && ownOnly && whose !== actor.person) {
        set.status = 404;
        return { success: false, error: "Session not found" };
      }
      const [by, owner, from] = await Promise.all([
        resolveActor(actor),
        whose && whose !== actor.person ? getPerson(whose) : null,
        sourceOf(request, srv),
      ]);
      const where = [ended.browser, ended.os].filter(Boolean).join(" on ");
      if (session === hash) cookie.cap_session.remove();
      await db.del(`session:${session}`);
      await db.srem("sessions", session);
      if (whose) await db.srem(`person-sessions:${whose}`, session);
      await db.del(`session-seen:${session}`);
      await recordSignIn({
        summary:
          session === hash
            ? "signed out"
            : `signed out ${owner ? owner.name || owner.email : whose ? "their own session" : "an admin key session"}${where ? ` on ${where}` : ""}`,
        actor: actor.person || !by.via ? by : { ...by, name: by.via },
        from,
      });

      return { success: true };
    },
    {
      body: t.Optional(
        t.Object({
          session: t.Optional(t.String()),
          own: t.Optional(t.Boolean()),
        }),
      ),
      detail: {
        tags: ["Settings"],
      },
    },
  );
