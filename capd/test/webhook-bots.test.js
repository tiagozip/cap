import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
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

if (!redisAvailable) {
  test.skip(`new bot messages skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  const dir = mkdtempSync(join(tmpdir(), "cap-hook-bots-"));
  process.env.DATA_DIR = dir;

  const { db } = await import("../src/db.js");
  const events = await import("../src/events/index.js");
  const { saveServerSettings } = await import("../src/server-settings.js");
  const webhooks = await import("../src/policy/webhooks.js");

  const SITE_KEY = `hb${process.pid.toString(16)}`;
  const DAY = 86_400_000;
  const HOOK = "wh_newbots";
  const SAVED_URL = "settings:dashboard-url";
  const received = [];
  let server;
  let urlBefore;

  const attempt = (flags, extra) =>
    events.recordEvent({
      site_key: SITE_KEY,
      type: "redeem",
      outcome: "block",
      flags,
      country: "US",
      ...extra,
    });
  const bots = () => received.filter((p) => p.type === "cap.bot_new");
  const settled = async (n) => {
    for (let i = 0; i < 50 && bots().length < n; i++) await Bun.sleep(20);
    await Bun.sleep(150);
    return bots();
  };
  const hook = (extra) => ({
    id: HOOK,
    url: `http://localhost:${server.port}/`,
    triggers: ["bot_new"],
    enabled: true,
    secret: "s",
    ...extra,
  });

  beforeAll(async () => {
    urlBefore = await db.get(SAVED_URL);
    await db.del(SAVED_URL);
    await events.initEvents();
    await saveServerSettings({ webhookAllowPrivate: true });
    server = Bun.serve({
      port: 0,
      async fetch(req) {
        received.push(await req.json());
        return new Response("ok");
      },
    });
    webhooks.startWebhooks();
  });

  afterAll(async () => {
    await webhooks.saveWebhooks(SITE_KEY, []);
    const keys = await db.send("KEYS", [`webhooks:*${SITE_KEY}*`]);
    if (keys.length) await db.send("DEL", keys);
    await db.del(`webhook:${HOOK}:log`);
    if (urlBefore) await db.set(SAVED_URL, urlBefore);
    else await db.del(SAVED_URL);
    await saveServerSettings({ webhookAllowPrivate: false });
    server.stop(true);
    await events.closeEvents();
    rmSync(dir, { recursive: true, force: true });
  });

  describe("new bot messages", () => {
    test("one message per bot, however often it tries", async () => {
      await webhooks.saveWebhooks(SITE_KEY, [hook()]);
      attempt(["webdriver_true"]);
      attempt(["webdriver_true"]);
      attempt(["cdp_console_trap"]);
      attempt([]);
      const [first, ...rest] = await settled(1);
      expect(rest).toEqual([]);
      expect(first.bot.marks).toEqual(["webdriver_true"]);
      expect(first.site_key).toBe(SITE_KEY);
      expect(first.checked_days).toBe(90);
    });

    test("stays quiet about a bot already in the stored events", async () => {
      await webhooks.saveWebhooks(SITE_KEY, []);
      attempt(["headless_token"], { ts: Date.now() - 3 * DAY });
      await Bun.sleep(100);
      await events.flush();
      await webhooks.saveWebhooks(SITE_KEY, [hook()]);
      received.length = 0;
      attempt(["headless_token"]);
      expect(await settled(1)).toEqual([]);
    });

    test("several servers racing on one bot send one message", async () => {
      received.length = 0;
      const event = {
        id: "race",
        ts: Date.now(),
        site_key: SITE_KEY,
        type: "redeem",
        outcome: "pass",
        flags: ["signals_bot"],
      };
      const sent = await Promise.all(
        [1, 2, 3].map(() => webhooks.announceBot(event, [hook()])),
      );
      expect(sent.toSorted()).toEqual([0, 0, 1]);
      expect(await settled(1)).toHaveLength(1);
    });

    test("is off unless the webhook asks for it and covers the event", async () => {
      const event = {
        ts: Date.now(),
        site_key: SITE_KEY,
        type: "redeem",
        outcome: "block",
        country: "US",
        flags: ["juggler_package"],
      };
      for (const extra of [
        { triggers: ["all"] },
        { enabled: false },
        { keys: ["other"] },
        { filters: { countries: ["PT"] } },
      ])
        expect(await webhooks.announceBot(event, [hook(extra)])).toBe(0);
    });

    test("a flood of made-up bots stops at ten messages an hour", async () => {
      const extras = [
        "devtools_globals",
        "injected_globals",
        "native_tamper",
        "navigator_order",
      ];
      const sent = [];
      for (let i = 0; i < 16; i++)
        sent.push(
          await webhooks.announceBot(
            {
              id: `flood${i}`,
              ts: Date.now(),
              site_key: SITE_KEY,
              type: "redeem",
              outcome: "block",
              flags: [
                "stealth_patches",
                ...extras.filter((_, n) => i & (1 << n)),
              ],
            },
            [hook()],
          ),
        );
      expect(sent.filter(Boolean).length).toBeLessThanOrEqual(10);
      expect(sent[0]).toBe(1);
      expect(sent.at(-1)).toBe(0);
    });
  });

  test("learns the dashboard address and keeps a public one", async () => {
    const from = (referer) =>
      webhooks.noteDashboard(
        new Request("http://127.0.0.1/", { headers: { referer } }),
      );
    await from("http://localhost:3000/");
    expect(await webhooks.dashboardUrl()).toBe("http://localhost:3000/");
    await from("https://cap.example/admin/keys/abc/events?q=1");
    expect(await webhooks.dashboardUrl()).toBe("https://cap.example/admin/");
    await from("http://localhost:3000/");
    await from("not a url");
    expect(await webhooks.dashboardUrl()).toBe("https://cap.example/admin/");
  });
}
