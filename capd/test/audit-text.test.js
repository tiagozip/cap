import { describe, expect, test } from "bun:test";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const redis = await new RedisClient(REDIS_URL)
  .send("PING", [])
  .then(() => true)
  .catch(() => false);

describe.skipIf(!redis)("audit log wording", () => {
  test("every route that changes something says what it did", async () => {
    process.env.REDIS_URL = REDIS_URL;
    process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
    const { createApp } = await import("../src/app.js");
    const { isDescribed } = await import("../src/audit.js");
    const routes = createApp({}, { docs: false })
      .routes.filter(
        ({ method, path }) =>
          path.startsWith("/server/") &&
          ["POST", "PUT", "PATCH", "DELETE"].includes(method),
      )
      .map(({ method, path }) => `${method} ${path.slice("/server".length)}`);
    expect(routes.length).toBeGreaterThan(50);
    expect(routes.filter((key) => !isDescribed(key))).toEqual([]);
  });

  test("list changes name a single entry and the log can be searched", async () => {
    const { createApp } = await import("../src/app.js");
    const { INSTANCE_LOG, readLog } = await import("../src/audit.js");
    const app = createApp({}, { docs: false });
    const call = async (method, path, body, token) => {
      const res = await app.handle(
        new Request(`http://localhost${path}`, {
          method,
          headers: {
            "Content-Type": "application/json",
            ...(token && { Authorization: token }),
          },
          body: JSON.stringify(body),
        }),
      );
      return res.json();
    };
    const session = await call("POST", "/auth/login", {
      admin_key: process.env.ADMIN_KEY,
    });
    const token = `Bearer ${btoa(
      JSON.stringify({
        token: session.session_token,
        hash: session.hashed_token,
      }),
    )}`;
    const name = `Audit ${crypto.randomUUID()}`;
    const { siteKey } = await call(
      "POST",
      "/server/keys",
      { level: "balanced", name: "Audit key" },
      token,
    );
    const { id } = await call(
      "POST",
      "/server/lists",
      { name, project: siteKey },
      token,
    );
    const items = [
      { kind: "asn", value: "9009" },
      { kind: "ip", value: "203.0.113.4" },
    ];
    await call("POST", `/server/lists/${id}/items`, { items }, token);
    await call(
      "DELETE",
      `/server/lists/${id}/items`,
      { items: items.slice(0, 1) },
      token,
    );
    await Bun.sleep(300);
    const find = async (q) =>
      (await readLog(INSTANCE_LOG, { q })).entries.map((e) => e.summary);
    const all = await find(name.toUpperCase());
    expect(all).toContain(`removed AS9009 from the list "${name}"`);
    expect(all).toContain(`added 2 entries to the list "${name}"`);
    expect(await find(`${name} nothing like this`)).toEqual([]);
    await call("DELETE", `/server/lists/${id}`, undefined, token);
    await call("DELETE", `/server/keys/${siteKey}`, undefined, token);
  });

  test("entries past 90 days are trimmed and the rest stay in order", async () => {
    const { db } = await import("../src/db.js");
    const { keyLog, readLog, record } = await import("../src/audit.js");
    const siteKey = `trim-${crypto.randomUUID()}`;
    const log = keyLog(siteKey);
    const day = 86_400_000;
    const ages = [200, 120, 91, 89, 40, 2, 1];
    for (const age of ages) {
      const at = Date.now() - age * day;
      await db.send("LPUSH", [
        log,
        JSON.stringify({ id: `0-${1000 - age}`, at, kind: "config" }),
      ]);
    }
    const random = Math.random;
    Math.random = () => 0;
    try {
      await record({ siteKey, kind: "rules", summary: "changed 1 rule" });
    } finally {
      Math.random = random;
    }
    expect(await db.send("LRANGE", [log, "0", "-1"])).toHaveLength(5);
    const page = await readLog(log, { limit: 2, kind: "config" });
    expect(page.entries.map((e) => e.id)).toEqual(["0-999", "0-998"]);
    const rest = await readLog(log, { cursor: page.next, kind: "config" });
    expect(rest.entries.map((e) => e.id)).toEqual(["0-960", "0-911"]);
    expect(rest.next).toBeNull();
    await db.del(log);
  });

  test("a shorter time deletes old entries, and 0 keeps everything", async () => {
    const { db } = await import("../src/db.js");
    const { INSTANCE_LOG, keepLogsFor, readLog } = await import(
      "../src/audit.js"
    );
    const { saveServerSettings } = await import("../src/server-settings.js");
    const held = (await db.send("LRANGE", [INSTANCE_LOG, "0", "-1"])) ?? [];
    const day = 86_400_000;
    await db.del(INSTANCE_LOG);
    for (const age of [400, 50, 5])
      await db.send("LPUSH", [
        INSTANCE_LOG,
        JSON.stringify({
          id: `0-${1000 - age}`,
          at: Date.now() - age * day,
          kind: "config",
        }),
      ]);
    const keep = async (auditDays) => {
      await saveServerSettings({ auditDays });
      await keepLogsFor();
      return (await readLog(INSTANCE_LOG, {})).entries.length;
    };
    try {
      expect(await keep(0)).toBe(3);
      expect(await keep(365)).toBe(2);
      expect(await keep(30)).toBe(1);
      const ttl = Number(await db.ttl(INSTANCE_LOG));
      expect(ttl).toBeGreaterThan(29 * 86_400);
      expect(ttl).toBeLessThanOrEqual(30 * 86_400);
    } finally {
      await saveServerSettings({ auditDays: 90 });
      await db.del(INSTANCE_LOG);
      if (held.length) await db.send("RPUSH", [INSTANCE_LOG, ...held]);
    }
  });

  test("numbers and setting names read well", async () => {
    const { settingWords } = await import("../src/setting-words.js");
    expect(settingWords("hashwxDifficulty")).toBe("HashWX difficulty");
    expect(settingWords("blockNonBrowserUA")).toBe("block non browser UA");
    expect(settingWords("account.enabled")).toBe("account enabled");
  });
});
