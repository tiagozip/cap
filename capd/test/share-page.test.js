import { afterAll, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { inflateSync } from "node:zlib";
import { RedisClient } from "bun";
import { Elysia } from "elysia";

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
  test.skip(`share page skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.DATA_DIR = `${tmpdir()}/cap-share-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { db } = await import("../src/db.js");
  const { createShare, deleteSharesForKey, listShares, shareServer } =
    await import("../src/share.js");
  const { shareImage } = await import("../src/share-image.js");
  const { shareWords } = await import("../src/share-page.js");

  const app = new Elysia().use(shareServer);
  const get = (path, headers) =>
    app.handle(new Request(`http://localhost/share/${path}`, { headers }));

  const siteKey = `share${process.pid}`;
  const quietKey = `${siteKey}quiet`;
  for (const key of [siteKey, quietKey])
    await db.hmset(`key:${key}`, ["name", "Internal name", "config", "{}"]);

  const base = {
    site_key: siteKey,
    ts: Date.now() - 1000,
    ip: "198.51.100.23",
    fp: "private-visitor",
    account: "private-account",
    ua: "private-agent",
    country: "PT",
    asn_org: "Example Net",
  };
  for (const e of [
    { type: "challenge", outcome: "pass" },
    { type: "challenge", outcome: "block", rule: "private-rule" },
    { type: "challenge", outcome: "limit" },
    { type: "redeem", outcome: "fail" },
    { type: "redeem", outcome: "pass", solve_ms: 800 },
    { type: "redeem", outcome: "pass", solve_ms: 1200 },
  ])
    events.recordEvent({ ...base, reason: "private-reason", ...e });
  await events.flush();

  afterAll(async () => {
    for (const key of [siteKey, quietKey]) {
      await deleteSharesForKey(key);
      await db.del(`key:${key}`);
    }
  });

  const sizeOf = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];
  const built = (html) => html.includes("</head>");

  describe("share page", () => {
    test("the link can be copied again later, and old links have none", async () => {
      const { id, token } = await createShare(siteKey, { name: "Again" });
      const find = async () =>
        (await listShares(siteKey)).find((s) => s.id === id);
      expect((await find()).token).toBe(token);
      expect(await db.hget(`share:${id}`, "sealed")).not.toContain(token);
      await db.send("HDEL", [`share:${id}`, "sealed"]);
      expect((await find()).token).toBeNull();
      await db.send("DEL", [`share:${id}`]);
    });

    test("counts blocked and failed attempts as stopped", async () => {
      const { token } = await createShare(siteKey, { name: "Shop" });
      const res = await get(`${token}?chartDuration=last7days`);
      const json = await res.json();
      expect(json.stats).toEqual({
        challenges: 4,
        verified: 2,
        failed: 1,
        blocked: 1,
      });
      expect(json.chartData.data).toHaveLength(7);
      const summed = json.chartData.data.reduce((n, d) => n + d.challenges, 0);
      expect(summed).toBe(4);
      const all = await (await get(`${token}?chartDuration=alltime`)).json();
      expect(all.stats.challenges).toBe(4);
    });

    test("all time starts at the oldest hourly totals", async () => {
      const key = `${siteKey}old`;
      await db.hmset(`key:${key}`, ["name", "", "config", "{}"]);
      const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
      const queries = events.getQueries();
      const { rollups } = queries;
      queries.rollups = async (sk, from, to) =>
        [
          {
            hour: hour - 40 * 86_400_000,
            verified: 5,
            failed: 2,
            ratelimited: 0,
          },
        ].filter((r) => sk === key && r.hour >= from && r.hour < to);
      try {
        const { token } = await createShare(key);
        const json = await (await get(`${token}?chartDuration=alltime`)).json();
        expect(json.stats.challenges).toBe(7);
        expect(json.chartData.data).toHaveLength(41);
      } finally {
        queries.rollups = rollups;
        await deleteSharesForKey(key);
        await db.del(`key:${key}`);
      }
    });

    test("never sends anything that identifies the key, a visitor or a rule", async () => {
      const { token } = await createShare(siteKey, { name: "Shop" });
      const bodies = await Promise.all(
        [token, `${token}/geo-stats`, `view/${token}`].map(async (path) =>
          (await get(path)).text(),
        ),
      );
      for (const body of bodies) {
        for (const secret of [
          "private-",
          base.ip,
          siteKey,
          "Internal name",
          base.asn_org,
        ])
          expect(body).not.toContain(secret);
      }
      expect(Object.keys(JSON.parse(bodies[0])).sort()).toEqual([
        "chartData",
        "expires",
        "name",
        "stats",
      ]);
    });

    test("stays out of search engines unless the link allows it", async () => {
      const hidden = await createShare(siteKey, { name: "Hidden" });
      const listed = await createShare(siteKey, {
        name: "Listed",
        indexed: true,
      });
      const off = await get(`view/${hidden.token}`);
      expect(off.headers.get("x-robots-tag")).toBe("noindex");
      const on = await get(`view/${listed.token}`);
      expect(on.headers.get("x-robots-tag")).toBeNull();
      const [offHtml, onHtml] = [await off.text(), await on.text()];
      if (built(offHtml)) {
        expect(offHtml).toContain('content="noindex"');
        expect(onHtml).not.toContain("noindex");
      }
      const flags = Object.fromEntries(
        (await listShares(siteKey)).map((s) => [s.id, s.indexed]),
      );
      expect(flags[hidden.id]).toBe(false);
      expect(flags[listed.id]).toBe(true);
    });

    test("puts the preview in the page and escapes the name", async () => {
      const name = `$' </script><img src=x> "q"`;
      const { token } = await createShare(siteKey, { name });
      const html = await (
        await get(`view/${token}?range=today`, {
          "x-forwarded-proto": "https",
          "x-forwarded-host": "stats.example",
        })
      ).text();
      if (!built(html)) return;
      expect(html).not.toContain("<img src=x>");
      expect(html.match(/<title>/g)).toHaveLength(1);
      expect(html).toContain("2 attempts stopped");
      expect(html).toContain("Cap stopped 2 of 4 attempts today.");
      expect(html).toContain(
        `content="https://stats.example/share/view/${token}/image.png?range=today"`,
      );
      const data = html.match(/id="share-data">([^<]*)<\/script>/)[1];
      expect(JSON.parse(data).name).toBe(name);
    });

    test("a revoked or made-up link answers 404", async () => {
      const fake = "a".repeat(32);
      expect((await get(`view/${fake}`)).status).toBe(404);
      expect((await get(`view/${fake}/image.png`)).status).toBe(404);
    });

    test("draws a preview image, and none without traffic", async () => {
      const { token } = await createShare(siteKey, { name: "Loja ção 東京" });
      const res = await get(`view/${token}/image.png`);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect(sizeOf(Buffer.from(await res.arrayBuffer()))).toEqual([1200, 630]);
      const quiet = await createShare(quietKey, {});
      expect((await get(`view/${quiet.token}/image.png`)).status).toBe(404);
      const html = await (await get(`view/${quiet.token}`)).text();
      expect(html).not.toContain("og:image");
    });
  });

  test("the image decodes to one byte a pixel for long and huge input", () => {
    const png = shareImage({
      name: "W".repeat(64),
      number: "9,999,999",
      text: "of 1,234,567,890,123 attempts stopped in the last 3 months",
      series: Array.from({ length: 2000 }, (_, i) => ({
        passed: i,
        stopped: i % 7,
      })),
    });
    const at = png.indexOf("IDAT");
    const data = png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4));
    expect(inflateSync(data)).toHaveLength(1201 * 630);
  });

  test("words follow the numbers", () => {
    const words = (verified, failed, blocked, range = "last7days") =>
      shareWords({ stats: { verified, failed, blocked } }, range).description;
    expect(words(0, 0, 0)).toBe("No traffic in the last 7 days.");
    expect(words(0, 0, 0, "alltime")).toBe("No traffic yet.");
    expect(words(1, 0, 0, "today")).toBe("1 attempt passed today.");
    expect(words(1200, 0, 0)).toBe(
      "All 1,200 attempts passed in the last 7 days.",
    );
    expect(words(0, 1, 0, "alltime")).toBe("Cap stopped 1 of 1 attempt.");
  });
}
