import { afterAll, describe, expect, test } from "bun:test";
import { scopeOf } from "../src/account/scope.js";
import { createClickhouseStore } from "../src/events/clickhouse.js";
import { createDuckdbStore } from "../src/events/duckdb.js";
import { profileQueries } from "../src/events/profile-queries.js";
import {
  createQueries,
  ExploreError,
  READ_LIMITS,
  scanEvents,
} from "../src/events/queries.js";
import { compileQuery, runQuery } from "../src/events/query-engine.js";
import { normalizeEvent } from "../src/events/schema.js";

const SK = "limits01";
const NOW = Date.now();
const store = await createDuckdbStore({ path: ":memory:" });
await store.insert(
  Array.from({ length: 200 }, (_, i) =>
    normalizeEvent({
      id: `e${i}`,
      ts: NOW - i * 1000,
      site_key: SK,
      type: "account",
      outcome: "pass",
      ip: `10.0.0.${i % 20}`,
      ua: "Mozilla/5.0 x",
      fp: `fp${i % 7}`,
      account: `acc${i % 9}`,
      action: "login:attempt",
      asn: 64500,
      flags: ["signal:new_device"],
      score: 0.5,
    }),
  ),
);
afterAll(() => store.close());

const ctx = { siteKey: SK, from: NOW - 86_400_000, to: NOW + 60_000 };
const SLOW =
  "SELECT count(*) AS n FROM range(4000000) a, range(2000) b WHERE (a.range * b.range) % 7 = 3";
const compile = (spec) =>
  compileQuery(store.dialect, spec, { ...ctx, lists: {} });
const recording = () => {
  const calls = [];
  return {
    calls,
    store: {
      kind: "duckdb",
      dialect: store.dialect,
      query: async (_sql, _params, opts) => {
        calls.push(opts);
        return [];
      },
    },
  };
};

describe("read limits", () => {
  test("a burst of slow reads times out instead of piling up", async () => {
    const started = Date.now();
    const results = await Promise.all(
      Array.from({ length: 14 }, () =>
        store.query(SLOW, {}, { timeoutMs: 300 }).catch((e) => e),
      ),
    );
    expect(results.map((e) => e.status)).toEqual(Array(14).fill(503));
    expect(Date.now() - started).toBeLessThan(3000);
    const after = Date.now();
    expect(await store.query("SELECT 1 AS n", {}, READ_LIMITS)).toEqual([
      { n: 1 },
    ]);
    expect(Date.now() - after).toBeLessThan(1000);
  });

  test("heavy reads run two at a time and give up waiting", async () => {
    let running = 0;
    let peak = 0;
    const slow = {
      kind: "duckdb",
      query: async (_sql, _params, opts) => {
        peak = Math.max(peak, ++running);
        await new Promise((r) => setTimeout(r, 20));
        running--;
        return [opts];
      },
    };
    const out = await Promise.all(
      Array.from({ length: 7 }, () => scanEvents(slow, "SELECT 1", {})),
    );
    expect(out).toEqual(Array(7).fill([READ_LIMITS]));
    expect(peak).toBe(2);
  });

  test("one project can't hold every heavy slot while another waits", async () => {
    await Promise.all([scopeOf("fair-a"), scopeOf("fair-b")]);
    const full = Promise.withResolvers();
    const release = Promise.withResolvers();
    const started = [];
    const slow = {
      kind: "duckdb",
      query: async (sql) => {
        started.push(sql);
        if (started.length === 2) full.resolve();
        await release.promise;
        return [];
      },
    };
    const busy = Array.from({ length: 6 }, () =>
      scanEvents(slow, "a", {}, "fair-a"),
    );
    await full.promise;
    const second = scanEvents(slow, "b", {}, "fair-b");
    release.resolve();
    await Promise.all([...busy, second]);
    expect(started.indexOf("b")).toBe(2);
  });

  test("a full heavy lane answers 503 once the wait runs out", async () => {
    const real = READ_LIMITS.timeoutMs;
    READ_LIMITS.timeoutMs = 30;
    const stuck = {
      kind: "duckdb",
      query: () => new Promise((r) => setTimeout(() => r([]), 120)),
    };
    try {
      const held = [0, 1].map(() => scanEvents(stuck, "SELECT 1", {}));
      const late = await scanEvents(stuck, "SELECT 1", {}).catch((e) => e);
      expect(late.status).toBe(503);
      expect(late.message).toMatch(/busy/);
      await Promise.all(held);
      expect(await scanEvents(stuck, "SELECT 1", {})).toEqual([]);
    } finally {
      READ_LIMITS.timeoutMs = real;
    }
  });

  test("heavy reads leave room for light ones", async () => {
    const real = READ_LIMITS.timeoutMs;
    READ_LIMITS.timeoutMs = 500;
    try {
      const heavy = Array.from({ length: 6 }, () =>
        scanEvents(store, SLOW, {}).catch((e) => e),
      );
      const started = Date.now();
      const [row] = await store.query("SELECT 1 AS n", {}, { timeoutMs: 400 });
      expect(row.n).toBe(1);
      expect(Date.now() - started).toBeLessThan(400);
      const failed = await Promise.all(heavy);
      expect(failed.map((e) => e.status)).toEqual(Array(6).fill(503));
      expect(failed.filter((e) => /busy/.test(e.message))).toHaveLength(4);
    } finally {
      READ_LIMITS.timeoutMs = real;
    }
  });

  test("dashboard and explore queries carry the query limits", async () => {
    const a = recording();
    const q = createQueries(a.store);
    await q.firstEventTs(SK);
    expect(a.calls).toEqual([READ_LIMITS]);
    a.calls.length = 0;
    await q.exploreCount(ctx, null, {});
    expect(a.calls).toEqual([READ_LIMITS]);
    a.calls.length = 0;
    await q.explore(ctx, { groupBy: "ip", chart: "top", bucket: 3_600_000 });
    expect(a.calls.length).toBeGreaterThan(2);
    for (const opts of a.calls) expect(opts).toEqual(READ_LIMITS);
    const b = recording();
    await profileQueries(b.store).asnNames({ siteKey: SK, to: NOW }, [64500]);
    expect(b.calls.length).toBeGreaterThan(0);
    for (const opts of b.calls) expect(opts.timeoutMs).toBe(15_000);
  });

  test("the store can't read files", async () => {
    const err = await store
      .query("SELECT * FROM read_csv('/etc/hosts')")
      .catch((e) => e);
    expect(err.message).toMatch(/disabled by configuration/);
  });

  test("clickhouse reads are read-only and bounded", async () => {
    const seen = [];
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => {
      seen.push(new URL(url).searchParams);
      return new Response('{"data":[]}');
    };
    try {
      const ch = createClickhouseStore({ url: "http://clickhouse.test" });
      await ch.query("SELECT 1");
      await ch.query("SELECT 1", {}, READ_LIMITS);
      await ch.query("SELECT {p0:String}", { p0: "a\\b\tc\nd" });
    } finally {
      globalThis.fetch = real;
    }
    expect(seen[0].get("readonly")).toBe("2");
    expect(seen[1].get("readonly")).toBe("2");
    expect(seen[1].get("max_execution_time")).toBe("15");
    expect(seen[1].get("max_memory_usage")).toBe(String(2 * 1024 ** 3));
    expect(seen[2].get("param_p0")).toBe("a\\\\b\\tc\\nd");
  });
});

describe("query cost", () => {
  const scans = Array.from({ length: 20 }, (_, i) => ({
    $or: [
      { field: "ua", op: "regex", value: `(a|b)*c${i}` },
      { field: "ua", op: "contains", value: `zz${i}` },
    ],
  }));

  test("filters inside aggregates add weight", () => {
    const plain = compile({ select: [{ agg: "count" }] });
    expect(plain.weight).toBe(1);
    const heavy = compile({
      select: Array.from({ length: 20 }, (_, i) => ({
        agg: "rate",
        as: `r${i}`,
        where: { $and: scans },
      })),
    });
    expect(heavy.weight).toBe(1 + 20 * 40 * 0.5);
    expect(heavy.reasons).toEqual([
      "a regex filter in rate",
      "a contains filter in rate",
    ]);
  });

  test("top pays for the filter it repeats", () => {
    const where = { field: "ua", op: "contains", value: "x" };
    const flat = compile({ where, groupBy: ["country"] });
    const top = compile({ where, groupBy: [{ top: "country", n: 3 }] });
    expect(top.weight - flat.weight).toBe(1.5);
  });

  test("a heavy aggregate is refused before it runs", async () => {
    const big = { ...store, query: async () => [{ n: 1_500_000 }] };
    const err = await runQuery(
      big,
      {
        select: ["a", "b", "c"].map((as) => ({
          agg: "rate",
          as,
          where: { $and: scans },
        })),
      },
      { ...ctx, lists: {} },
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ExploreError);
    expect(err.message).toMatch(/a regex filter in rate/);
  });
});

describe("query input", () => {
  test("offset must be a whole number from 0", async () => {
    for (const offset of [-5, 1.5, "1; DROP TABLE events", 100_001])
      expect(() => compile({ limit: 2, offset })).toThrow(ExploreError);
    const out = await runQuery(
      store,
      { limit: 2, offset: 3 },
      { ...ctx, lists: {} },
    );
    expect(out.rows.map((r) => r.id)).toEqual(["e3", "e4"]);
  });

  test("inherited object keys aren't steps or sorts", async () => {
    for (const every of ["constructor", "__proto__", "toString"])
      expect(() => compile({ groupBy: [{ bucket: "time", every }] })).toThrow(
        ExploreError,
      );
    const q = createQueries(store);
    const base = await q.explore(ctx, { groupBy: "ip" });
    const odd = await q.explore(ctx, { groupBy: "ip", sort: "constructor" });
    expect(odd.rows).toEqual(base.rows);
    expect(base.rows.length).toBe(20);
    const dir = await q.accountDirectory(ctx, {
      sort: "constructor",
      since: ctx.from,
    });
    expect(dir.rows.length).toBe(9);
    const p = profileQueries(store);
    const users = await p.entities(ctx, {
      kind: "constructor",
      sort: "constructor",
      preset: "constructor",
    });
    expect(users.rows.length).toBe(9);
  });

  test("a regex the store can't run is a 400", async () => {
    for (const value of ["(?<=a)b", "(?=a)b", "(a)\\1", "(?<n>a)", "\\u0041"]) {
      const err = await runQuery(
        store,
        { where: { field: "ua", op: "regex", value } },
        { ...ctx, lists: {} },
      ).catch((e) => e);
      expect(err).toBeInstanceOf(ExploreError);
      expect(err.message).toMatch(/can't run/);
    }
    const ok = await runQuery(
      store,
      { where: { field: "ua", op: "regex", value: "^Mozilla/\\d" }, limit: 1 },
      { ...ctx, lists: {} },
    );
    expect(ok.rows).toHaveLength(1);
  });

  test("a number filter too big for the column is a 400", async () => {
    for (const value of [1e300, -1e300, 2 ** 60]) {
      const err = await runQuery(
        store,
        { where: { field: "asn", op: "eq", value } },
        { ...ctx, lists: {} },
      ).catch((e) => e);
      expect(err).toBeInstanceOf(ExploreError);
    }
  });
});
