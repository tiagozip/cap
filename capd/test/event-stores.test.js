import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDuckdbStore } from "../src/events/duckdb.js";
import { profileQueries } from "../src/events/profile-queries.js";
import { createQueries, ExploreError } from "../src/events/queries.js";
import { normalizeEvent } from "../src/events/schema.js";

const MIGRATIONS = join(import.meta.dir, "../../workers/migrations");
const CLICKHOUSE_URL = process.env.TEST_CLICKHOUSE_URL;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 20, 12, 0, 0);
const SK = "storetest01";

const rand = (() => {
  let s = 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
})();
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

const ACCOUNTS = Array.from({ length: 14 }, (_, i) =>
  (0xa1b2c3d4e5 + i * 7919).toString(16).slice(0, 10),
);
const FPS = Array.from(
  { length: 9 },
  (_, i) => `fp${(i * 104729).toString(36)}`,
);
const PLACES = [
  ["US", "Ashburn", 39.04, -77.49, 14618, "Amazon.com, Inc."],
  ["DE", "Berlin", 52.52, 13.4, 3320, "Deutsche Telekom AG"],
  ["BR", "Sao Paulo", -23.55, -46.63, 28573, "Claro NXT"],
  ["FR", "Paris", 48.86, 2.35, 3215, "Orange S.A."],
  ["", "", null, null, 0, ""],
];
const ACTIONS = [
  "login:attempt",
  "login:attempt",
  "login:attempt",
  "login:succeeded",
  "login:succeeded",
  "login:failed",
  "login:failed:unknown_account",
  "signup:attempt",
  "signup:succeeded",
  "login:stepup",
  "login:trusted",
  "transaction:succeeded",
  "password_reset_request:attempt",
];
const FLAGS = [
  "signal:new_device",
  "signal:new_country",
  "signal:impossible_travel",
  "signal:vpn_access",
  "account:new_network_after_failures",
  "account:credential_stuffing",
  "account:proof",
  "account_observe:challenge",
  "factor:totp",
  "method:password",
  "method:passkey",
  "rule:block_tor",
];

const seed = () => {
  const rows = [];
  for (let i = 0; i < 420; i++) {
    const ts = NOW - 14 * DAY + Math.floor((i / 420) * 14 * DAY) + i;
    const [country, city, lat, lon, asn, asnOrg] = pick(PLACES);
    const account = rand() < 0.75;
    const action = pick(ACTIONS);
    const flags = FLAGS.filter(() => rand() < 0.18);
    const outcome = account
      ? pick(["pass", "pass", "pass", "challenge", "block"])
      : pick(["pass", "pass", "fail", "block", "limit"]);
    const token = rand() < 0.6 ? `tok${i % 90}` : "";
    rows.push(
      normalizeEvent({
        id: `ev${String(i).padStart(5, "0")}`,
        ts,
        site_key: i % 23 === 0 ? "otherkey01" : SK,
        type: account ? "account" : pick(["challenge", "redeem", "siteverify"]),
        outcome,
        reason:
          outcome === "block" ? pick(["rule", "account_many_failures"]) : "",
        ip: `203.0.113.${(i * 37) % 19}`,
        country,
        asn,
        asn_org: asnOrg,
        ua: pick(["Mozilla/5.0 Chrome/131", "Mozilla/5.0 Firefox/133", ""]),
        browser: pick(["Chrome", "Firefox", "Safari"]),
        os: pick(["Windows", "macOS", "Android"]),
        platform: pick(["desktop", "mobile"]),
        origin: "https://shop.example",
        lang: pick(["en-US", "de-DE", "pt-BR"]),
        fp: rand() < 0.9 ? pick(FPS) : "",
        protocol: "hashwx",
        solve_ms: rand() < 0.5 ? Math.floor(rand() * 900) : null,
        score: rand() < 0.7 ? Math.round(rand() * 100) / 100 : null,
        verdict: pick(["human", "bot", ""]),
        agent: rand() < 0.1 ? "GPTBot" : "",
        agent_confidence: "",
        agent_verified: 0,
        flags,
        flag_details: flags.map((f) => `${f}: seen`),
        rule: flags.includes("rule:block_tor") ? "block_tor" : "",
        token_id: token,
        city,
        lat,
        lon,
        account: account ? pick(ACCOUNTS) : "",
        action: account ? action : "",
        risk_ato: account && rand() < 0.8 ? Math.floor(rand() * 101) : null,
        risk_abuse: account && rand() < 0.6 ? Math.floor(rand() * 101) : null,
      }),
    );
  }
  return rows;
};

const ROWS = seed();
const WEEK = { siteKey: SK, from: NOW - 7 * DAY, to: NOW };

const stores = {};
const cleanups = [];

const fakeD1 = (sqlite) => {
  const exec = (sql, args) => {
    const real = sql.replace(/\?(\d+)/g, (m, n) =>
      typeof args[n - 1] === "number" ? `CAST(${m} AS REAL)` : m,
    );
    const stmt = sqlite.query(real);
    if (/^\s*(SELECT|WITH)\b/i.test(sql))
      return { results: stmt.all(...args), meta: { changes: 0 } };
    const res = stmt.run(...args);
    return { results: [], meta: { changes: res.changes } };
  };
  const prepare = (sql, args = []) => ({
    bind: (...next) => prepare(sql, next),
    all: async () => exec(sql, args),
    run: async () => exec(sql, args),
    first: async () => exec(sql, args).results[0] ?? null,
    exec: () => exec(sql, args),
  });
  return {
    prepare,
    batch: async (stmts) =>
      sqlite.transaction(() => stmts.map((s) => s.exec()))(),
  };
};

const migrations = () =>
  readdirSync(MIGRATIONS)
    .filter((n) => n.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS, f), "utf8"));

const workerdD1 = async () => {
  const wrangler = await import(process.env.TEST_WRANGLER || "wrangler").catch(
    () => null,
  );
  if (!wrangler?.getPlatformProxy) return null;
  const dir = mkdtempSync(join(tmpdir(), "cap-d1-"));
  writeFileSync(
    join(dir, "wrangler.json"),
    JSON.stringify({
      name: "cap-store-test",
      compatibility_date: "2026-11-01",
      d1_databases: [
        { binding: "DB", database_name: "events", database_id: "test" },
      ],
    }),
  );
  const proxy = await wrangler.getPlatformProxy({
    configPath: join(dir, "wrangler.json"),
    persist: { path: join(dir, "state") },
  });
  cleanups.push(async () => {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = proxy.env.DB;
  for (const sql of migrations())
    for (const stmt of sql.split(";").filter((x) => x.trim()))
      await db.prepare(stmt).run();
  return db;
};

const openD1 = async () => {
  let db = await workerdD1();
  if (!db) {
    const sqlite = new Database(":memory:");
    for (const sql of migrations()) sqlite.exec(sql);
    cleanups.push(() => sqlite.close());
    db = fakeD1(sqlite);
  }
  mock.module("cloudflare:workers", () => ({ env: { DB: db } }));
  const { openStore } = await import("../src/workers/event-store.js");
  return openStore();
};

const openClickhouse = async () => {
  const { createClickhouseStore } = await import("../src/events/clickhouse.js");
  const database = `cap_store_test_${process.pid}`;
  const store = createClickhouseStore({ url: CLICKHOUSE_URL, database });
  await store.init();
  cleanups.push(() =>
    fetch(`${CLICKHOUSE_URL.replace(/\/+$/, "")}/`, {
      method: "POST",
      body: `DROP DATABASE IF EXISTS ${database}`,
    }),
  );
  return store;
};

beforeAll(async () => {
  const duck = await createDuckdbStore({ path: ":memory:" });
  cleanups.push(() => duck.close());
  stores.duckdb = duck;
  if (existsSync(MIGRATIONS)) stores.d1 = await openD1();
  if (CLICKHOUSE_URL) stores.clickhouse = await openClickhouse();
  for (const store of Object.values(stores)) await store.insert(ROWS);
}, 60_000);

afterAll(async () => {
  for (const fn of cleanups.reverse()) await fn();
});

const canon = (v) => {
  if (v == null) return null;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number") return Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) {
    const items = v.map(canon);
    const keyed = items.map((x) => [JSON.stringify(x), x]);
    return keyed.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, x]) => x);
  }
  if (typeof v === "object")
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, canon(x)]),
    );
  return v;
};

const list = {
  name: "watch",
  items: {
    ip: ["203.0.113.4"],
    account: [ACCOUNTS[2]],
    asn: [3320],
    org: ["orange s.a."],
    ua: ["firefox"],
    origin: ["shop.example"],
    lang: ["pt"],
  },
};
const lists = { [list.name]: list.items };

const explore =
  (opts) =>
  ({ q }) =>
    q.explore(WEEK, { bucket: 6 * HOUR, lists, ...opts });
const leaf = (field, op, value) => ({ field, op, value });

const ACCOUNT_CASES = {
  accountTotals: ({ p }) => p.accountTotals(WEEK, 100),
  "entity account": ({ p }) =>
    p.entity({ ...WEEK, field: "account", value: ACCOUNTS[1] }),
  "entity fp": ({ p }) => p.entity({ ...WEEK, field: "fp", value: FPS[2] }),
  "entity ip": ({ p }) =>
    p.entity({ ...WEEK, field: "ip", value: "203.0.113.4" }),
  "insight login": ({ p }) => p.insight(WEEK, "login", 6 * HOUR),
  "insight signup": ({ p }) => p.insight(WEEK, "signup", DAY),
  "risk 70": ({ p }) => p.risk(WEEK),
  "risk 30": ({ p }) => p.risk(WEEK, { threshold: 30, limit: 20 }),
  "risk series": ({ p }) => p.risk(WEEK, { bucketMs: 6 * HOUR }),
  "entities sort users ip": ({ p }) =>
    p.entities(WEEK, { kind: "ip", sort: "users", limit: 5 }),
  ...Object.fromEntries(
    ["user", "device", "ip"].flatMap((kind) =>
      ["all", "risky", "new", "challenged", "denied", "failed"].map(
        (preset) => [
          `entities ${kind} ${preset}`,
          ({ p }) => p.entities(WEEK, { kind, preset, threshold: 40 }),
        ],
      ),
    ),
  ),
  ...Object.fromEntries(
    ["last", "first", "risk", "events", "users", "devices", "ips"].map(
      (sort) => [
        `entities sort ${sort}`,
        ({ p }) => p.entities(WEEK, { sort, limit: 5, offset: 2 }),
      ],
    ),
  ),
  "entities keys": ({ p }) => p.entities(WEEK, { keys: ACCOUNTS.slice(0, 4) }),
  "entities prefix": ({ p }) =>
    p.entities(WEEK, { kind: "ip", prefix: "203.0.113.1" }),
  signals: ({ p }) => p.signals(WEEK, 6 * HOUR),
  "latestScores account": ({ p }) => p.latestScores(WEEK, "account", ACCOUNTS),
  "latestScores fp": ({ p }) => p.latestScores(WEEK, "fp", FPS),
  flagCounts: ({ p }) => p.flagCounts(WEEK),
  "flagCounts ip": ({ p }) =>
    p.flagCounts({ ...WEEK, field: "ip", value: "203.0.113.4" }),
  tokenScores: ({ p }) => p.tokenScores(SK, ["tok1", "tok2", "tok40"], 0),
  signalDetail: ({ p }) =>
    p.signalDetail?.(WEEK, "signal:new_device", 6 * HOUR) ?? null,
  placeBefore: ({ p }) =>
    p.placeBefore?.(SK, {
      account: ACCOUNTS[4],
      ts: WEEK.to,
      city: "Nowhere",
      country: "ZZ",
    }) ?? null,
  "scoreMoments account": ({ p }) =>
    p.scoreMoments?.(
      { ...WEEK, field: "account", value: ACCOUNTS[4] },
      { tokens: ["tok3", "tok7", "tok12", "tok50"] },
    ) ?? null,
  "scoreMoments fp": ({ p }) =>
    p.scoreMoments?.(
      { ...WEEK, field: "fp", value: FPS[1] },
      { threshold: 40 },
    ) ?? null,
  eventFacets: ({ p }) => p.eventFacets?.(WEEK) ?? null,
  "eventFacets account": ({ p }) =>
    p.eventFacets?.({ ...WEEK, field: "account", value: ACCOUNTS[5] }) ?? null,
  accounts: ({ q }) => q.accounts(WEEK, 6 * HOUR),
  accountIds: ({ q }) => q.accountIds(WEEK),
  accountDirectory: ({ q }) =>
    q.accountDirectory(WEEK, { since: NOW - DAY, sort: "failed" }),
  accountFlags: ({ q }) => q.accountFlags(WEEK, ACCOUNTS),
  accountTimeline: ({ q }) => q.accountTimeline(WEEK, ACCOUNTS[3]),
  accountScope: async ({ q }) => {
    const { agents, ips, ...rest } = await q.accountScope(WEEK, 6 * HOUR);
    return { ...rest, agents: agents.length, ips: ips.length };
  },
};

const EXPLORE_CASES = {
  ...Object.fromEntries(
    ["203.0.113.1", "firefox", "FIREFOX", "%", "203_0", "Chrome/1%"].map(
      (text) => [
        `event search ${text}`,
        async ({ q }) => {
          const { events } = await q.list({ ...WEEK, q: text }, { limit: 200 });
          return events.map((e) => e.id).sort();
        },
      ],
    ),
  ),
  "explore events": explore({}),
  "explore page": explore({ page: 1, pageSize: 20 }),
  ...Object.fromEntries(
    [
      "account",
      "fp",
      "ip",
      "country",
      "asn",
      "browser",
      "os",
      "action",
      "outcome",
      "rule",
    ].map((groupBy) => [
      `explore group ${groupBy}`,
      explore({ groupBy, sort: "events" }),
    ]),
  ),
  ...Object.fromEntries(
    ["users", "devices", "ips", "last", "ato", "abuse"].map((sort) => [
      `explore group sort ${sort}`,
      explore({ groupBy: "account", sort }),
    ]),
  ),
  ...Object.fromEntries(
    ["type", "country", "asn", "flag", "signal", "action"].map((field) => [
      `explore split ${field}`,
      explore({ split: { field, limit: 4 } }),
    ]),
  ),
  ...Object.fromEntries(
    ["action", "asn", "flag", "signal", "country"].map((field) => [
      `explore top ${field}`,
      explore({ chart: "top", split: { field } }),
    ]),
  ),
  "explore top default": explore({ chart: "top" }),
  "explore geo": explore({ chart: "geo" }),
  "explore heatmap utc": explore({ chart: "heatmap" }),
  "explore heatmap tz": explore({ chart: "heatmap", tz: "America/Sao_Paulo" }),
  "explore list on": explore({ filter: leaf("list", "on", "watch") }),
  "explore list noton": explore({
    filter: leaf("list", "noton", "watch"),
    groupBy: "ip",
  }),
  ...Object.fromEntries(
    [
      ["eq", "country", "US"],
      ["neq", "country", "US"],
      ["in", "country", ["US", "DE"]],
      ["nin", "country", ["US", "DE"]],
      ["contains", "asn_org", "telekom"],
      ["ncontains", "ua", "chrome"],
      ["starts", "ip", "203.0.113.1"],
      ["ends", "action", "succeeded"],
      ["regex", "action", "^login:(fail|succ)"],
      ["exists", "city", true],
      ["exists", "city", false],
    ].map(([op, field, value]) => [
      `explore filter ${field} ${op}`,
      explore({ filter: leaf(field, op, value), groupBy: "country" }),
    ]),
  ),
  ...Object.fromEntries(
    [
      ["eq", "asn", 3320],
      ["in", "asn", [3320, 3215]],
      ["gt", "score", 50],
      ["lt", "score", 50],
      ["between", "score", [20, 60]],
      ["eq", "score", 37],
      ["gt", "risk_ato", 60],
      ["between", "risk_abuse", [10, 50]],
      ["exists", "risk_ato", false],
      ["exists", "solve_ms", true],
      ["between", "ts", [NOW - 3 * DAY, NOW - DAY]],
    ].map(([op, field, value]) => [
      `explore number ${field} ${op}`,
      explore({ filter: leaf(field, op, value) }),
    ]),
  ),
  ...Object.fromEntries(
    [
      ["eq", "signal", "new_device"],
      ["neq", "flag", "account:proof"],
      ["in", "signal", ["vpn_access", "new_country"]],
      ["nin", "flag", ["method:password"]],
      ["contains", "signal", "travel"],
      ["contains", "flag", "network"],
      ["starts", "flag", "factor:"],
      ["exists", "signal", true],
      ["exists", "flag", false],
    ].map(([op, field, value]) => [
      `explore flag ${field} ${op}`,
      explore({ filter: leaf(field, op, value), groupBy: "fp" }),
    ]),
  ),
  "explore tree": explore({
    filter: {
      $and: [
        leaf("type", "eq", "account"),
        {
          $or: [
            leaf("signal", "eq", "new_device"),
            leaf("risk_ato", "gt", 70),
            { ...leaf("country", "eq", "BR"), off: true },
          ],
        },
      ],
    },
    groupBy: "account",
    split: { field: "outcome" },
  }),
  exploreCount: ({ q }) =>
    q.exploreCount(WEEK, leaf("signal", "eq", "new_device"), lists),
};

const run = async (store, fn) =>
  fn({ q: createQueries(store), p: profileQueries(store) });

const AVAILABLE = { d1: existsSync(MIGRATIONS), clickhouse: !!CLICKHOUSE_URL };
const UNSUPPORTED = { d1: new Set(["explore filter action regex"]) };

describe.each(["d1", "clickhouse"])("%s event store", (name) => {
  const cases = { ...ACCOUNT_CASES, ...EXPLORE_CASES };
  for (const [label, fn] of Object.entries(cases)) {
    test.skipIf(!AVAILABLE[name])(`${label} matches DuckDB`, async () => {
      if (UNSUPPORTED[name]?.has(label))
        return expect(run(stores[name], fn)).rejects.toThrow(ExploreError);
      const want = await run(stores.duckdb, fn);
      const got = await run(stores[name], fn);
      expect(canon(got)).toEqual(canon(want));
    });
  }
});

describe.each(["duckdb", "clickhouse", "d1"])("%s totals", (name) => {
  const has = name === "duckdb" || AVAILABLE[name];
  test.skipIf(!has)(
    "the summary doesn't count events without a pawprint as a visitor",
    async () => {
      const q = createQueries(stores[name]);
      const seen = (col) =>
        new Set(ROWS.map((r) => r[col]).filter(Boolean)).size;
      const summary = await q.summary({ siteKey: SK, from: 0, to: NOW + DAY });
      expect(ROWS.some((r) => !r.fp)).toBe(true);
      expect(summary.clients).toBe(seen("fp"));
      expect(summary.ips).toBe(seen("ip"));
    },
  );

  test.skipIf(!has)(
    "a login that failed counts as failed, even though Cap let it through",
    async () => {
      const siteKey = "failedlogins";
      const event = (id, action, outcome) =>
        normalizeEvent({
          id,
          ts: NOW - HOUR,
          site_key: siteKey,
          type: "account",
          outcome,
          action,
          account: "a1b2c3d4e5",
        });
      await stores[name].insert([
        event("fl-tried", "login:attempt", "pass"),
        event("fl-wrong", "login:failed:bad_password", "pass"),
        event("fl-plain", "signup:failed", "pass"),
        event("fl-in", "login:succeeded", "pass"),
        event("fl-blocked", "login:attempt", "block"),
        event("fl-stopped", "login:failed", "block"),
      ]);
      const q = createQueries(stores[name]);
      const ctx = { siteKey, from: NOW - DAY, to: NOW };
      expect(await q.summary(ctx)).toMatchObject({
        total: 6,
        passed: 2,
        rejected: 2,
        blocked: 2,
        failed: 0,
      });
      const series = await q.series(ctx, DAY);
      expect(Object.fromEntries(series.map((r) => [r.outcome, r.n]))).toEqual({
        pass: 2,
        fail: 2,
        block: 2,
      });

      const found = async (value, neg = false) => {
        const { events } = await q.list({
          ...ctx,
          filters: [{ field: "outcome", value, neg }],
          limit: 20,
        });
        return events.map((e) => e.id).toSorted();
      };
      expect(await found("fail")).toEqual(["fl-plain", "fl-wrong"]);
      expect(await found("pass")).toEqual(["fl-in", "fl-tried"]);
      expect(await found("allowed")).toEqual(["fl-in", "fl-tried"]);
      expect(await found("fail", true)).toHaveLength(4);
      expect((await q.get(siteKey, "fl-wrong")).outcome).toBe("fail");
      expect((await q.get(siteKey, "fl-stopped")).outcome).toBe("block");

      const tree = { $and: [{ field: "outcome", op: "in", value: ["fail"] }] };
      expect(await q.exploreCount(ctx, tree)).toBe(2);
      const top = await q.top(ctx, "outcome");
      expect(top.find((r) => r.value === "fail").n).toBe(2);
      const grouped = await q.explore(ctx, {
        filter: null,
        groupBy: "outcome",
        page: 0,
        pageSize: 10,
        sort: "events",
      });
      expect(
        Object.fromEntries(grouped.rows.map((r) => [r.value, r.events])),
      ).toEqual({ pass: 2, fail: 2, block: 2 });
      expect(grouped.total).toBe(3);
    },
  );

  test.skipIf(!has)("one query counts every site by the hour", async () => {
    const q = createQueries(stores[name]);
    const from = NOW - 3 * DAY;
    const rows = await q.bySite({ from, to: NOW, bucketMs: HOUR });
    const count = (siteKey, match) =>
      ROWS.filter(
        (r) => r.site_key === siteKey && r.ts >= from && r.ts < NOW && match(r),
      ).length;
    for (const siteKey of [SK, "otherkey01"]) {
      const mine = rows.filter((r) => r.site_key === siteKey);
      expect(mine.every((r) => r.b % HOUR === 0)).toBe(true);
      expect(mine.reduce((n, r) => n + r.solved, 0)).toBe(
        count(siteKey, (r) => r.type === "redeem" && r.outcome === "pass"),
      );
    }
    const totals = await q.bySite({ from, to: NOW });
    expect(totals.find((r) => r.site_key === SK).solved).toBe(
      count(SK, (r) => r.type === "redeem" && r.outcome === "pass"),
    );
  });

  test.skipIf(!has)(
    "sites whose solves never reach siteverify are listed",
    async () => {
      const siteKey = "uncheckedsites";
      const event = (origin, type, i, ago) =>
        normalizeEvent({
          id: `us-${origin}-${type}-${i}`,
          ts: NOW - ago,
          site_key: siteKey,
          type,
          outcome: "pass",
          origin: type === "redeem" ? origin : "",
          token_id: `${origin}-${i}`,
        });
      const solves = (origin, n, ago = 5 * HOUR) =>
        Array.from({ length: n }, (_, i) => event(origin, "redeem", i, ago));
      await stores[name].insert([
        ...solves("forgotten.example", 30),
        ...solves("checked.example", 40),
        event("checked.example", "siteverify", 3, 4 * HOUR),
        ...solves("small.example", 19),
        ...solves("fresh.example", 50, HOUR),
        ...solves("old.example", 50, 3 * DAY),
      ]);
      const q = createQueries(stores[name]);
      expect(await q.uncheckedSites({ siteKey, now: NOW })).toEqual([
        { origin: "forgotten.example", solved: 30 },
      ]);
    },
  );
});

describe.each(["duckdb", "clickhouse", "d1"])("bots on %s", (name) => {
  test.skipIf(name === "clickhouse" && !CLICKHOUSE_URL)(
    "tells tools apart by their marks and ignores weak ones",
    async () => {
      const siteKey = `bots${name}`;
      const solve = (flags, extra, ago = HOUR) =>
        normalizeEvent({
          id: `${siteKey}-${Math.round(rand() * 1e12)}`,
          ts: NOW - ago,
          site_key: siteKey,
          type: "redeem",
          outcome: "block",
          asn: 14618,
          asn_org: "Amazon.com, Inc.",
          browser: "Chrome",
          os: "Windows",
          flags,
          ...extra,
        });
      await stores[name].insert([
        solve(["webdriver_true", "headless_token"], { ip: "1.1.1.1" }),
        solve(["headless_token", "os_mismatch", "webdriver_true"], {
          ip: "1.1.1.2",
          os: "Linux",
          outcome: "pass",
        }),
        solve(["webdriver_true", "headless_token"], {}, 40 * DAY),
        solve(["headless_token"], { asn: 24940, asn_org: "Hetzner" }),
        solve(["cdp_console_trap", "software_renderer"], {}),
        solve([], { outcome: "pass" }),
        solve(["stealth_descriptors"], { ip: "1.1.1.3", outcome: "pass" }),
        solve(["stealth_descriptors"], { ip: "1.1.1.3", outcome: "pass" }),
        solve(["geometry_quantized", "native_tamper"], { ip: "1.1.1.5" }),
        ...Array.from({ length: 10 }, () =>
          solve(["geometry_quantized"], { ip: "1.1.1.4", outcome: "pass" }),
        ),
      ]);
      const q = createQueries(stores[name]);
      const ctx = { siteKey, from: NOW - 7 * DAY, to: NOW };
      const r = await q.bots(ctx, NOW - 90 * DAY);
      expect(
        r.totals.map(({ id, n, passed, ips }) => [id, n, passed, ips]),
      ).toEqual([
        ["40000", 10, 10, 1],
        ["5", 2, 1, 2],
        ["4", 1, 0, 0],
        ["44000", 1, 0, 1],
      ]);
      expect(r.guises.filter((g) => g.id === "5")).toHaveLength(2);
      const daily = r.days.filter((d) => d.id === "5");
      expect(daily).toHaveLength(2);
      expect(daily.reduce((a, d) => a + d.passed, 0)).toBe(
        r.seen.find((s) => s.id === "5").passed,
      );
      expect(r.seen.find((s) => s.id === "5").before).toBe(NOW - 40 * DAY);
      expect(r.seen.find((s) => s.id === "4").before).toBeNull();
      expect(r.seen.find((s) => s.id === "5")).toMatchObject({
        n: 3,
        passed: 1,
      });
      const filtered = await q.list({
        ...ctx,
        filters: [{ field: "bot", value: "5" }],
      });
      expect(filtered.events).toHaveLength(2);
      const none = await q.list({
        ...ctx,
        filters: [{ field: "bot", value: "10" }],
      });
      expect(none.events).toHaveLength(0);
    },
  );

  test.skipIf(name === "clickhouse" && !CLICKHOUSE_URL)(
    "counts what a block rule stopped and compares both sides of it",
    async () => {
      const siteKey = `blocks${name}`;
      const tried = (flags, daysAgo, extra) =>
        normalizeEvent({
          id: `${siteKey}-${Math.round(rand() * 1e12)}`,
          ts: NOW - daysAgo * DAY,
          site_key: siteKey,
          type: "redeem",
          outcome: "pass",
          asn: 14618,
          flags,
          ...extra,
        });
      const bot = ["webdriver_true", "headless_token"];
      const other = ["webdriver_stripped"];
      const stopped = { outcome: "block", rule: "stop-it" };
      await stores[name].insert([
        tried(bot, 9),
        tried(bot, 6),
        tried(bot, 5.5, { outcome: "block", rule: "older-rule" }),
        tried(bot, 4.5, stopped),
        tried(bot, 3, stopped),
        tried(bot, 2, { ...stopped, rule: "another" }),
        tried(bot, 1, { rule: "stop-it" }),
        tried(other, 2, stopped),
        tried(other, 40, stopped),
        tried(["headless_token"], 1, stopped),
      ]);
      const q = createQueries(stores[name]);
      const ctx = { siteKey, from: NOW - 90 * DAY, to: NOW };
      const rows = await q.botBlocks(ctx, [
        { id: "5", rule: "stop-it", from: NOW - 5 * DAY, days: 3 },
        { id: "2", rule: "stop-it", from: NOW - 90 * DAY, days: 0 },
      ]);
      expect(rows.sort((a, b) => b.id - a.id)).toEqual([
        {
          id: "5",
          stopped: 2,
          last: NOW - DAY,
          before: { n: 2, passed: 1 },
          after: { n: 2, passed: 0 },
        },
        {
          id: "2",
          stopped: 2,
          last: NOW - 2 * DAY,
          before: { n: 0, passed: 0 },
          after: { n: 0, passed: 0 },
        },
      ]);
      const many = Array.from({ length: 40 }, (_, i) => ({
        id: ((i << 5) | 5).toString(16),
        rule: `rule-${i}`,
        from: NOW - 5 * DAY,
        days: 3,
      }));
      expect(await q.botBlocks(ctx, many)).toHaveLength(1);
      expect(await q.botNetworks(ctx, ["5", "2", "4"])).toHaveLength(3);
      expect(await q.botBlocks(ctx, [])).toEqual([]);
    },
  );
});

test("an insight reads the events table 3 times", async () => {
  const { duckdb } = stores;
  let reads = 0;
  const counted = {
    dialect: duckdb.dialect,
    query: (sql, ...rest) => {
      reads += sql.match(/FROM events\b/g)?.length ?? 0;
      return duckdb.query(sql, ...rest);
    },
  };
  await profileQueries(counted).insight(WEEK, "login", 6 * HOUR);
  expect(reads).toBe(3);
});

test("the seeded data reaches every query", async () => {
  const p = profileQueries(stores.duckdb);
  const users = await p.entities(WEEK, { preset: "risky", threshold: 40 });
  const entity = await p.entity({
    ...WEEK,
    field: "account",
    value: ACCOUNTS[1],
  });
  expect(users.rows.length).toBeGreaterThan(0);
  expect(entity.locations.length).toBeGreaterThan(0);
  expect(entity.proofs.length).toBeGreaterThan(0);
});

describe.each(["duckdb", "d1"])("%s across every site", (name) => {
  test.skipIf(name !== "duckdb" && !AVAILABLE[name])(
    "masks addresses, counts solves and prunes on all sites",
    async () => {
      const store = stores[name];
      const start = 1_000_000_000_000;
      const event = (id, site_key, ts, ip) =>
        normalizeEvent({
          id,
          ts: start + ts,
          site_key,
          type: "redeem",
          outcome: "pass",
          ip,
        });
      await store.insert([
        event("old1", "aa-old", 50, "192.0.2.7"),
        event("old2", "zz-old", 20, "2001:db8:1:2::9"),
        event("old3", "zz-old", 10, ""),
        event("old4", "zz-old", 900, "192.0.2.7"),
      ]);
      if (store.firstIpTs) {
        expect(await store.firstIpTs(start, start + 100)).toBe(start + 20);
        expect(await store.firstIpTs(start - 9, start)).toBeNull();
      }
      await store.replaceIps(
        [
          ["192.0.2.7", "192.0.2.0"],
          ["2001:db8:1:2::9", "2001:db8:1::"],
        ],
        start,
        start + 100,
      );
      const q = createQueries(store);
      const ctx = {
        siteKey: ["aa-old", "zz-old"],
        from: start,
        to: start + 999,
      };
      const { events } = await q.list(ctx);
      expect(events.map((e) => [e.id, e.ip])).toEqual([
        ["old4", "192.0.2.7"],
        ["old1", "192.0.2.0"],
        ["old2", "2001:db8:1::"],
        ["old3", null],
      ]);
      expect(canon(await q.bySite({ from: start, to: start + 999 }))).toEqual(
        canon([
          { site_key: "aa-old", solved: 1 },
          { site_key: "zz-old", solved: 3 },
        ]),
      );
      expect(await store.prune(5_000)).toBe(4);
      expect((await q.list(ctx)).events).toEqual([]);
    },
  );
});
