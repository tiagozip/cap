import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDuckdbStore } from "../src/events/duckdb.js";
import { normalizeEvent } from "../src/events/schema.js";

test("parallel analytics queries and writes all succeed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cap-concurrency-"));
  const store = await createDuckdbStore({
    path: join(dir, "events.duckdb"),
    threads: 2,
  });
  const queries = [
    "SELECT count(*) AS n FROM events",
    "SELECT site_key, count(*) AS n FROM events GROUP BY 1 ORDER BY 2 DESC LIMIT 10",
    "SELECT count(DISTINCT site_key) AS n FROM events",
    "SELECT * FROM rollup",
  ];
  const results = await Promise.allSettled(
    Array.from({ length: 40 }, (_, round) => [
      ...queries.map((q) => store.query(q)),
      store.insertRollups([
        {
          site_key: `s${round}`,
          hour: round,
          verified: 1,
          failed: 0,
          ratelimited: 0,
        },
      ]),
      store.info(),
      store.ping(),
    ]).flat(),
  );
  const failures = results.filter((r) => r.status === "rejected");
  expect(failures.map((f) => f.reason.message)).toEqual([]);
  expect(await store.query("SELECT count(*) AS n FROM rollup")).toEqual([
    { n: 40 },
  ]);
  await store.close();
});

test("a page full of queries fits in a small memory limit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cap-memory-"));
  const store = await createDuckdbStore({
    path: join(dir, "events.duckdb"),
    memoryLimit: "48MB",
    threads: 2,
  });
  const now = Date.now();
  for (let batch = 0; batch < 12; batch++)
    await store.insert(
      Array.from({ length: 5000 }, (_, i) =>
        normalizeEvent({
          id: `${batch}-${i}`,
          ts: now,
          site_key: "s",
          type: "redeem",
          outcome: "pass",
          ip: `10.${batch}.${i >> 8}.${i & 255}`,
          fp: `visitor-with-a-long-name-${batch}-${i}`,
        }),
      ),
    );
  const heavy = ["ip", "fp", "id"].map(
    (col) =>
      `SELECT ${col}, count(DISTINCT fp) AS f, count(DISTINCT id) AS i FROM events GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5`,
  );
  const results = await Promise.allSettled(
    Array.from({ length: 24 }, (_, i) => store.query(heavy[i % 3])),
  );
  const failures = results.filter((r) => r.status === "rejected");
  expect(failures.map((f) => f.reason.message)).toEqual([]);
  await store.close();
}, 30_000);
