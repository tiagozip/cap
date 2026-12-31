import { createHash, randomBytes } from "node:crypto";
import {
  generateChallenge as coreGenerateChallenge,
  validateChallenge as coreValidateChallenge,
} from "capjs-core";
import { Elysia } from "elysia";
import { db, incrWithTtl } from "#db";
import { runtime } from "#platform";
import { accountHash } from "./account/identity.js";
import { accountConfig, sitePressureFactor } from "./account/policy.js";
import { networkPressure } from "./account/reputation.js";
import { accountsSupported } from "./account/routes.js";
import { projectConfig, scopeOf } from "./account/scope.js";
import { siteStats } from "./account/store.js";
import { reportError } from "./error-reports.js";
import { requestContext } from "./events/context.js";
import { contextFields, keepsEvents, recordEvent } from "./events/index.js";
import { ipKinds } from "./ipintel.js";
import {
  behaviorPolicy,
  defersBlocks,
  instrumentationPolicy,
  judgeSolve,
  noteSolve,
  requestRefusal,
} from "./policy/decide.js";
import { askerMark, handoffFlags } from "./policy/handoff.js";
import { evaluateRules, getRules } from "./policy/rules.js";
import {
  agentIgnored,
  asksAfterSolve,
  HARDER_FACTOR,
} from "./policy/signals.js";
import { SPLIT_SIGNALS } from "./policy/split-signals.js";
import { cleanZone } from "./policy/timezone.js";
import valkeyRateLimit from "./ratelimit.js";
import { getServerSettings } from "./server-settings.js";
import { getFiltering, getRatelimit } from "./settings-cache.js";
import { strictActive, strictConfig } from "./strict.js";

const quick = (promise, ms = 50) => {
  let timer;
  return Promise.race([
    promise.catch(() => null),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

const DEFAULT_HASHWX_D = 1_000_000;
const MIN_HASHWX_D = 50_000;
const MAX_HASHWX_D = 22_500_000;
const HARDER_HASHWX_D = 5_000_000;

export function resolveProtocol(keyConfig) {
  const proto = keyConfig?.protocol;
  if (proto === "hashwx" || proto === "sha256-pow") return proto;
  return proto === "rsw" || keyConfig?.rsw ? "hashwx" : "sha256-pow";
}

const CHALLENGE_TTL_MS = 15 * 60 * 1000;
const HEAVY_SLOTS = 2;
const HEAVY_QUEUE = 32;
let heavyRunning = 0;
const heavyWaiting = [];
let signedHosts = new Set();
let signedHostsAt = 0;
const MAX_REDEEM_BYTES = 256 * 1024;
const RANDOMIZED_FLAGS = new Set([
  "canvas_noise",
  ...SPLIT_SIGNALS.signals_tamper,
]);
const TOO_LARGE = Object.freeze({});
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

const _keyCache = new Map();
const KEY_CACHE_TTL = 5_000;
const KEY_CACHE_MAX = 5_000;

async function getKeyFields(siteKey) {
  const cached = _keyCache.get(siteKey);
  if (cached && Date.now() - cached.ts < KEY_CACHE_TTL) return cached.fields;

  const [saved, jwtSecret, strictUntil] = await db.hmget(`key:${siteKey}`, [
    "config",
    "jwtSecret",
    "strictUntil",
  ]);
  if (!saved) return { config: null, jwtSecret: jwtSecret ?? null };
  const parsed = JSON.parse(saved);
  const config = strictActive(strictUntil) ? strictConfig(parsed) : parsed;
  const fields = {
    config,
    jwtSecret: jwtSecret ?? null,
    account: accountConfig(await projectConfig(siteKey, config)),
  };
  if (_keyCache.size >= KEY_CACHE_MAX) _keyCache.clear();
  _keyCache.set(siteKey, { fields, ts: Date.now() });
  return fields;
}

export function invalidateKeyCache(siteKey) {
  if (siteKey) _keyCache.delete(siteKey);
  else _keyCache.clear();
}

async function velocity(siteKey, ctx, count = true) {
  if (!ctx.ip) return {};
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const left = 1 - (now % 60_000) / 60_000;
  const bases = [`vel:${siteKey}:ip:${ctx.ip}`, `vel:${siteKey}:v:${ctx.nb}`];
  const current = bases.map((base) => `${base}:${minute}`);
  const previous = bases.map((base) => `${base}:${minute - 1}`);
  try {
    const [counted, saved] = await Promise.all([
      count ? Promise.all(current.map((key) => incrWithTtl(key, 130))) : [],
      db.mget(...previous, ...(count ? [] : current)),
    ]);
    const [ip, visitor] = bases.map((_, i) =>
      Math.round(
        (Number(counted[i] ?? saved[i + 2]) || 0) +
          (Number(saved[i]) || 0) * left,
      ),
    );
    return { ip_velocity: ip, visitor_velocity: visitor };
  } catch {
    return {};
  }
}

const harderKey = (siteKey, ctx) =>
  `harder:${createHash("sha256").update(`${siteKey}|${ctx.ip}|${ctx.ua}`).digest("base64url").slice(0, 22)}`;

const limitedSeen = new Map();

const referenceFor = (id) => (keepsEvents() ? { reference: id } : {});

const blockedReasons = new Set([
  "behavior_automated",
  "behavior_agent",
  "behavior_missing",
  "behavior_no_interaction",
  "instr_automated_browser",
  "instr_automated_interaction",
  "instr_wasm_available",
]);

export const capServer = new Elysia({
  detail: {
    tags: ["Challenges"],
  },
})
  .use(
    valkeyRateLimit({
      max: 30,
      duration: 5_000,
      getLimits: async (params) => {
        if (params?.siteKey) {
          const { config } = await getKeyFields(params.siteKey);
          if (
            config?.ratelimitMax != null &&
            config.ratelimitDuration != null
          ) {
            return {
              max: config.ratelimitMax,
              duration: config.ratelimitDuration,
            };
          }
        }
        const global = getRatelimit();
        return { max: global.max, duration: global.duration };
      },
      onLimited: async (request, ip, srv) => {
        const parts = new URL(request.url).pathname.split("/").filter(Boolean);
        const [siteKey, action] = parts;
        if (!siteKey || !(await getKeyFields(siteKey)).config) return;
        const seenKey = `${siteKey}|${ip}`;
        const now = Date.now();
        if (now - (limitedSeen.get(seenKey) ?? 0) < 5_000) return;
        if (limitedSeen.size > 20_000) limitedSeen.clear();
        limitedSeen.set(seenKey, now);
        const ctx = await requestContext(request, srv);
        recordEvent({
          ...contextFields(ctx),
          site_key: siteKey,
          type: action === "redeem" ? "redeem" : "challenge",
          outcome: "limit",
          reason: "rate_limited",
        });
      },
    }),
  )

  .post(
    "/:siteKey/challenge",
    async ({ set, params, query, request, server: srv }) => {
      const {
        config: keyConfig,
        jwtSecret,
        account: acctCfg,
      } = await getKeyFields(params.siteKey);

      if (!keyConfig) {
        set.status = 404;
        return { error: "Invalid site key or secret" };
      }

      const ctx = await requestContext(request, srv);
      const noWasm =
        query?.wasm === "0" &&
        keyConfig.sha256Fallback === true &&
        keyConfig.instrumentation !== false &&
        resolveProtocol(keyConfig) === "hashwx";
      const protocol = noWasm ? "sha256-pow" : resolveProtocol(keyConfig);
      const base = {
        ...contextFields(ctx),
        site_key: params.siteKey,
        type: "challenge",
        protocol,
      };
      const block = (reason, extra = {}) => {
        const { id } = recordEvent({
          ...base,
          outcome: "block",
          reason,
          ...extra,
        });
        set.status = 403;
        return { error: "Blocked", ...referenceFor(id) };
      };

      const rules = await getRules(params.siteKey);
      const counting = rules.needsVelocity
        ? velocity(params.siteKey, ctx)
        : null;

      let siteFactor = 1;
      let network = { factor: 1, reasons: [] };
      const accounts = accountsSupported && acctCfg.enabled;
      if (accounts) {
        const scope = await scopeOf(params.siteKey);
        const [stats, net] = await Promise.all([
          rules.needsSite || acctCfg.sitePressure
            ? quick(siteStats(scope))
            : null,
          networkPressure(
            scope,
            ctx,
            ipKinds(ctx, request.headers),
            acctCfg.maxFactor,
          ),
        ]);
        if (stats) {
          ctx.site_fail_ratio_5m = stats.fail_ratio_5m;
          ctx.site_attempts_5m = stats.attempts_5m;
          siteFactor = sitePressureFactor(stats, acctCfg);
        }
        network = net;
      }
      Object.assign(ctx, await counting);
      const enforced = acctCfg.mode === "enforce";

      let decision = { action: null, flags: [], factor: 1 };
      try {
        decision = await evaluateRules(rules, ctx, "challenge");
      } catch (e) {
        console.error("[cap] rule evaluation failed:", e);
        reportError(e, "rules");
      }
      if (decision.action === "block") {
        return block(`rule:${decision.rule.id}`, {
          rule: decision.rule.id,
          flags: decision.flags,
        });
      }
      const allowed = decision.action === "allow";

      if (!jwtSecret) {
        set.status = 500;
        return { error: "Site key is not configured for JWT challenges" };
      }

      if (!allowed) {
        const refusal = requestRefusal(
          keyConfig,
          getFiltering(),
          ctx,
          request.headers,
        );
        if (refusal) return block(refusal);
      }

      const costly =
        runtime !== "cloudflare-workers" &&
        keyConfig.instrumentation !== false &&
        keyConfig.obfuscationLevel >= 8;
      const overflow =
        costly &&
        heavyRunning >= HEAVY_SLOTS &&
        heavyWaiting.length >= HEAVY_QUEUE;
      const gated = costly && !overflow;
      const deferred = !allowed && defersBlocks(keyConfig, rules);
      const reportOnly = allowed || deferred;
      const instrumentation = instrumentationPolicy(keyConfig, reportOnly);
      const instrumentationOpts = instrumentation && {
        ...instrumentation,
        obfuscationLevel: overflow ? 7 : keyConfig.obfuscationLevel,
        ...(noWasm && { noWasm }),
      };
      const behaviorOpts = behaviorPolicy(keyConfig, reportOnly);

      const askedFactor =
        !allowed && asksAfterSolve(keyConfig, rules)
          ? Number(await db.get(harderKey(params.siteKey, ctx))) || 1
          : 1;
      const ruleFactor = Math.max(decision.factor || 1, askedFactor);
      const factor = Math.min(
        10,
        Math.max(
          ruleFactor,
          enforced ? siteFactor : 1,
          enforced ? network.factor : 1,
        ),
      );
      const harder = [
        ...(siteFactor > 1
          ? [enforced ? "site_pressure" : "observe_site_pressure"]
          : []),
        ...network.reasons.map((r) =>
          enforced ? `harder:${r}` : `observe_harder:${r}`,
        ),
        ...(network.skipped ? ["harder_skipped"] : []),
      ];
      decision.flags = [...decision.flags, ...harder];
      const baseCount = keyConfig.challengeCount ?? 80;
      const count = Math.min(500, Math.round(baseCount * factor));
      const baseD = Number(keyConfig.hashwxDifficulty) || DEFAULT_HASHWX_D;
      const hashwxD = Math.min(
        MAX_HASHWX_D,
        Math.max(HARDER_HASHWX_D, baseD * 4),
        Math.max(MIN_HASHWX_D, Math.round(baseD * factor)),
      );
      const paid =
        Math.floor(
          (protocol === "hashwx" && !noWasm
            ? hashwxD / baseD
            : count / baseCount) * 10,
        ) / 10;
      const action =
        typeof query?.action === "string" &&
        /^[\w./-]{1,64}$/.test(query.action)
          ? query.action
          : null;
      const extra = {
        o: askerMark(jwtSecret, ctx),
        ...(action && { a: action }),
        ...(deferred && { df: 1 }),
        ...(paid > 1 && { hx: paid }),
        ...(network.skipped && { hs: 1 }),
        ...(paid < factor - 0.05 && { hc: 1 }),
      };
      let challengeOpts;
      if (noWasm) {
        challengeOpts = {
          format: 2,
          protocols: ["sha256-pow", "instrumentation"],
          challengeCount: count,
          challengeSize: keyConfig.saltSize ?? 32,
          challengeDifficulty: Math.round(keyConfig.difficulty ?? 4),
          expiresMs: CHALLENGE_TTL_MS,
          scope: params.siteKey,
          instrumentation: instrumentationOpts,
          behavior: behaviorOpts,
          extra: { pf: "sha256-pow", ...extra },
        };
      } else if (protocol === "hashwx") {
        challengeOpts = {
          format: 2,
          protocols:
            keyConfig.instrumentation !== false
              ? ["hashwx", "instrumentation"]
              : ["hashwx"],
          hashwxDifficulty: hashwxD,
          expiresMs: CHALLENGE_TTL_MS,
          scope: params.siteKey,
          instrumentation: instrumentationOpts,
          behavior: behaviorOpts,
          extra,
        };
      } else {
        challengeOpts = {
          challengeCount: count,
          challengeSize: keyConfig.saltSize ?? 32,
          challengeDifficulty: Math.round(keyConfig.difficulty ?? 4),
          expiresMs: CHALLENGE_TTL_MS,
          scope: params.siteKey,
          instrumentation: instrumentationOpts,
          behavior: behaviorOpts,
          extra,
        };
      }

      if (gated) {
        if (heavyRunning < HEAVY_SLOTS) heavyRunning++;
        else await new Promise((resolve) => heavyWaiting.push(resolve));
      }
      let result;
      try {
        result = await coreGenerateChallenge(jwtSecret, challengeOpts);
      } catch (err) {
        console.error("[cap] generateChallenge failed:", err);
        reportError(err, "challenge");
        set.status = 500;
        return { error: "Failed to generate challenge" };
      } finally {
        if (gated) {
          const next = heavyWaiting.shift();
          if (next) next();
          else heavyRunning--;
        }
      }

      recordEvent({
        ...base,
        outcome: "pass",
        reason:
          paid > 1
            ? `harder_x${paid}`
            : allowed
              ? `allowed:${decision.rule.id}`
              : "",
        rule: allowed ? decision.rule.id : (decision.matched?.[0] ?? ""),
        flags: noWasm ? [...decision.flags, "wasm_fallback"] : decision.flags,
      });

      return result;
    },
  )

  .post(
    "/:siteKey/redeem",
    async ({ body, set, params, request, server: srv }) => {
      if (body === TOO_LARGE) {
        set.status = 413;
        return { error: "Request body too large" };
      }
      if (!body?.token || !body.solutions) {
        set.status = 400;
        return { error: "Missing required fields" };
      }
      if (
        typeof body.token !== "string" ||
        !/^[\w-]+\.[\w-]+\.[\w-]{43}$/.test(body.token) ||
        Buffer.from(body.token.slice(-43), "base64url").toString(
          "base64url",
        ) !== body.token.slice(-43)
      )
        body.token = "malformed";

      const {
        config: keyConfig,
        jwtSecret,
        account: acctCfg,
      } = await getKeyFields(params.siteKey);
      if (!keyConfig || !jwtSecret) {
        set.status = 404;
        return { error: "Invalid site key" };
      }
      const ctx = await requestContext(request, srv);
      const claims = (() => {
        try {
          return JSON.parse(
            Buffer.from(body.token.split(".")[1], "base64url").toString(),
          );
        } catch {
          return null;
        }
      })();
      if (Date.now() - signedHostsAt > 60_000) {
        signedHostsAt = Date.now();
        signedHosts = new Set([
          ...getServerSettings().webBotAuthHosts,
          ...(await db.smembers("auth:hosts").catch(() => [])),
        ]);
      }
      const requestHost = (
        request.headers.get("host") || new URL(request.url).host
      ).toLowerCase();
      const tokenProtocol =
        claims?.x?.pf === "sha256-pow"
          ? "sha256-pow"
          : resolveProtocol(keyConfig);
      const paidFactor = Number(claims?.x?.hx) || 1;

      const result = await coreValidateChallenge(
        jwtSecret,
        {
          token: body.token,
          solutions: body.solutions,
          instr: body.instr,
          instr_blocked: body.instr_blocked,
          instr_error: body.instr_error,
          instr_timeout: body.instr_timeout,
        },
        {
          scope: params.siteKey,
          consumeNonce: async (sigHex, ttlMs) => {
            const ttlSecs = Math.max(1, Math.ceil(ttlMs / 1000));
            const claim = await db.send("SET", [
              `blocklist:${sigHex}`,
              "1",
              "NX",
              "EX",
              String(ttlSecs),
            ]);
            return claim === "OK";
          },
          signToken: () => {
            const redeemId = randomBytes(8).toString("hex");
            const redeemSecret = randomBytes(15).toString("hex");
            return `${params.siteKey}:${redeemId}:${redeemSecret}`;
          },
          tokenTtlMs: TOKEN_TTL_MS,
          request: {
            method: request.method,
            url: request.url,
            headers: request.headers,
          },
          verifyWebBotAuth: true,
          ...(signedHosts.size && {
            webBotAuthAuthority: signedHosts.has(requestHost)
              ? requestHost
              : "host.invalid",
          }),
          webBotAuthNonceCheck: async (nonce, ttlMs) => {
            const claim = await db.send("SET", [
              `wbanonce:${createHash("sha256").update(nonce).digest("hex")}`,
              "1",
              "NX",
              "EX",
              String(Math.max(1, Math.ceil(ttlMs / 1000))),
            ]);
            return claim === "OK";
          },
          behaviorReplayCheck: async (digest, ttlMs) => {
            const claim = await db.send("SET", [
              `bhtrace:${params.siteKey}:${digest}`,
              "1",
              "NX",
              "EX",
              String(Math.max(60, Math.ceil(ttlMs / 1000))),
            ]);
            return claim !== "OK";
          },
        },
      );

      const randomized = (result.riskFlags ?? []).some((f) =>
        RANDOMIZED_FLAGS.has(f),
      );
      const massProduced =
        ctx.platform !== "Desktop" ||
        (result.touch && !/Windows NT/.test(ctx.ua ?? ""));
      const printScope =
        result.traits && !randomized ? await scopeOf(params.siteKey) : null;
      ctx.fp = printScope
        ? (
            await accountHash(
              printScope,
              `fpr:${result.traits}|${massProduced ? ctx.asn || 0 : ""}|${ctx.country || ""}`,
            )
          ).slice(0, 16)
        : "";
      ctx.fpc = printScope
        ? (
            await Promise.all(
              JSON.parse(result.traits).map(async (v, i) =>
                v == null
                  ? "----"
                  : (
                      await accountHash(
                        printScope,
                        `fpc:${i}:${JSON.stringify(v)}`,
                      )
                    ).slice(0, 4),
              ),
            )
          ).join("")
        : "";

      ctx.tz = cleanZone(result.zone);
      const behavior = result.behavior;
      const agent = behavior?.agent ?? result.agent;
      const base = {
        ...contextFields(ctx),
        site_key: params.siteKey,
        type: "redeem",
        protocol: tokenProtocol,
        solve_ms: result.iat ? Date.now() - result.iat : null,
        score: behavior?.score ?? null,
        verdict: behavior?.verdict ?? "",
        agent: agent?.detected ? agent.name : "",
        agent_confidence: agent?.detected ? agent.confidence : "",
        agent_verified: agent?.verified ? 1 : 0,
        flag_details: Object.entries(result.flagDetails ?? {}).map(
          ([id, detail]) => `${id}: ${detail}`,
        ),
      };

      const deny = (status, response, reason, extra = {}) => {
        set.status = status;
        const { id } = recordEvent({
          ...base,
          outcome:
            blockedReasons.has(reason) || extra.outcome === "block"
              ? "block"
              : "fail",
          reason: reason || "failed",
          flags: result.riskFlags ?? behavior?.flags ?? [],
          ...extra,
        });
        return { ...response, ...referenceFor(id) };
      };

      if (!result.success) {
        const reason = result.reason;
        if (
          reason === "missing_token" ||
          reason === "missing_solutions" ||
          reason === "invalid_solutions"
        ) {
          return deny(400, { error: "Invalid solutions" }, reason);
        }
        if (reason === "expired")
          return deny(403, { error: "Challenge expired" }, reason);
        if (reason === "scope_mismatch") {
          return deny(
            403,
            { error: "Challenge token does not match site key" },
            reason,
          );
        }
        if (reason === "invalid_token")
          return deny(403, { error: "Invalid challenge token" }, reason);
        if (reason === "already_redeemed")
          return deny(403, { error: "Challenge already redeemed" }, reason);
        if (reason === "invalid_solution")
          return deny(403, { error: "Invalid solution" }, reason);
        if (reason?.startsWith("behavior_")) {
          return deny(
            403,
            { error: "Blocked by interaction checks", reason },
            reason,
          );
        }
        if (result.instr_error) {
          const mapped = {
            instr_corrupted: "corrupted_instrumentation_data",
            instr_expired: "expired",
            instr_automated_browser: "automated_browser_detected",
            instr_automated_interaction: "automated_interaction_detected",
            instr_missing: "missing_instrumentation_response",
          }[reason];
          if (reason === "instr_timeout") {
            return deny(
              429,
              {
                instr_error: true,
                error: "Instrumentation timeout",
                reason: "timeout",
              },
              reason,
            );
          }
          return deny(
            403,
            {
              instr_error: true,
              error: "Blocked by instrumentation",
              reason: mapped || reason || "failed_challenge",
            },
            reason,
            result.riskFlags || result.blockedBy
              ? {
                  flags: result.riskFlags ?? [result.blockedBy].flat(),
                }
              : {},
          );
        }
        return deny(
          403,
          { error: result.error || "Validation failed", reason },
          reason,
        );
      }

      const accounts = accountsSupported && acctCfg.enabled;
      const kinds = accounts ? ipKinds(ctx, request.headers) : [];
      if (
        accounts &&
        acctCfg.mode === "enforce" &&
        !claims?.x?.hs &&
        !claims?.x?.hc &&
        acctCfg.maxFactor >= paidFactor * 1.5
      ) {
        const scope = await scopeOf(params.siteKey);
        const [now, stats] = await Promise.all([
          networkPressure(scope, ctx, kinds, acctCfg.maxFactor),
          acctCfg.sitePressure ? quick(siteStats(scope)) : null,
        ]);
        const site = stats ? sitePressureFactor(stats, acctCfg) : 1;
        const owed = Math.max(now.factor, site);
        if (
          !now.skipped &&
          owed >= paidFactor * 1.5 &&
          owed > paidFactor + 0.25
        )
          return deny(
            403,
            { error: "Challenge expired", reason: "expired" },
            "stale_difficulty",
            {
              flags: [
                ...now.reasons.map((r) => `harder:${r}`),
                ...(site > paidFactor ? ["site_pressure"] : []),
              ],
            },
          );
      }

      noteSolve(ctx, result, handoffFlags(jwtSecret, claims?.x?.o, ctx));
      ctx.solve_ms = base.solve_ms;

      let decision = { action: null, flags: [], matched: [] };
      let ruleOwed = 1;
      const rules = await getRules(params.siteKey);
      try {
        if (rules.needsVelocity)
          Object.assign(ctx, await velocity(params.siteKey, ctx, false));
        decision = await evaluateRules(rules, ctx, "redeem");
        if (rules.some((rule) => rule.action === "harder"))
          ruleOwed = (await evaluateRules(rules, ctx, "challenge")).factor;
      } catch (e) {
        console.error("[cap] rule evaluation failed:", e);
        reportError(e, "rules");
      }
      if (
        !claims?.x?.hc &&
        ruleOwed >= paidFactor * 1.5 &&
        ruleOwed > paidFactor + 0.25
      )
        return deny(
          403,
          { error: "Challenge expired", reason: "expired" },
          "stale_difficulty",
          { flags: ["harder:rule"] },
        );

      const verdict = judgeSolve(
        keyConfig,
        result,
        decision,
        claims?.x?.df === 1,
      );
      const flags = [
        ...verdict.flags,
        ...(paidFactor > 1 ? [`harder_x${paidFactor}`] : []),
      ];
      if (verdict.reason)
        return deny(403, verdict.response, verdict.reason, {
          outcome: "block",
          ...(verdict.rule && { rule: verdict.rule }),
          flags,
        });

      const owed = Math.max(
        decision.action === "allow" || verdict.bypass ? 1 : decision.factor,
        verdict.harder ? HARDER_FACTOR : 1,
      );
      if (owed > 1 && asksAfterSolve(keyConfig, rules)) {
        const asked = harderKey(params.siteKey, ctx);
        if (
          !claims?.x?.hc &&
          owed >= paidFactor * 1.5 &&
          owed > paidFactor + 0.25
        ) {
          await db.send("SET", [
            asked,
            String(owed),
            "EX",
            String(Math.ceil(CHALLENGE_TTL_MS / 1000)),
          ]);
          return deny(
            403,
            { error: "Challenge expired", reason: "expired" },
            "harder_puzzle",
            {
              flags,
              ...(decision.matched.length && { rule: decision.matched[0] }),
            },
          );
        }
        await db.del(asked);
      }
      if (agentIgnored(keyConfig, agent))
        Object.assign(base, {
          agent: "",
          agent_confidence: "",
          agent_verified: 0,
        });

      const redeemToken = result.token;
      const tokenExpires = result.expires;
      const tokenTtlSecs = Math.ceil(TOKEN_TTL_MS / 1000);
      const ruleId =
        decision.action === "allow"
          ? decision.rule.id
          : (decision.matched[0] ?? "");
      const record = JSON.stringify({
        ...(typeof claims?.x?.a === "string" && { ac: claims.x.a }),
        e: tokenExpires,
        f: flags,
        ...(behavior && { s: behavior.score, v: behavior.verdict }),
        ...(base.agent && {
          a: {
            name: agent.name,
            confidence: agent.confidence,
            verified: agent.verified,
          },
        }),
        ...(decision.matched.length && { r: decision.matched }),
        ...(base.solve_ms != null && { t: base.solve_ms }),
        ...(accounts && ctx.fp && { fr: ctx.fp, fc: ctx.fpc }),
        c: {
          ip: ctx.ip,
          country: ctx.country,
          city: ctx.city,
          lat: ctx.lat,
          lon: ctx.lon,
          asn: ctx.asn,
          asn_org: ctx.asn_org,
          ...(accounts && {
            ua: ctx.ua?.slice(0, 512),
            browser: ctx.browser,
            os: ctx.os,
            platform: ctx.platform,
            lang: ctx.lang,
            ik: kinds,
          }),
        },
      });
      await db.send("SET", [
        `token:${redeemToken}`,
        record,
        "EX",
        String(tokenTtlSecs),
      ]);

      recordEvent({
        ...base,
        outcome: "pass",
        reason:
          decision.action === "allow"
            ? `allowed:${decision.rule.id}`
            : verdict.bypass
              ? `allowed:${verdict.bypass}`
              : "",
        flags,
        rule: ruleId,
        token_id: redeemToken.split(":")[1],
      });

      return {
        success: true,
        token: redeemToken,
        expires: tokenExpires,
      };
    },
    {
      parse: async ({ request }) => {
        const reader = request.body?.getReader();
        if (!reader) return {};
        const chunks = [];
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_REDEEM_BYTES) {
            reader.cancel().catch(() => {});
            return TOO_LARGE;
          }
          chunks.push(value);
        }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          return parsed && typeof parsed === "object" ? parsed : {};
        } catch {
          return {};
        }
      },
    },
  );
