import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch {}

const hasDbs = ["dbip-country.mmdb", "dbip-asn.mmdb"].every((f) =>
  existsSync(join(import.meta.dir, "../data", f)),
);

if (!redisAvailable) {
  test.skip(`ipdb skipped (no redis at ${REDIS_URL})`, () => {});
} else if (!hasDbs) {
  test.skip("ipdb skipped (no IP databases in capd/data)", () => {});
} else {
  const dir = mkdtempSync(join(tmpdir(), "capd-ipdb-"));
  process.env.DATA_DIR = dir;
  const { db } = await import("../src/db.js");
  const ipdb = await import(`../src/ipdb.js?dir=${dir}`);
  const country = readFileSync(
    join(import.meta.dir, "../data/dbip-country.mmdb"),
  );
  const asn = readFileSync(join(import.meta.dir, "../data/dbip-asn.mmdb"));
  const realFetch = globalThis.fetch;
  const serve = (cut) => {
    globalThis.fetch = async (url) => {
      const body = Bun.gzipSync(String(url).includes("asn") ? asn : country);
      return new Response(cut ? body.subarray(0, body.length >> 1) : body);
    };
  };

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await ipdb.deleteDB();
    rmSync(dir, { recursive: true, force: true });
  });

  describe("ipdb downloads", () => {
    beforeEach(async () => {
      await ipdb.deleteDB();
    });

    test("a complete download loads and leaves no partial file", async () => {
      serve(false);
      await ipdb.downloadDB("dbip", {});
      expect((await ipdb.lookup("8.8.8.8")).country).toBe("US");
      expect(existsSync(join(dir, "dbip-country.mmdb.part"))).toBe(false);
    });

    test("a cut-off download never replaces the database", async () => {
      serve(true);
      await expect(ipdb.downloadDB("dbip", {})).rejects.toThrow();
      expect(existsSync(join(dir, "dbip-country.mmdb"))).toBe(false);
      expect(existsSync(join(dir, "dbip-country.mmdb.part"))).toBe(false);
    });

    test("an unreadable database on disk is downloaded again", async () => {
      serve(false);
      await db.set("settings:ipdb", JSON.stringify({ mode: "dbip" }));
      writeFileSync(
        join(dir, "dbip-country.mmdb"),
        country.subarray(0, 1_000_000),
      );
      writeFileSync(join(dir, "dbip-asn.mmdb"), asn);
      await ipdb.loadIPDB();
      for (let i = 0; i < 100 && !ipdb.getStatus().loaded.country; i++)
        await Bun.sleep(20);
      expect((await ipdb.lookup("8.8.8.8")).country).toBe("US");
    });
  });
}
