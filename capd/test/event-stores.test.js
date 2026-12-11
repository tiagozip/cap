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
  },
};
const lists = { [list.name]: list.items };

const explore =
  (opts) =>
  ({ q }) =>
    q.explore(WEEK, { bucket: 6 * HOUR, lists, ...opts });
const leaf = (field, op, value) => ({ field, op, value });

const ACCOUNT_CASES = {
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
  botScores: ({ p }) => p.botScores({ ...WEEK, field: "fp", value: FPS[3] }),
  tokenScores: ({ p }) => p.tokenScores(SK, ["tok1", "tok2", "tok40"]),
  signalDetail: ({ p }) =>
    p.signalDetail?.(WEEK, "signal:new_device", 6 * HOUR) ?? null,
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
