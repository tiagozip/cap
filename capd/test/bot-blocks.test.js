import { afterAll, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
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
  test.skip(`bot blocks skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  const dataDir = `${tmpdir()}/cap-bot-blocks-${process.pid}-${Date.now()}`;
  process.env.DATA_DIR = dataDir;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { insightRoutes } = await import("../src/insight-routes.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { db } = await import("../src/db.js");
  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(policyRoutes)
    .use(insightRoutes);

  const DAY = 86_400_000;
  const MARKS = [
    "webdriver_true",
    "headless_token",
    "chrome_object_missing",
    "cdp_console_trap",
    "signals_bot",
  ];
  const BLOCK = {
    id: "stop",
    name: "Stop it",
    enabled: true,
    match: "all",
    action: "block",
    conditions: MARKS.map((value) => ({ field: "flag", op: "has", value })),
  };

  let admin;
  const call = async (method, path, body) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(admin && { Authorization: admin }),
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    return res.json();
  };
  const login = await call("POST", "/auth/login", {
    admin_key: process.env.ADMIN_KEY,
  });
  admin = `Bearer ${btoa(
    JSON.stringify({ token: login.session_token, hash: login.hashed_token }),
  )}`;

  const now = Date.now();
  const makeKey = async () =>
    (await call("POST", "/server/keys", { level: "balanced", name: "Bots" }))
      .siteKey;
  const tries = (site_key, flags, days, extra) => {
    for (const day of days)
      events.recordEvent({
        site_key,
        ts: now - day * DAY,
        type: "redeem",
        outcome: "pass",
        reason: "",
        ip: "192.0.2.50",
        asn: 14618,
        asn_org: "Amazon.com, Inc.",
        flags,
        ...extra,
      });
  };
  const stopped = { outcome: "block", reason: "rule:stop", rule: "stop" };
  const backdate = async (siteKey, at) => {
    const [raw] = await db.send("LRANGE", [`rulerev:${siteKey}`, "0", "0"]);
    await db.send("LSET", [
      `rulerev:${siteKey}`,
      "0",
      JSON.stringify({ ...JSON.parse(raw), at }),
    ]);
  };

  afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

  test("a blocked bot carries what its rule stopped, whatever the range", async () => {
    const siteKey = await makeKey();
    tries(siteKey, MARKS, [40, 12, 11]);
    tries(siteKey, MARKS, [9, 6, 3, 0.1], stopped);
    tries(siteKey, MARKS.slice(1), [8, 7, 2]);
    tries(siteKey, ["stealth_patches"], [0.5]);
    await events.flush();
    const saved = await call("PUT", `/server/keys/${siteKey}/rules`, {
      rules: [BLOCK],
    });
    expect(saved.success).toBe(true);
    const since = now - 10 * DAY;
    await backdate(siteKey, since);

    for (const range of ["24h", "7d", "90d"]) {
      const { bots } = await call(
        "GET",
        `/server/keys/${siteKey}/bots?range=${range}`,
      );
      const bot = bots.find((b) => b.marks.length === MARKS.length);
      expect(bot.block).toMatchObject({
        id: "stop",
        name: "Stop it",
        unless: null,
        since,
        from: since,
        stopped: 4,
        compare: {
          days: 10,
          before: { n: 2, passed: 2 },
          after: { n: 4, passed: 0 },
        },
        disguise: { n: 3, passed: 3, shared: 4, first: now - 8 * DAY },
      });
      expect(bot.block.last).toBe(now - 0.1 * DAY);
      const count = (days) => days.reduce((a, n) => a + n, 0);
      expect(
        [bot.history, bot.passedHistory, bot.blockedHistory].map(count),
      ).toEqual([7, 3, 4]);
      expect(bots.find((b) => b.marks[0] === "stealth_patches").block).toBe(
        null,
      );
    }
  });

  test("passes split into allowed and flagged", async () => {
    const siteKey = await makeKey();
    tries(siteKey, MARKS, [1, 2]);
    tries(siteKey, [], [1]);
    tries(siteKey, [], [1], { type: "challenge" });
    tries(siteKey, MARKS, [1], { type: "siteverify" });
    tries(siteKey, MARKS, [1], stopped);
    await events.flush();
    const count = async (...f) => {
      const query = f.map((x) => `&f=${encodeURIComponent(x)}`).join("");
      const res = await call(
        "GET",
        `/server/keys/${siteKey}/events?range=7d&limit=50${query}`,
      );
      return res.events.length;
    };
    expect(await count()).toBe(6);
    expect(await count("outcome:pass")).toBe(5);
    expect(await count("outcome:flagged")).toBe(2);
    expect(await count("outcome:allowed")).toBe(3);
    expect(await count("outcome:allowed", "outcome:flagged")).toBe(5);
    expect(await count("-outcome:flagged")).toBe(4);
  });

  test("a bot's sources can be listed, blocked in bulk and undone", async () => {
    const siteKey = await makeKey();
    tries(siteKey, MARKS, [1, 2, 3], { ip: "192.0.2.61", country: "US" });
    tries(siteKey, MARKS, [1, 2], {
      ip: "192.0.2.62",
      country: "DE",
      ...stopped,
    });
    tries(siteKey, [], [1], { ip: "192.0.2.63" });
    await events.flush();
    const { bots } = await call("GET", `/server/keys/${siteKey}/bots`);
    const base = `/server/keys/${siteKey}/bots/${bots[0].id}`;
    const list = (query) => call("GET", `${base}/sources?${query}`);

    expect(await list("by=ip")).toMatchObject({
      total: 2,
      rows: [
        { value: "192.0.2.61", n: 3, passed: 3, country: "US", blocked: false },
        { value: "192.0.2.62", n: 2, passed: 0, blocked: false },
      ],
    });
    expect((await list("by=ip&passed=true")).rows.map((r) => r.value)).toEqual([
      "192.0.2.61",
    ]);
    expect((await list("by=network")).rows).toMatchObject([
      { value: "14618", n: 5, org: "Amazon.com, Inc." },
    ]);

    const block = (body) => call("POST", `${base}/blocks`, body);
    expect(
      await block({ by: "ip", action: "block", values: ["192.0.2.62"] }),
    ).toEqual({
      success: true,
      applied: 1,
      changed: [{ value: "192.0.2.62", previous: null }],
      skipped: [],
    });
    expect(await block({ by: "ip", action: "block", expires: 3600 })).toEqual({
      success: true,
      applied: 1,
      changed: [{ value: "192.0.2.61", previous: null }],
      skipped: [],
    });
    expect((await block({ by: "ip", action: "block" })).success).toBe(false);
    expect((await list("by=ip")).rows.every((r) => r.blocked)).toBe(true);
    const kept = await call("GET", `/server/keys/${siteKey}/blocked-ips`);
    expect(kept.map((r) => r.ip).sort()).toEqual(["192.0.2.61", "192.0.2.62"]);

    await block({ by: "ip", action: "unblock", values: ["192.0.2.61"] });
    expect((await list("by=ip")).rows.map((r) => r.blocked)).toEqual([
      false,
      true,
    ]);
    await block({ by: "network", action: "block" });
    expect((await list("by=network")).rows[0].blocked).toBe(true);
    expect((await block({ by: "ip", action: "unblock" })).success).toBe(false);
    expect(
      (await call("GET", `/server/keys/${siteKey}/bots/zzz/sources?by=ip`))
        .success,
    ).toBe(false);
  });

  test("undoing a bulk block puts back the entries it replaced", async () => {
    const siteKey = await makeKey();
    const v6 = "2001:0DB8:0:0:0:0:0:0001";
    const ips = ["192.0.2.71", "192.0.2.72", "192.0.2.73", v6];
    for (const ip of ips) tries(siteKey, MARKS, [1], { ip });
    await events.flush();
    const { bots } = await call("GET", `/server/keys/${siteKey}/bots`);
    const base = `/server/keys/${siteKey}/bots/${bots[0].id}`;
    const send = (body) =>
      call("POST", `${base}/blocks`, { by: "ip", ...body });
    const { applyBlocks, blockState } = await import(
      "../src/account/blocking.js"
    );
    const put = (value, action, expires, note) =>
      applyBlocks(siteKey, {
        action,
        targets: [{ kind: "ip", value }],
        expires,
        note,
      });
    await put(ips[0], "block", 7200, "Until tonight");
    await put(ips[1], "allow", null, "Our office");
    const entries = [
      ...ips.slice(0, 3).map((ip) => `ip:${ip}`),
      "ip:2001:db8::1",
    ];
    const stateNow = () => blockState(siteKey, entries, { allow: true });
    const before = await stateNow();

    const all = await send({ action: "block" });
    expect(all.applied).toBe(3);
    expect((await stateNow())[entries[0]].note).toBe("Until tonight");
    expect(all.changed.find((c) => c.value === ips[1]).previous).toEqual({
      action: "allow",
      expiresAt: null,
      note: "Our office",
    });
    const again = await send({ action: "block", values: ips });
    expect(again.changed.map((c) => c.value)).toEqual([ips[0]]);

    for (const { changed } of [again, all]) {
      const values = changed.filter((c) => !c.previous).map((c) => c.value);
      const restore = changed.filter((c) => c.previous);
      const res = await send({
        action: "unblock",
        ...(values.length && { values }),
        ...(restore.length && { restore }),
      });
      expect(res).toEqual({ success: true, applied: changed.length });
    }
    const after = await stateNow();
    expect(Object.keys(after)).toEqual(Object.keys(before));
    for (const [entry, was] of Object.entries(before)) {
      expect(after[entry]).toMatchObject({
        action: was.action,
        note: was.note,
      });
      expect(
        Math.abs((after[entry].expiresAt ?? 0) - (was.expiresAt ?? 0)),
      ).toBeLessThan(2000);
    }
  });

  test("a lookalike on other networks isn't called a disguise", async () => {
    const siteKey = await makeKey();
    tries(siteKey, MARKS, [40, 1], stopped);
    tries(siteKey, MARKS.slice(1), [8, 7, 2], { asn: 24940 });
    await events.flush();
    await call("PUT", `/server/keys/${siteKey}/rules`, { rules: [BLOCK] });
    await backdate(siteKey, now - 10 * DAY);
    const { bots } = await call("GET", `/server/keys/${siteKey}/bots`);
    expect(bots.find((b) => b.block).block.disguise).toBeNull();
  });

  test("a rule from before the history has no block time", async () => {
    const siteKey = await makeKey();
    tries(siteKey, MARKS, [20, 1], stopped);
    await events.flush();
    await db.set(`rules:${siteKey}`, JSON.stringify([BLOCK]));
    const { bots } = await call("GET", `/server/keys/${siteKey}/bots`);
    expect(bots[0].block).toMatchObject({
      since: null,
      stopped: 2,
      compare: null,
      disguise: null,
    });
  });
}
