import { Elysia } from "elysia";

import { db } from "#db";
import { accountConfig, slowVerdict } from "./account/policy.js";
import { assessSiteverify } from "./account/routes.js";
import { projectConfig } from "./account/scope.js";
import { reportError } from "./error-reports.js";
import { recordEvent } from "./events/index.js";
import { OLD_SECRET_ERROR } from "./hash-migration.js";
import { isCurrentHash, verifySecret } from "./secret-hash.js";

const ASSESS_MS = 1500;
const REFUSAL_EVERY = 60_000;
const refusals = new Map();

const refused = (siteKey, reason) => {
  const id = `${siteKey}:${reason}`;
  const now = Date.now();
  if (now - (refusals.get(id) ?? 0) < REFUSAL_EVERY) return;
  if (refusals.size >= 5000)
    for (const [k, at] of refusals)
      if (now - at >= REFUSAL_EVERY) refusals.delete(k);
  refusals.set(id, now);
  recordEvent({
    site_key: siteKey,
    type: "siteverify",
    outcome: "fail",
    reason,
  });
};

const secretProblem = (secret, siteKey) => {
  if (secret === siteKey) return "secret_is_site_key";
  return secret.startsWith("sk-") ? "secret_wrong" : "secret_not_a_secret";
};

const verify = async ({ body, headers, set, params }) => {
  const headerMode =
    typeof body?.secret !== "string" && typeof body?.response !== "string";
  const secret = headerMode ? headers["x-cap-secret"] : body.secret;
  const response = headerMode ? headers["x-cap-token"] : body.response;
  set.headers["cache-control"] = "no-store";
  const parts = typeof response === "string" ? response.split(":") : [];
  const whole = parts.length === 3 && parts.every(Boolean);
  const target = params?.siteKey || (whole ? parts[0] : "");
  const [secretHash, savedConfig] = !target
    ? []
    : body?.account != null
      ? await db.hmget(`key:${target}`, ["secretHash", "config"])
      : [await db.hget(`key:${target}`, "secretHash")];
  const deny = (status, error, reason) => {
    set.status = headerMode ? 403 : status;
    if (headerMode)
      set.headers["x-cap-error"] =
        params?.siteKey && !secretHash ? "server" : reason;
    return { success: false, error };
  };
  const missing =
    typeof secret !== "string" || !secret
      ? "secret_missing"
      : whole
        ? null
        : "token_missing";
  if (missing) {
    if (secretHash) refused(target, missing);
    const reason = response ? "invalid" : "missing";
    return deny(
      400,
      "Missing required parameters",
      missing === "secret_missing" ? "server" : reason,
    );
  }
  const sitekey = parts[0];
  if (target !== sitekey) {
    if (secretHash) refused(target, "token_other_key");
    return deny(404, "Invalid site key or secret", "invalid");
  }

  if (!secretHash) {
    return deny(404, "Invalid site key or secret", "invalid");
  }

  if (!isCurrentHash(secretHash)) {
    refused(sitekey, "secret_outdated");
    return deny(403, OLD_SECRET_ERROR, "server");
  }

  if (!verifySecret(secret, secretHash)) {
    refused(sitekey, secretProblem(secret, sitekey));
    return deny(403, "Invalid site key or secret", "server");
  }

  const tokenKey = `token:${response}`;
  const stored = await db.getdel(tokenKey);

  const track = async (outcome, reason, record) => {
    const ctx = record?.c ?? {};
    recordEvent({
      site_key: sitekey,
      type: "siteverify",
      outcome,
      reason,
      ip: ctx.ip ?? "",
      country: ctx.country ?? "",
      city: ctx.city ?? "",
      lat: ctx.lat ?? null,
      lon: ctx.lon ?? null,
      asn: ctx.asn ?? 0,
      asn_org: ctx.asn_org ?? "",
      token_id: response.split(":")[1],
      flags: Array.isArray(record?.f) ? record.f : [],
      score: record?.s ?? null,
      verdict: record?.v ?? "",
      agent: record?.a?.name ?? "",
      agent_confidence: record?.a?.confidence ?? "",
      agent_verified: record?.a?.verified ? 1 : 0,
      rule: [record?.r].flat()[0] ?? "",
    });
  };

  if (!stored) {
    track("fail", "token_not_found").catch(() => {});
    return deny(404, "Token not found", "not_found");
  }

  let record = null;
  if (stored[0] === "{") {
    try {
      record = JSON.parse(stored);
    } catch {}
  }
  const expires = record ? record.e : stored;

  if (!(Number(expires) >= Date.now())) {
    track("fail", "token_expired", record).catch(() => {});
    return deny(403, "Token expired", "expired");
  }

  const expected = headerMode ? headers["x-cap-action"] : body.action;
  if (
    typeof expected === "string" &&
    expected &&
    expected !== (record?.ac ?? "")
  ) {
    track("fail", "action_mismatch", record).catch(() => {});
    return deny(403, "Action mismatch", "invalid");
  }

  track("pass", "", record).catch(() => {});
  const action = record?.ac ? { action: record.ac } : {};
  let account = null;
  let fallback = "allow";
  if (body?.account != null) {
    try {
      let keyConfig = {};
      try {
        keyConfig = JSON.parse(savedConfig || "{}");
      } catch {}
      const acctCfg = accountConfig(await projectConfig(sitekey, keyConfig));
      const event = String(body.account?.event ?? body.account?.type ?? "")
        .trim()
        .replace(/^\$/, "")
        .toLowerCase();
      if (acctCfg.enabled) fallback = slowVerdict(event, acctCfg);
      let timer;
      account = !acctCfg.enabled
        ? { verdict: "allow", disabled: true }
        : await Promise.race([
            assessSiteverify(
              sitekey,
              keyConfig,
              body.account,
              record,
              parts[1],
              body.remoteip,
            ),
            new Promise((resolve) => {
              timer = setTimeout(
                () =>
                  resolve({ verdict: fallback, error: "assessment_timeout" }),
                ASSESS_MS,
              );
            }),
          ]).finally(() => clearTimeout(timer));
      if (account?.error && !account.verdict)
        account = { ...account, verdict: "challenge" };
      if (account?.error === "assessment_timeout")
        console.warn(
          `[cap] account assessment took over ${ASSESS_MS} ms, answered ${fallback}`,
        );
    } catch (e) {
      console.error("[cap] account assessment failed:", e);
      reportError(e, "account assessment");
      account = { verdict: fallback, error: "assessment_failed" };
    }
  }
  if (!(record?.v || record?.f?.length || record?.a || record?.r))
    return account
      ? { success: true, ...action, account }
      : { success: true, ...action };
  return {
    success: true,
    ...action,
    ...(account && { account }),
    riskFlags: Array.isArray(record.f) ? record.f : [],
    ...(record.v && {
      behavior: {
        score: record.s ?? null,
        verdict: record.v,
        ...(record.a && { agent: record.a }),
      },
    }),
    ...(!record.v && record.a && { agent: record.a }),
    ...(record.r && { rules: [record.r].flat() }),
  };
};

export const siteverifyServer = new Elysia({
  detail: {
    tags: ["Challenges"],
  },
})
  .post("/siteverify", verify)
  .post("/:siteKey/siteverify", verify)
  .get("/siteverify", verify)
  .get("/:siteKey/siteverify", verify)
  .all("/siteverify/*", (ctx) => verify({ ...ctx, body: null }))
  .all("/:siteKey/siteverify/*", (ctx) => verify({ ...ctx, body: null }));
