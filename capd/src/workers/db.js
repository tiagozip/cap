import { env } from "cloudflare:workers";

const LIVE = "(exp IS NULL OR exp > ?)";
const decoder = new TextDecoder();
let seq = 0;

const stmt = (query, ...args) => env.DB.prepare(query).bind(...args);
const all = async (query, ...args) =>
  (await stmt(query, ...args).all()).results;
const first = (query, ...args) => stmt(query, ...args).first();

const asText = (v) => {
  if (v == null) return null;
  if (typeof v === "string") return v;
  if (v instanceof ArrayBuffer) return decoder.decode(v);
  if (ArrayBuffer.isView(v)) return decoder.decode(v);
  if (Array.isArray(v)) return decoder.decode(new Uint8Array(v));
  return String(v);
};

const asBuffer = (v) => {
  if (v == null) return null;
  if (typeof v === "string") return Buffer.from(v);
  if (Array.isArray(v)) return Buffer.from(v);
  if (v instanceof ArrayBuffer) return Buffer.from(v);
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
};

const toStored = (v) =>
  v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? v : String(v);

const flat = (args) => args.flat();

const upsert = (k, f, t, v, exp) =>
  stmt(
    "INSERT INTO kv (k, f, t, v, exp) VALUES (?, ?, ?, ?, ?) ON CONFLICT (k, f) DO UPDATE SET t = excluded.t, v = excluded.v, exp = excluded.exp",
    k,
    f,
    t,
    v,
    exp,
  );

const inheritExp = (t) =>
  `INSERT INTO kv (k, f, t, v, exp) VALUES (?1, ?2, '${t}', ?3, (SELECT exp FROM kv WHERE k = ?1 AND (exp IS NULL OR exp > ?4) LIMIT 1)) ON CONFLICT (k, f) DO UPDATE SET v = excluded.v, exp = CASE WHEN kv.exp IS NOT NULL AND kv.exp <= ?4 THEN excluded.exp ELSE kv.exp END`;

const batch = (statements) =>
  statements.length ? env.DB.batch(statements) : Promise.resolve([]);

async function get(k) {
  const row = await first(
    `SELECT v FROM kv WHERE k = ? AND f = '' AND ${LIVE}`,
    k,
    Date.now(),
  );
  return row ? asText(row.v) : null;
}

async function setCommand(args) {
  const [k, v, ...opts] = args;
  let ttlMs = null;
  let nx = false;
  let xx = false;
  for (let i = 0; i < opts.length; i++) {
    const o = String(opts[i]).toUpperCase();
    if (o === "NX") nx = true;
    else if (o === "XX") xx = true;
    else if (o === "EX") ttlMs = Number(opts[++i]) * 1000;
    else if (o === "PX") ttlMs = Number(opts[++i]);
    else throw new Error(`SET option ${o} isn't supported on D1`);
  }
  const now = Date.now();
  const exp = ttlMs == null ? null : now + ttlMs;
  if (nx && xx) throw new Error("SET can't take both NX and XX");
  if (xx) {
    const row = await first(
      "UPDATE kv SET t = 's', v = ?2, exp = ?3 WHERE k = ?1 AND f = '' AND (exp IS NULL OR exp > ?4) RETURNING k",
      k,
      toStored(v),
      exp,
      now,
    );
    return row ? "OK" : null;
  }
  if (!nx) {
    await upsert(k, "", "s", toStored(v), exp).run();
    return "OK";
  }
  const row = await first(
    "INSERT INTO kv (k, f, t, v, exp) VALUES (?1, '', 's', ?2, ?3) ON CONFLICT (k, f) DO UPDATE SET t = 's', v = excluded.v, exp = excluded.exp WHERE kv.exp IS NOT NULL AND kv.exp <= ?4 RETURNING k",
    k,
    toStored(v),
    exp,
    now,
  );
  return row ? "OK" : null;
}

async function hset(k, pairs) {
  const now = Date.now();
  const statements = [];
  for (let i = 0; i < pairs.length; i += 2)
    statements.push(
      stmt(inheritExp("h"), k, String(pairs[i]), toStored(pairs[i + 1]), now),
    );
  await batch(statements);
  return statements.length;
}

async function hgetallObject(k) {
  const rows = await all(
    `SELECT f, v FROM kv WHERE k = ? AND t = 'h' AND ${LIVE}`,
    k,
    Date.now(),
  );
  return Object.fromEntries(rows.map((r) => [r.f, asText(r.v)]));
}

const chunks = (list, size = 90) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, i * size + size),
  );

const marks = (list) => list.map(() => "?").join(", ");

async function del(...keys) {
  const list = [...new Set(flat(keys).map(String))];
  if (!list.length) return 0;
  const now = Date.now();
  const results = await batch(
    chunks(list).map((part) =>
      stmt(
        `DELETE FROM kv WHERE k IN (${marks(part)}) RETURNING k, exp`,
        ...part,
      ),
    ),
  );
  return new Set(
    results
      .flatMap((r) => r.results)
      .filter((r) => r.exp == null || r.exp > now)
      .map((r) => r.k),
  ).size;
}

async function exists(keys) {
  const list = flat(keys).map(String);
  if (!list.length) return 0;
  const now = Date.now();
  const unique = [...new Set(list)];
  const results = await batch(
    chunks(unique).map((part) =>
      stmt(
        `SELECT DISTINCT k FROM kv WHERE k IN (${marks(part)}) AND ${LIVE}`,
        ...part,
        now,
      ),
    ),
  );
  const found = new Set(results.flatMap((r) => r.results).map((r) => r.k));
  return list.filter((k) => found.has(k)).length;
}

async function hmget(k, fields) {
  const list = flat([fields]).map(String);
  if (!list.length) return [];
  const now = Date.now();
  const results = await batch(
    chunks([...new Set(list)]).map((part) =>
      stmt(
        `SELECT f, v FROM kv WHERE k = ? AND t = 'h' AND f IN (${marks(part)}) AND ${LIVE}`,
        k,
        ...part,
        now,
      ),
    ),
  );
  const found = new Map(
    results.flatMap((r) => r.results).map((r) => [r.f, asText(r.v)]),
  );
  return list.map((f) => found.get(f) ?? null);
}

const EXPIRED = "kv.exp IS NOT NULL AND kv.exp <= ?4";
const KEY_EXP =
  "(SELECT exp FROM kv WHERE k = ?1 AND (exp IS NULL OR exp > ?4) LIMIT 1)";

async function hsetnx(k, f, v) {
  const row = await first(
    `INSERT INTO kv (k, f, t, v, exp) VALUES (?1, ?2, 'h', ?3, ${KEY_EXP}) ON CONFLICT (k, f) DO UPDATE SET v = excluded.v, exp = excluded.exp WHERE ${EXPIRED} RETURNING f`,
    k,
    String(f),
    toStored(v),
    Date.now(),
  );
  return row ? 1 : 0;
}

async function hincrby(k, f, by) {
  const n = Math.trunc(Number(by)) || 0;
  const row = await first(
    `INSERT INTO kv (k, f, t, v, exp) VALUES (?1, ?2, 'h', ?3, ${KEY_EXP}) ON CONFLICT (k, f) DO UPDATE SET v = CASE WHEN ${EXPIRED} THEN excluded.v ELSE CAST(CAST(kv.v AS INTEGER) + ?5 AS TEXT) END, exp = CASE WHEN ${EXPIRED} THEN excluded.exp ELSE kv.exp END RETURNING v`,
    k,
    String(f),
    String(n),
    Date.now(),
    n,
  );
  return Number(asText(row?.v)) || 0;
}

const count = async (k, t) =>
  (
    await first(
      `SELECT count(*) AS n FROM kv WHERE k = ? AND t = ? AND ${LIVE}`,
      k,
      t,
      Date.now(),
    )
  )?.n ?? 0;

const globOf = (pattern) =>
  String(pattern ?? "*").replace(/\\(.)/g, (_, c) =>
    c === "]" ? "]" : `[${c}]`,
  );

async function scan(args) {
  const [cursor, ...opts] = args;
  let match = "*";
  let limit = 10;
  for (let i = 0; i < opts.length; i++) {
    const o = String(opts[i]).toUpperCase();
    if (o === "MATCH") match = opts[++i];
    else if (o === "COUNT") limit = Math.max(1, Number(opts[++i]) || 10);
    else throw new Error(`SCAN option ${o} isn't supported on D1`);
  }
  const after = String(cursor) === "0" ? "" : String(cursor).slice(1);
  const rows = await all(
    `SELECT DISTINCT k FROM kv WHERE k > ? AND k GLOB ? AND ${LIVE} ORDER BY k LIMIT ?`,
    after,
    globOf(match),
    Date.now(),
    limit,
  );
  const keys = rows.map((r) => r.k);
  return [keys.length < limit ? "0" : `>${keys.at(-1)}`, keys];
}

async function zadd(args) {
  const [k, ...rest] = args;
  const flags = new Set();
  while (rest.length && /^(NX|XX|GT|LT|CH)$/i.test(String(rest[0])))
    flags.add(String(rest.shift()).toUpperCase());
  if (flags.has("XX")) throw new Error("ZADD XX isn't supported on D1");
  const keep = flags.has("GT")
    ? "CASE WHEN excluded.v > kv.v THEN excluded.v ELSE kv.v END"
    : flags.has("LT")
      ? "CASE WHEN excluded.v < kv.v THEN excluded.v ELSE kv.v END"
      : flags.has("NX")
        ? "kv.v"
        : "excluded.v";
  const now = Date.now();
  const statements = [];
  for (let i = 0; i + 1 < rest.length; i += 2)
    statements.push(
      stmt(
        `INSERT INTO kv (k, f, t, v, exp) VALUES (?1, ?2, 'o', ?3, ${KEY_EXP}) ON CONFLICT (k, f) DO UPDATE SET v = CASE WHEN ${EXPIRED} THEN excluded.v ELSE ${keep} END, exp = CASE WHEN ${EXPIRED} THEN excluded.exp ELSE kv.exp END`,
        k,
        String(rest[i + 1]),
        Number(rest[i]),
        now,
      ),
    );
  await batch(statements);
  return statements.length;
}

async function zincrby(k, by, member) {
  const row = await first(
    `INSERT INTO kv (k, f, t, v, exp) VALUES (?1, ?2, 'o', ?3, ${KEY_EXP}) ON CONFLICT (k, f) DO UPDATE SET v = CASE WHEN ${EXPIRED} THEN excluded.v ELSE kv.v + excluded.v END, exp = CASE WHEN ${EXPIRED} THEN excluded.exp ELSE kv.exp END RETURNING v`,
    k,
    String(member),
    Number(by) || 0,
    Date.now(),
  );
  return row ? String(row.v) : null;
}

async function zscore(k, member) {
  const row = await first(
    `SELECT v FROM kv WHERE k = ? AND f = ? AND t = 'o' AND ${LIVE}`,
    k,
    String(member),
    Date.now(),
  );
  return row ? String(row.v) : null;
}

async function zrevrange(args) {
  const [k, from, to, withScores] = args;
  const start = Math.max(0, Number(from) || 0);
  const stop = Number(to);
  const rows = await all(
    `SELECT f, v FROM kv WHERE k = ? AND t = 'o' AND ${LIVE} ORDER BY v DESC, f DESC LIMIT ? OFFSET ?`,
    k,
    Date.now(),
    stop < 0 ? -1 : stop - start + 1,
    start,
  );
  return String(withScores ?? "").toUpperCase() === "WITHSCORES"
    ? rows.flatMap((r) => [r.f, String(r.v)])
    : rows.map((r) => r.f);
}

async function pfadd(k, members) {
  const now = Date.now();
  const results = await batch(
    members.map((m) =>
      stmt(
        `INSERT INTO kv (k, f, t, v, exp) VALUES (?1, ?2, 'p', ?3, ${KEY_EXP}) ON CONFLICT (k, f) DO UPDATE SET exp = excluded.exp WHERE ${EXPIRED} RETURNING f`,
        k,
        String(m),
        "",
        now,
      ),
    ),
  );
  return results.some((r) => r.results.length) ? 1 : 0;
}

async function pfcount(keys) {
  const list = [...new Set(flat(keys).map(String))];
  if (!list.length) return 0;
  const row = await first(
    `SELECT count(DISTINCT f) AS n FROM kv WHERE k IN (${marks(list)}) AND t = 'p' AND ${LIVE}`,
    ...list,
    Date.now(),
  );
  return row?.n ?? 0;
}

async function expire(k, seconds) {
  const now = Date.now();
  const res = await stmt(
    `UPDATE kv SET exp = ? WHERE k = ? AND ${LIVE}`,
    now + Number(seconds) * 1000,
    k,
    now,
  ).run();
  return res.meta.changes > 0 ? 1 : 0;
}

async function lpush(k, values) {
  const statements = values.map((v) => {
    seq = (seq + 1) % 1000;
    const f = String(9e15 - Date.now() * 1000 - seq).padStart(16, "0");
    return stmt(inheritExp("l"), k, f, toStored(v), Date.now());
  });
  await batch(statements);
  return statements.length;
}

async function send(cmd, args = []) {
  const now = Date.now();
  switch (String(cmd).toUpperCase()) {
    case "PING":
      await first("SELECT 1 AS ok");
      return "PONG";
    case "SET":
      return setCommand(args);
    case "GET":
      return get(args[0]);
    case "DEL":
      return del(args);
    case "EXPIRE":
      return expire(args[0], args[1]);
    case "HSET":
      return hset(args[0], args.slice(1));
    case "HGETALL":
      return hgetallObject(args[0]);
    case "HDEL":
      return api.hdel(args[0], ...args.slice(1));
    case "HLEN":
      return count(args[0], "h");
    case "HGET":
      return api.hget(args[0], args[1]);
    case "HMGET":
      return hmget(args[0], args.slice(1));
    case "HSETNX":
      return hsetnx(args[0], args[1], args[2]);
    case "HINCRBY":
      return hincrby(args[0], args[1], args[2]);
    case "INCR":
      return api.incr(args[0]);
    case "EXISTS":
      return exists(args);
    case "UNLINK":
      return del(args);
    case "SCAN":
      return scan(args);
    case "SADD":
      return api.sadd(args[0], ...args.slice(1));
    case "SREM":
      return api.srem(args[0], ...args.slice(1));
    case "SMEMBERS":
      return api.smembers(args[0]);
    case "SISMEMBER":
      return (await api.sismember(args[0], args[1])) ? 1 : 0;
    case "SCARD":
      return count(args[0], "z");
    case "ZADD":
      return zadd(args);
    case "ZINCRBY":
      return zincrby(args[0], args[1], args[2]);
    case "ZSCORE":
      return zscore(args[0], args[1]);
    case "ZCARD":
      return count(args[0], "o");
    case "ZREVRANGE":
      return zrevrange(args);
    case "PFADD":
      return pfadd(args[0], args.slice(1));
    case "PFCOUNT":
      return pfcount(args);
    case "LPUSH":
      return lpush(args[0], args.slice(1));
    case "LRANGE": {
      const start = Number(args[1]);
      const stop = Number(args[2]);
      const limit = stop < 0 ? -1 : stop - start + 1;
      const rows = await all(
        `SELECT v FROM kv WHERE k = ? AND t = 'l' AND ${LIVE} ORDER BY f LIMIT ? OFFSET ?`,
        args[0],
        now,
        limit,
        start,
      );
      return rows.map((r) => asText(r.v));
    }
    case "LTRIM": {
      const start = Number(args[1]);
      const stop = Number(args[2]);
      await stmt(
        `DELETE FROM kv WHERE k = ?1 AND t = 'l' AND f NOT IN (SELECT f FROM kv WHERE k = ?1 AND t = 'l' AND (exp IS NULL OR exp > ?2) ORDER BY f LIMIT ?3 OFFSET ?4)`,
        args[0],
        now,
        stop - start + 1,
        start,
      ).run();
      return "OK";
    }
    case "PUBLISH":
      return 0;
    default:
      throw new Error(`${cmd} isn't supported on D1`);
  }
}

const api = {
  send,
  get,
  async getBuffer(k) {
    const row = await first(
      `SELECT v FROM kv WHERE k = ? AND f = '' AND ${LIVE}`,
      k,
      Date.now(),
    );
    return row ? asBuffer(row.v) : null;
  },
  async getdel(k) {
    const row = await first(
      "DELETE FROM kv WHERE k = ? AND f = '' RETURNING v, exp",
      k,
    );
    if (!row || (row.exp != null && row.exp <= Date.now())) return null;
    return asText(row.v);
  },
  set: (k, v) => setCommand([k, v]),
  del,
  exists: async (...keys) => (await exists(keys)) > 0,
  unlink: del,
  async incr(k) {
    const now = Date.now();
    const row = await first(
      "INSERT INTO kv (k, f, t, v, exp) VALUES (?1, '', 's', '1', NULL) ON CONFLICT (k, f) DO UPDATE SET v = CASE WHEN kv.exp IS NOT NULL AND kv.exp <= ?2 THEN '1' ELSE CAST(CAST(kv.v AS INTEGER) + 1 AS TEXT) END, exp = CASE WHEN kv.exp IS NOT NULL AND kv.exp <= ?2 THEN NULL ELSE kv.exp END RETURNING v",
      k,
      now,
    );
    return Number(asText(row?.v)) || 0;
  },
  expire,
  async mget(...keys) {
    const list = flat(keys);
    const now = Date.now();
    const rows = await all(
      `SELECT k, v FROM kv WHERE f = '' AND ${LIVE} AND k IN (${list.map(() => "?").join(", ")})`,
      now,
      ...list,
    );
    const found = new Map(rows.map((r) => [r.k, asText(r.v)]));
    return list.map((k) => found.get(k) ?? null);
  },
  async sadd(k, ...members) {
    const now = Date.now();
    await batch(
      flat(members).map((m) => stmt(inheritExp("z"), k, String(m), "", now)),
    );
    return flat(members).length;
  },
  async srem(k, ...members) {
    const list = flat(members);
    await batch(
      list.map((m) =>
        stmt("DELETE FROM kv WHERE k = ? AND f = ? AND t = 'z'", k, String(m)),
      ),
    );
    return list.length;
  },
  async smembers(k) {
    const rows = await all(
      `SELECT f FROM kv WHERE k = ? AND t = 'z' AND ${LIVE}`,
      k,
      Date.now(),
    );
    return rows.map((r) => r.f);
  },
  async sismember(k, m) {
    return !!(await first(
      `SELECT 1 AS x FROM kv WHERE k = ? AND f = ? AND t = 'z' AND ${LIVE}`,
      k,
      String(m),
      Date.now(),
    ));
  },
  async hget(k, f) {
    const row = await first(
      `SELECT v FROM kv WHERE k = ? AND f = ? AND t = 'h' AND ${LIVE}`,
      k,
      String(f),
      Date.now(),
    );
    return row ? asText(row.v) : null;
  },
  hmget,
  hincrby,
  scard: (k) => count(k, "z"),
  hmset: (k, pairs) =>
    hset(
      k,
      Array.isArray(pairs) ? pairs : Object.entries(pairs ?? {}).flat(),
    ).then(() => "OK"),
  async hdel(k, ...fields) {
    const list = flat(fields);
    await batch(
      list.map((f) =>
        stmt("DELETE FROM kv WHERE k = ? AND f = ? AND t = 'h'", k, String(f)),
      ),
    );
    return list.length;
  },
  close() {},
};

export const db = api;
export const hgetall = hgetallObject;

export async function incrWithTtl(k, seconds) {
  const now = Date.now();
  const row = await first(
    "INSERT INTO kv (k, f, t, v, exp) VALUES (?1, '', 's', '1', ?3) ON CONFLICT (k, f) DO UPDATE SET v = CASE WHEN kv.exp IS NOT NULL AND kv.exp <= ?2 THEN '1' ELSE CAST(CAST(kv.v AS INTEGER) + 1 AS TEXT) END, exp = CASE WHEN kv.exp IS NULL OR kv.exp <= ?2 THEN ?3 ELSE kv.exp END RETURNING v",
    k,
    now,
    now + seconds * 1000,
  );
  return Number(asText(row?.v)) || 0;
}

export async function sweep(batchSize = 5000, maxBatches = 20) {
  let deleted = 0;
  for (let i = 0; i < maxBatches; i++) {
    const { meta } = await stmt(
      "DELETE FROM kv WHERE (k, f) IN (SELECT k, f FROM kv WHERE exp IS NOT NULL AND exp <= ? LIMIT ?)",
      Date.now(),
      batchSize,
    ).run();
    deleted += meta.changes;
    if (meta.changes < batchSize) break;
  }
  return deleted;
}
