import { Elysia, t } from "elysia";

import { db } from "#db";
import { recordEvent } from "./events/index.js";
import { OLD_SECRET_ERROR } from "./hash-migration.js";
import { clientBucket, consume, limitHeaders, peek } from "./ratelimit.js";
import { isCurrentHash, verifySecret } from "./secret-hash.js";

export const CALLER_LIMIT = { max: 1_000, duration: 10_000 };
export const KEY_LIMIT = { max: 10_000, duration: 10_000 };

export function readCredentials(body, headers) {
  if (headers.get("x-cap-secret") != null)
    return {
      secret: headers.get("x-cap-secret"),
      response: headers.get("x-cap-token"),
    };
  return { secret: body?.secret, response: body?.response };
}

export function parseToken(response) {
  if (typeof response !== "string") return null;
  const parts = response.split(":");
  if (parts.length !== 3 || parts.some((part) => !part)) return null;
  return parts;
}

export function keyLimit(configStr) {
  let config = null;
  try {
    config = JSON.parse(configStr);
  } catch {}
  return {
    max: config?.siteverifyMax ?? KEY_LIMIT.max,
    duration: config?.siteverifyDuration ?? KEY_LIMIT.duration,
  };
}

const limitSeen = new Map();

export function firstLimitHit(siteKey, now = Date.now()) {
  if (now - (limitSeen.get(siteKey) ?? -Infinity) < 5_000) return false;
  if (limitSeen.size > 20_000) limitSeen.clear();
  limitSeen.set(siteKey, now);
  return true;
}

const limited = (set) => {
  set.status = 429;
  return { success: false, error: "Rate limit exceeded" };
};

async function verify({ body, set, params, request, server }) {
  const caller = clientBucket(request, server);
  const callerBucket = `sv:ip:${caller}`;
  if (caller) {
    const seen = await peek(callerBucket, CALLER_LIMIT);
    limitHeaders(set, CALLER_LIMIT.max, seen.remaining);
    if (seen.limited) return limited(set);
  }

  const reject = async (status, error) => {
    if (caller) {
      const { remaining } = await consume(callerBucket, CALLER_LIMIT);
      limitHeaders(set, CALLER_LIMIT.max, remaining);
    }
    set.status = status;
    return { success: false, error };
  };

  const { secret, response } = readCredentials(body, request.headers);
  const parts = parseToken(response);
  if (typeof secret !== "string" || !secret || !parts)
    return reject(400, "Missing required parameters");
  const sitekey = parts[0];
  if (params.siteKey && params.siteKey !== sitekey)
    return reject(404, "Invalid site key or secret");

  const [secretHash, configStr] = await db.hmget(`key:${sitekey}`, [
    "secretHash",
    "config",
  ]);

  if (!secretHash) return reject(404, "Invalid site key or secret");
  if (!isCurrentHash(secretHash)) return reject(403, OLD_SECRET_ERROR);
  if (!verifySecret(secret, secretHash))
    return reject(403, "Invalid site key or secret");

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
      token_id: parts[1],
      flags: Array.isArray(record?.f) ? record.f : [],
      score: record?.s ?? null,
      verdict: record?.v ?? "",
      agent: record?.a?.name ?? "",
      agent_confidence: record?.a?.confidence ?? "",
      agent_verified: record?.a?.verified ? 1 : 0,
      rule: [record?.r].flat()[0] ?? "",
    });
  };

  const limit = keyLimit(configStr);
  const used = await consume(`sv:key:${sitekey}`, limit);
  limitHeaders(set, limit.max, used.remaining);
  if (used.limited) {
    if (firstLimitHit(sitekey)) track("limit", "rate_limited").catch(() => {});
    return limited(set);
  }

  const tokenKey = `token:${response}`;
  const stored = await db.getdel(tokenKey);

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
  .get("/:siteKey?/siteverify", verify, route)
  .post("/:siteKey?/siteverify", verify, route);
