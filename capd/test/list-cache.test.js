import { afterAll, describe, expect, test } from "bun:test";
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

if (!redisAvailable) {
  test.skip(`list cache skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `listcache-${process.pid}:`;
  const { addItems, createList, matchList, removeItems, updateItems } =
    await import("../src/policy/lists.js");
  const { db } = await import("../src/db.js");

  const raw = new RedisClient(REDIS_URL);

  describe("list cache", () => {
    afterAll(async () => {
      const keys = await db.send("KEYS", ["*"]);
      if (keys.length) await db.send("DEL", keys);
    });

    test("a big list loads once and doesn't hold up the server", async () => {
      const id = await createList({ name: "Big", project: "p" });
      const args = [];
      for (let i = 0; i < 100_000; i++)
        args.push(
          i % 5
            ? `ip:10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`
            : `cidr:2001:db8:${(i % 65_536).toString(16)}::/48`,
          '{"e":0,"a":1}',
        );
      for (let i = 0; i < args.length; i += 20_000)
        await db.send("HSET", [
          `list:${id}:items`,
          ...args.slice(i, i + 20_000),
        ]);
      const loads = async () =>
        Number(
          /cmdstat_hgetall:calls=(\d+)/.exec(
            await raw.send("INFO", ["commandstats"]),
          )?.[1] ?? 0,
        );
      const before = await loads();
      let turns = 0;
      const ticking = setInterval(() => turns++, 1);
      const hits = await Promise.all(
        Array.from({ length: 50 }, () => matchList(id, { ip: "10.0.0.1" })),
      );
      clearInterval(ticking);
      expect(new Set(hits)).toEqual(new Set(["ip:10.0.0.1"]));
      expect((await loads()) - before).toBe(1);
      expect(turns).toBeGreaterThan(3);
      expect(await matchList(id, { ip: "2001:db8:5::9" })).toBe(
        "cidr:2001:db8:5::/48",
      );
      expect(await matchList(id, { ip: "192.0.2.1" })).toBeNull();
    }, 20_000);

    test("a change shows up on the next request", async () => {
      const id = await createList({ name: "Small", project: "p" });
      const ip = "198.51.100.7";
      expect(await matchList(id, { ip })).toBeNull();
      const early = matchList(id, { ip });
      await addItems(id, [{ kind: "cidr", value: "198.51.100.0/24" }]);
      await early;
      expect(await matchList(id, { ip })).toBe("cidr:198.51.100.0/24");
      await removeItems(id, [{ kind: "cidr", value: "198.51.100.0/24" }]);
      expect(await matchList(id, { ip })).toBeNull();
    });

    test("changes match what a fresh load finds", async () => {
      const id = await createList({ name: "Patched", project: "p" });
      const samples = [
        ["ip", "192.0.2.1", { ip: "192.0.2.1" }],
        ["ip", "255.255.255.255", { ip: "::ffff:255.255.255.255" }],
        ["ip", "2001:db8::1", { ip: "2001:DB8:0::1" }],
        ["cidr", "10.0.0.0/8", { ip: "10.9.8.7" }],
        ["asn", "64500", { asn: 64500 }],
        ["org", "Example Net", { asn_org: "example net" }],
        ["country", "PT", { country: "PT" }],
        ["ua", "BadBot", { ua: "x badbot/1" }],
        ["visitor", "0123456789abcdef", { fp: "0123456789abcdef" }],
        ["account", "fedcba9876543210", { account: "fedcba9876543210ff" }],
        ["email_domain", "example.com", { email_domain: "a.example.com" }],
        ["origin", "example.org", { origin: "https://b.example.org" }],
        ["lang", "pt", { lang: "pt-PT" }],
      ];
      const reload = () => db.send("SET", [`listrev:${id}`, "other"]);
      const hits = () =>
        Promise.all(samples.map(([, , ctx]) => matchList(id, ctx)));
      const later = Date.now() + 6_000;
      const now = Date.now;
      const same = async (wanted) => {
        const patched = await hits();
        expect(patched.map(Boolean)).toEqual(samples.map(() => wanted));
        await reload();
        Date.now = () => later;
        const fresh = await hits();
        Date.now = now;
        expect(patched).toEqual(fresh);
      };
      const items = samples.map(([kind, value]) => ({ kind, value }));
      await same(false);
      await addItems(id, items);
      await same(true);
      await removeItems(id, items);
      await same(false);
      await addItems(
        id,
        items.map((i) => ({ ...i, ttl: 3600 })),
      );
      await same(true);
      await updateItems(
        id,
        items.map((i) => ({ ...i, expires: 1 })),
      );
      await same(false);
      await db.send("DEL", [`list:${id}:items`]);
      await addItems(id, items);
      await Promise.all([
        removeItems(id, items),
        addItems(id, [{ kind: "ip", value: "192.0.2.77" }]),
      ]);
      await same(false);
      expect(await matchList(id, { ip: "192.0.2.77" })).toBe("ip:192.0.2.77");
    });

    test("a change made by another server reloads the list", async () => {
      const id = await createList({ name: "Shared", project: "p" });
      const ip = "203.0.113.5";
      await addItems(id, [{ kind: "ip", value: "203.0.113.4" }]);
      expect(await matchList(id, { ip })).toBeNull();
      await db.send("HSET", [`list:${id}:items`, `ip:${ip}`, '{"e":0,"a":1}']);
      await db.send("SET", [`listrev:${id}`, "other"]);
      await addItems(id, [{ kind: "ip", value: "203.0.113.6" }]);
      expect(await matchList(id, { ip })).toBe(`ip:${ip}`);
    });

    test("a quiet list isn't loaded again", async () => {
      const id = await createList({ name: "Quiet", project: "p" });
      await db.send("HSET", [`list:${id}:items`, "ip:192.0.2.8", "0"]);
      const loads = async () =>
        Number(
          /cmdstat_hgetall:calls=(\d+)/.exec(
            await raw.send("INFO", ["commandstats"]),
          )?.[1] ?? 0,
        );
      const before = await loads();
      const now = Date.now;
      const start = now();
      for (let i = 0; i < 5; i++) {
        Date.now = () => start + i * 6_000;
        expect(await matchList(id, { ip: "192.0.2.8" })).toBe("ip:192.0.2.8");
      }
      Date.now = now;
      expect((await loads()) - before).toBe(1);
    });
  });
}
