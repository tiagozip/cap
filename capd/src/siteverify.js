import { Elysia, t } from "elysia";

import { db } from "#db";
import { recordEvent } from "./events/index.js";
import { OLD_SECRET_ERROR } from "./hash-migration.js";
import valkeyRateLimit from "./ratelimit.js";
import { isCurrentHash, verifySecret } from "./secret-hash.js";

export function readCredentials(body, headers) {
  if (headers.get("x-cap-secret") != null)
    return {
      secret: headers.get("x-cap-secret"),
      response: headers.get("x-cap-token"),
    };
  return { secret: body?.secret, response: body?.response };
}

async function verify({ body, set, params, request }) {
  const { secret, response } = readCredentials(body, request.headers);
  if (
    typeof secret !== "string" ||
    typeof response !== "string" ||
    !secret ||
    !response
  ) {
    set.status = 400;
    return { success: false, error: "Missing required parameters" };
  }
  const parts = response.split(":");
  if (parts.length !== 3 || parts.some((part) => !part)) {
    set.status = 400;
    return { success: false, error: "Missing required parameters" };
  }
  const sitekey = parts[0];
  if (params.siteKey && params.siteKey !== sitekey) {
    set.status = 404;
    return { success: false, error: "Invalid site key or secret" };
  }

  const secretHash = await db.hget(`key:${sitekey}`, "secretHash");

  if (!secretHash) {
    set.status = 404;
    return { success: false, error: "Invalid site key or secret" };
  }

  if (!isCurrentHash(secretHash)) {
    set.status = 403;
    return { success: false, error: OLD_SECRET_ERROR };
  }

  if (!verifySecret(secret, secretHash)) {
    set.status = 403;
    return { success: false, error: "Invalid site key or secret" };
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
    set.status = 404;
    return { success: false, error: "Token not found" };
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
    set.status = 403;
    return { success: false, error: "Token expired" };
  }

  track("pass", "", record).catch(() => {});
  if (!(record?.v || record?.f?.length || record?.a || record?.r))
    return { success: true };
  return {
    success: true,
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
}

const route = {
  headers: t.Object({
    "x-cap-secret": t.Optional(
      t.String({ description: "Site key secret, set by a reverse proxy" }),
    ),
    "x-cap-token": t.Optional(
      t.String({ description: "Token from the widget" }),
    ),
  }),
  detail: {
    summary: "Verify a token",
    description:
      "Send `secret` and `response` in the body, or `X-Cap-Secret` and `X-Cap-Token` headers. When `X-Cap-Secret` is sent, both values come from the headers.",
  },
};

export const siteverifyServer = new Elysia({
  detail: {
    tags: ["Challenges"],
  },
})
  .use(
    valkeyRateLimit({
      duration: 10_000,
      max: 1_000,
    }),
  )
  .get("/:siteKey?/siteverify", verify, route)
  .post("/:siteKey?/siteverify", verify, route);
