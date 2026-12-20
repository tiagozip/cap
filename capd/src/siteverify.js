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

const verify = async ({ body, headers, set, params }) => {
  const headerMode =
    typeof body?.secret !== "string" && typeof body?.response !== "string";
  const secret = headerMode ? headers["x-cap-secret"] : body.secret;
  const response = headerMode ? headers["x-cap-token"] : body.response;
  set.headers["cache-control"] = "no-store";
  const deny = (status, error) => {
    set.status = headerMode ? 403 : status;
    return { success: false, error };
  };
  if (
    typeof secret !== "string" ||
    typeof response !== "string" ||
    !secret ||
    !response
  ) {
    return deny(400, "Missing required parameters");
  }
  const parts = response.split(":");
  if (parts.length !== 3 || parts.some((part) => !part)) {
    return deny(400, "Missing required parameters");
  }
  const sitekey = parts[0];
  if (params?.siteKey && params.siteKey !== sitekey) {
    return deny(404, "Invalid site key or secret");
  }

  const secretHash = await db.hget(`key:${sitekey}`, "secretHash");

  if (!secretHash) {
    return deny(404, "Invalid site key or secret");
  }

  if (!isCurrentHash(secretHash)) {
    return deny(403, OLD_SECRET_ERROR);
  }

  if (!verifySecret(secret, secretHash)) {
    return deny(403, "Invalid site key or secret");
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
    return deny(404, "Token not found");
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
    return deny(403, "Token expired");
  }

  const expected = headerMode ? headers["x-cap-action"] : body.action;
  if (
    typeof expected === "string" &&
    expected &&
    expected !== (record?.ac ?? "")
  ) {
    track("fail", "action_mismatch", record).catch(() => {});
    return deny(403, "Action mismatch");
  }

  track("pass", "", record).catch(() => {});
  const action = record?.ac ? { action: record.ac } : {};
  let account = null;
  let fallback = "allow";
  if (body?.account != null) {
    try {
      let keyConfig = {};
      try {
        keyConfig = JSON.parse(
          (await db.hget(`key:${sitekey}`, "config")) || "{}",
        );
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
