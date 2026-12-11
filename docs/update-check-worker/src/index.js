import { noticesFor } from "./notices.js";

const MAX_BODY = 512;
const ANALYTICS = 5;

const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
};

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, ...extra },
  });

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.]{1,32})?$/;
const power = (n, base, max) =>
  n === 0 ||
  (Number.isSafeInteger(n) &&
    n <= max &&
    base ** Math.round(Math.log(n) / Math.log(base)) === n);

export const parse = (raw) => {
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9_-]{8}$/.test(b?.id ?? "")) return null;
  if (!VERSION.test(b.version ?? "")) return null;
  if (b.runtime !== "bun" && b.runtime !== "workers") return null;
  if (!power(b.keys, 10, 1e12) || !power(b.solves, 10, 1e14)) return null;
  const memory = b.memory ?? null;
  if (memory !== null && (memory === 0 || !power(memory, 2, 2 ** 20)))
    return null;
  if (!/^[A-Za-z0-9_-]{4}$/.test(b.vars ?? "")) return null;
  const [flags, high, low] = Uint8Array.from(
    atob(b.vars.replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0),
  );
  if (flags >> 1 >= ANALYTICS) return null;
  const exp = (n) => (n ? Math.round(Math.log10(n)) + 1 : 0);
  return {
    id: b.id,
    version: b.version,
    info:
      flags * 2 ** 16 +
      high * 2 ** 8 +
      low +
      (b.runtime === "workers" ? 2 ** 24 : 0) +
      exp(b.keys) * 2 ** 25 +
      exp(b.solves) * 2 ** 29 +
      (memory ? Math.log2(memory) : 0) * 2 ** 33,
  };
};

const MAX_ERRORS_BODY = 16384;
const OD = /^[0-9a-f]{16}$/;
const NAME = /^[A-Za-z]{1,40}$/;
const CODE = /^[A-Z0-9_]{1,40}$/;
const FILE = /^(?:@[\w.-]+\/)?[\w./-]{1,80}$/;
const FN = /^[\w$.<>\[\] ]{0,60}$/;
const WHERE = /^[a-z ]{1,30}$/;

export const parseErrors = (raw) => {
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9_-]{8}$/.test(b?.id ?? "")) return null;
  if (!VERSION.test(b.version ?? "")) return null;
  if (b.runtime !== "bun" && b.runtime !== "workers") return null;
  if (!Array.isArray(b.errors) || !b.errors.length || b.errors.length > 25)
    return null;
  const errors = [];
  for (const e of b.errors) {
    if (!OD.test(e?.od ?? "") || !NAME.test(e.name ?? "")) return null;
    if (e.code !== null && !CODE.test(e.code ?? "")) return null;
    if (e.where !== null && !WHERE.test(e.where ?? "")) return null;
    if (typeof e.message !== "string" || e.message.length > 160) return null;
    if (!Number.isSafeInteger(e.count) || e.count < 1) return null;
    if (!Array.isArray(e.frames) || e.frames.length > 8) return null;
    for (const f of e.frames)
      if (
        !FILE.test(f?.file ?? "") ||
        !FN.test(f.fn ?? "") ||
        !Number.isSafeInteger(f.line) ||
        f.line < 0
      )
        return null;
    errors.push({
      od: e.od,
      name: e.name,
      code: e.code,
      where: e.where,
      message: e.message,
      frames: JSON.stringify(
        e.frames.map(({ fn, file, line }) => ({ fn, file, line })),
      ),
      count: Math.min(e.count, 1e6),
    });
  }
  return { id: b.id, version: b.version, runtime: b.runtime, errors };
};

async function errors(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  if (ip && env.LIMIT) {
    const { success } = await env.LIMIT.limit({ key: ip });
    if (!success) return json({ error: "rate_limited" }, 429);
  }
  const length = Number(request.headers.get("Content-Length"));
  if (!Number.isSafeInteger(length) || length > MAX_ERRORS_BODY)
    return json({ error: "too_large" }, 413);
  const raw = await request.text();
  if (raw.length > MAX_ERRORS_BODY) return json({ error: "too_large" }, 413);
  const b = parseErrors(raw);
  if (!b) return json({ error: "invalid_body" }, 400);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.batch(
    b.errors.flatMap((e) => [
      env.DB.prepare(
        `INSERT INTO errors (od, version, runtime, name, code, place, message, frames, count, instances, first_seen, last_seen)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?10)
         ON CONFLICT (od, version) DO UPDATE SET count = errors.count + excluded.count, message = excluded.message, last_seen = excluded.last_seen`,
      ).bind(
        e.od,
        b.version,
        b.runtime,
        e.name,
        e.code,
        e.where,
        e.message,
        e.frames,
        e.count,
        now,
      ),
      env.DB.prepare(
        `UPDATE errors SET instances = instances + 1 WHERE od = ?1 AND version = ?2
         AND NOT EXISTS (SELECT 1 FROM error_instances WHERE od = ?1 AND version = ?2 AND instance = ?3)`,
      ).bind(e.od, b.version, b.id),
      env.DB.prepare(
        "INSERT OR IGNORE INTO error_instances (od, version, instance) VALUES (?1, ?2, ?3)",
      ).bind(e.od, b.version, b.id),
    ]),
  );
  return json({ ok: true });
}

async function ping(request, env, ctx) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  if (ip && env.LIMIT) {
    const { success } = await env.LIMIT.limit({ key: ip });
    if (!success) return json({ error: "rate_limited" }, 429);
  }
  const length = Number(request.headers.get("Content-Length"));
  if (!Number.isSafeInteger(length) || length > MAX_BODY)
    return json({ error: "too_large" }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "too_large" }, 413);
  const b = parse(raw);
  if (!b) return json({ error: "invalid_body" }, 400);
  await env.DB.prepare(
    `INSERT INTO instances (id, first_seen, last_seen, version, info) VALUES (?1, ?2, ?2, ?3, ?4)
     ON CONFLICT (id) DO UPDATE SET last_seen = excluded.last_seen, version = excluded.version, info = excluded.info
     WHERE excluded.last_seen - instances.last_seen > 43200`,
  )
    .bind(b.id, Math.floor(Date.now() / 1000), b.version, b.info)
    .run();
  return json(await noticesFor(env, ctx, b.version));
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Methods": "GET, POST",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
        },
      });
    if (pathname === "/v1/ping" && request.method === "POST")
      return ping(request, env, ctx);
    if (pathname === "/v1/errors" && request.method === "POST")
      return errors(request, env);
    return json({ error: "not_found" }, 404);
  },
};
