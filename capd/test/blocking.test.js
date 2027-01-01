import { afterAll, describe, expect, test } from "bun:test";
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
  test.skip(`blocking skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `blocking-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-blocking-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { saveServerSettings } = await import("../src/server-settings.js");
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { projectRoutes } = await import("../src/project-routes.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { insightRoutes } = await import("../src/insight-routes.js");
  const { blockRoutes, syncRoutes } = await import("../src/blocking-routes.js");
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { applyBlocks, blockState } = await import(
    "../src/account/blocking.js"
  );
  const { resolveIdentity } = await import("../src/account/identity.js");
  const { getRules } = await import("../src/policy/rules.js");
  const webhooks = await import("../src/policy/webhooks.js");
  const { saveCustomSignals } = await import(
    "../src/account/custom-signals.js"
  );
  const { db } = await import("../src/db.js");

  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(projectRoutes)
    .use(policyRoutes)
    .use(insightRoutes)
    .use(blockRoutes)
    .use(siteverifyServer)
    .use(syncRoutes);

  const login = await app.handle(
    new Request("http://localhost/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_key: process.env.ADMIN_KEY }),
    }),
  );
  const session = await login.json();
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: session.session_token,
      hash: session.hashed_token,
    }),
  )}`;

  const request = async (method, path, body, headers = {}) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...headers,
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const send = (method, path, body) =>
    request(method, `/server${path}`, body, { Authorization: admin });

  const created = (
    await send("POST", "/keys", { level: "balanced", name: "Blocking" })
  ).json;
  const SK = created.siteKey;
  const SECRET = created.secretKey;
  await db.send("HSET", [
    `key:${SK}`,
    "config",
    JSON.stringify({ account: { enabled: true, mode: "enforce" } }),
  ]);

  const USER = "1".repeat(16);
  const OTHER = "2".repeat(16);
  const FP = "a".repeat(16);
  const HOUR = 3_600_000;
  const now = Date.now();
  for (const [account, fp, ip, country] of [
    [USER, FP, "192.0.2.1", "PT"],
    [OTHER, "b".repeat(16), "192.0.2.2", "PT"],
    ["3".repeat(16), "c".repeat(16), "198.51.100.3", "US"],
  ])
    events.recordEvent({
      site_key: SK,
      type: "account",
      action: "login:attempt",
      outcome: "pass",
      account,
      fp,
      ip,
      country,
      asn: 3243,
      asn_org: "MEO",
      ts: now - HOUR,
    });
  await events.flush();
  await db.send("SET", [`acl:${SK}:${USER}`, "one@example.com"]);

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("a project with two keys", () => {
    let one;
    let two;

    test("bulk blocks reach events on every key", async () => {
      one = (await send("POST", "/keys", { level: "balanced", name: "One" }))
        .json.siteKey;
      two = (
        await send("POST", "/keys", {
          level: "balanced",
          name: "Two",
          project: one,
        })
      ).json.siteKey;
      await send("PATCH", `/projects/${one}`, { account: { enabled: true } });
      for (const [site_key, ip] of [
        [one, "192.0.2.61"],
        [two, "192.0.2.62"],
      ])
        events.recordEvent({ site_key, type: "challenge", outcome: "ok", ip });
      await events.flush();
      const r = await send("POST", `/keys/${two}/blocks`, {
        action: "block",
        entity: "ip",
        filter: { field: "type", op: "eq", value: "challenge" },
        range: "24h",
        dryRun: true,
      });
      expect(r.json.count).toBe(2);
    });

    test("Explore names the project's custom signals on every key", async () => {
      await saveCustomSignals(one, [
        {
          id: "vip",
          name: "Vip",
          conditions: [{ field: "country", op: "eq", value: "PT" }],
        },
      ]);
      const { json } = await send("GET", `/keys/${two}/explore/schema`);
      expect(json.fields.find((f) => f.id === "signal").labels).toEqual({
        custom_vip: "Vip",
      });
    });

    test("a list a custom signal uses can't be deleted", async () => {
      const list = await send("POST", "/lists", {
        name: "Signal list",
        project: one,
        items: [
          { kind: "ip", value: "192.0.2.70" },
          { kind: "ip", value: "not-an-ip" },
        ],
      });
      expect(list.json).toMatchObject({
        success: true,
        added: 1,
        rejected: ["not-an-ip"],
      });
      const { id } = list.json;
      await saveCustomSignals(one, [
        {
          id: "vip",
          name: "Vip",
          conditions: [{ field: "list", op: "in_list", value: id }],
        },
      ]);
      expect((await send("DELETE", `/lists/${id}`)).status).toBe(409);
      await saveCustomSignals(one, []);
      expect((await send("DELETE", `/lists/${id}`)).status).toBe(200);
    });

    test("erasing an account by identifier takes it off the block list", async () => {
      await send("POST", `/keys/${two}/blocks`, {
        action: "block",
        targets: [{ kind: "email", value: "erase@example.com" }],
        note: "private",
      });
      const blocked = async () =>
        (await send("GET", `/keys/${two}/blocks`)).json.total;
      expect(await blocked()).toBe(1);
      await send("DELETE", `/keys/${two}/accounts`, {
        identifier: "erase@example.com",
      });
      expect(await blocked()).toBe(0);
    });
  });

  describe("applyBlocks", () => {
    test("blocks users, emails, devices, IPs and ranges and adds the rules", async () => {
      const res = await applyBlocks(SK, {
        action: "block",
        targets: [
          { kind: "user", value: USER },
          { kind: "email", value: "One@Example.com" },
          { kind: "device", value: FP },
          { kind: "ip", value: "192.0.2.7" },
          { kind: "cidr", value: "203.0.113.0/24" },
          { kind: "ip", value: "not an ip" },
          { kind: "phone", value: "+351" },
        ],
        expires: 3600,
        note: "Fraud ring",
        by: "dashboard",
      });
      expect(res.applied).toBe(5);
      expect(res.skipped).toEqual([
        { value: "not an ip", reason: "invalid" },
        { value: "+351", reason: "unknown_kind" },
      ]);
      const state = await blockState(SK, [
        `account:${USER}`,
        `visitor:${FP}`,
        "ip:192.0.2.7",
        "cidr:203.0.113.0/24",
        `account:${OTHER}`,
      ]);
      expect(state[`account:${USER}`]).toMatchObject({
        action: "block",
        note: "Fraud ring",
        by: "dashboard",
      });
      expect(state[`account:${USER}`].expiresAt).toBeGreaterThan(now);
      expect(state["cidr:203.0.113.0/24"].action).toBe("block");
      expect(state[`account:${OTHER}`]).toBeUndefined();
      const rules = await getRules(SK);
      expect(rules.slice(0, 3).map((r) => r.id)).toEqual([
        "blocklist-account",
        "blocklist",
        "challengelist",
      ]);
      expect(rules[2].action).toBe("challenge");
      expect(rules[2].accountStage).toBe(true);
    });

    test("an email resolves to its own account and never to a matching label", async () => {
      await db.send("SET", [`acl:${SK}:${OTHER}`, "vip@corp.example"]);
      const res = await applyBlocks(SK, {
        action: "allow",
        targets: [{ kind: "email", value: "VIP@corp.example" }],
        by: "sync",
      });
      expect(res.applied).toBe(1);
      const short = (
        await resolveIdentity(SK, { identifier: "vip@corp.example" })
      ).account.slice(0, 16);
      const state = await blockState(
        SK,
        [`account:${short}`, `account:${OTHER}`],
        { allow: true },
      );
      expect(state[`account:${short}`].action).toBe("allow");
      expect(state[`account:${OTHER}`]).toBeUndefined();
      await applyBlocks(SK, {
        action: "unallow",
        targets: [{ kind: "email", value: "vip@corp.example" }],
      });
      await db.del(`acl:${SK}:${OTHER}`);
    });

    test("stores IPv6 addresses and ranges in one canonical form", async () => {
      const res = await applyBlocks(SK, {
        action: "block",
        targets: [
          { kind: "ip", value: "2001:0DB8:0000::0001" },
          { kind: "cidr", value: "2001:0DB8:00aa::/48" },
          { kind: "ip", value: "999.1.1.1" },
          { kind: "ip", value: ":::" },
          { kind: "cidr", value: "1:2:3:4:5:6:7:8::9/64" },
        ],
      });
      expect(res.skipped.map((s) => s.value)).toEqual([
        "999.1.1.1",
        ":::",
        "1:2:3:4:5:6:7:8::9/64",
      ]);
      const state = await blockState(SK, [
        "ip:2001:db8::1",
        "cidr:2001:db8:aa::/48",
      ]);
      expect(Object.keys(state)).toHaveLength(2);
      const gone = await applyBlocks(SK, {
        action: "unblock",
        targets: [
          { kind: "ip", value: "2001:db8:0:0::1" },
          { kind: "cidr", value: "2001:db8:aa:0::/48" },
        ],
      });
      expect(gone.changed).toHaveLength(2);
    });

    test("hashes a site user id the way siteverify does", async () => {
      const res = await applyBlocks(SK, {
        action: "challenge",
        targets: [{ kind: "user", value: "user_42", siteId: true }],
        by: "sync",
      });
      expect(res.applied).toBe(1);
      const short = (
        await resolveIdentity(SK, { id: "user_42" })
      ).account.slice(0, 16);
      const state = await blockState(SK, [`account:${short}`]);
      expect(state[`account:${short}`]).toMatchObject({
        action: "challenge",
        expiresAt: null,
        by: "sync",
      });
    });

    test("is idempotent, moves entries between lists and unblocks", async () => {
      const again = await applyBlocks(SK, {
        action: "block",
        targets: [{ kind: "ip", value: "192.0.2.7" }],
        expires: 3600,
        note: "Fraud ring",
        by: "dashboard",
      });
      expect(again).toMatchObject({ applied: 1, changed: [] });
      await applyBlocks(SK, {
        action: "challenge",
        targets: [{ kind: "ip", value: "192.0.2.7" }],
      });
      const moved = await blockState(SK, ["ip:192.0.2.7"]);
      expect(moved["ip:192.0.2.7"].action).toBe("challenge");
      const blk = await db.send("HEXISTS", [
        `list:blk_${SK}:items`,
        "ip:192.0.2.7",
      ]);
      expect(Number(blk)).toBe(0);
      const gone = await applyBlocks(SK, {
        action: "unblock",
        targets: [{ kind: "ip", value: "192.0.2.7" }],
      });
      expect(gone.changed).toEqual([
        {
          kind: "ip",
          value: "192.0.2.7",
          previous: { action: "challenge", expiresAt: null, note: "" },
        },
      ]);
      expect(await blockState(SK, ["ip:192.0.2.7"])).toEqual({});
    });
  });

  describe("siteverify", () => {
    const verify = async (account, ctx = {}) => {
      const response = `${SK}:t${Math.random().toString(16).slice(2, 10)}:x`;
      await db.send("SET", [
        `token:${response}`,
        JSON.stringify({
          e: Date.now() + 60_000,
          c: { ip: "192.0.2.50", ...ctx },
        }),
      ]);
      return (
        await request("POST", "/siteverify", {
          secret: SECRET,
          response,
          account,
        })
      ).json;
    };

    test("asks challenged users to step up and denies blocked ones", async () => {
      const asked = await verify({ id: "user_42", event: "login" });
      expect(asked.account.verdict).toBe("challenge");
      expect(asked.account.policy.id).toBe("challengelist");
      expect(asked.account.methods?.length).toBeGreaterThan(0);
      await applyBlocks(SK, {
        action: "block",
        targets: [{ kind: "user", value: "user_42", siteId: true }],
      });
      const denied = await verify({ id: "user_42", event: "login" });
      expect(denied.account.verdict).toBe("deny");
      const fine = await verify({ id: "user_7", event: "login" });
      expect(fine.account.verdict).not.toBe("deny");
      expect(fine.account.policy?.id).not.toBe("challengelist");
    });
  });

  describe("admin routes", () => {
    test("gives each target its own expiry and drops older review decisions", async () => {
      const { decideAccount, reviewVerdicts } = await import(
        "../src/account/review.js"
      );
      const who = "00aa11bb22cc33dd";
      await decideAccount(SK, who, { decision: "challenge" });
      const r = await send("POST", `/keys/${SK}/blocks`, {
        action: "block",
        targets: [
          { kind: "user", value: who },
          { kind: "ip", value: "192.0.2.201", expires: 3600 },
        ],
      });
      expect(r.json.applied).toBe(2);
      const state = await blockState(SK, [`account:${who}`, "ip:192.0.2.201"]);
      expect(state[`account:${who}`].expiresAt).toBeNull();
      const left = state["ip:192.0.2.201"].expiresAt - Date.now();
      expect(left).toBeGreaterThan(3_500_000);
      expect(left).toBeLessThanOrEqual(3_600_000);
      expect((await reviewVerdicts(SK, [who]))[who]).toBeFalsy();
      await decideAccount(SK, who, { decision: "allow" });
      await send("POST", `/keys/${SK}/blocks`, {
        action: "unblock",
        targets: [
          { kind: "user", value: who },
          { kind: "ip", value: "192.0.2.201" },
        ],
      });
      expect((await reviewVerdicts(SK, [who]))[who]).toBeFalsy();
      expect(await blockState(SK, [`account:${who}`], { allow: true })).toEqual(
        {},
      );
    });

    test("flags put entries on one project list and block nobody", async () => {
      const targets = [
        { kind: "user", value: "00aa11bb22cc33ee" },
        { kind: "ip", value: "192.0.2.202" },
      ];
      const flag = (flagged, list = targets) =>
        send("POST", `/keys/${SK}/flags`, { flagged, targets: list });
      expect((await flag(false)).json).toMatchObject({ changed: [] });
      const first = await flag(true);
      expect(first.json.list.name).toBe("Flagged");
      expect(first.json.changed).toEqual(targets);
      expect((await flag(true)).json.changed).toEqual([]);
      const { getList } = await import("../src/policy/lists.js");
      expect((await getList(first.json.list.id)).items).toHaveLength(2);
      expect(
        await blockState(SK, ["account:00aa11bb22cc33ee", "ip:192.0.2.202"]),
      ).toEqual({});
      expect((await flag(false, [targets[0]])).json.changed).toEqual([
        targets[0],
      ]);
      const left = (await getList(first.json.list.id)).items;
      expect(left.map((i) => i.value)).toEqual(["192.0.2.202"]);
    });

    test("previews and blocks everyone an Explore filter matches", async () => {
      const filter = { field: "country", op: "eq", value: "PT" };
      const dry = await send("POST", `/keys/${SK}/blocks`, {
        action: "challenge",
        filter,
        entity: "device",
        range: "24h",
        dryRun: true,
      });
      expect(dry.status).toBe(200);
      expect(dry.json.count).toBe(2);
      expect(dry.json.sample.map((s) => s.value).sort()).toEqual([
        FP,
        "b".repeat(16),
      ]);
      expect(dry.json.capped).toBe(false);
      const users = await send("POST", `/keys/${SK}/blocks`, {
        action: "block",
        filter,
        entity: "user",
        range: "24h",
        dryRun: true,
      });
      expect(users.json.sample.find((s) => s.value === USER).label).toBe(
        "one@example.com",
      );
      const done = await send("POST", `/keys/${SK}/blocks`, {
        action: "challenge",
        filter,
        entity: "device",
        range: "24h",
        note: "Portuguese devices",
      });
      expect(done.json).toMatchObject({
        success: true,
        applied: 2,
        matched: 2,
      });
      expect(
        done.json.changed.find((c) => c.value === FP).previous,
      ).toMatchObject({ action: "block", note: "Fraud ring" });
      expect(
        done.json.changed.find((c) => c.value === "b".repeat(16)).previous,
      ).toBeNull();
      const bad = await send("POST", `/keys/${SK}/blocks`, {
        action: "block",
        filter: { field: "nope", op: "eq", value: 1 },
        entity: "ip",
      });
      expect(bad.status).toBe(400);
    });

    test("lists entries with labels and filters", async () => {
      const all = await send("GET", `/keys/${SK}/blocks`);
      expect(all.status).toBe(200);
      const user = all.json.rows.find((r) => r.value === USER);
      expect(user).toMatchObject({
        kind: "user",
        label: "one@example.com",
        action: "block",
        by: "dashboard",
      });
      const devices = await send(
        "GET",
        `/keys/${SK}/blocks?action=challenge&kind=device`,
      );
      expect(devices.json.rows.map((r) => r.value).sort()).toEqual([
        FP,
        "b".repeat(16),
      ]);
      const search = await send("GET", `/keys/${SK}/blocks?search=one@`);
      expect(search.json.rows.map((r) => r.value)).toEqual([USER]);
    });

    test("profiles and directory rows carry the block state", async () => {
      const profile = await send("GET", `/keys/${SK}/users/${USER}?range=24h`);
      expect(profile.json.block).toMatchObject({ action: "block" });
      const device = await send(
        "GET",
        `/keys/${SK}/devices/${"b".repeat(16)}?range=24h`,
      );
      expect(device.json.block).toMatchObject({
        action: "challenge",
        note: "Portuguese devices",
      });
      const ip = await send("GET", `/keys/${SK}/ips/198.51.100.3?range=24h`);
      expect(ip.json.block).toBeNull();
      const rows = await send("GET", `/keys/${SK}/entities/user?range=24h`);
      const row = rows.json.rows.find((r) => r.v === USER);
      expect(row.block.action).toBe("block");
      expect(rows.json.rows.find((r) => r.v === OTHER).block).toBeNull();
    });
  });

  describe("site sync", () => {
    const sync = (body) => request("POST", `/${SK}/sync`, body);

    test("needs the secret", async () => {
      const r = await sync({
        secret: "wrong",
        events: [{ action: "block", ip: "192.0.2.99" }],
      });
      expect(r.status).toBe(403);
    });

    test("applies bans in order, reports bad events and is idempotent", async () => {
      const body = {
        secret: SECRET,
        events: [
          { action: "block", user: { id: "user_9" }, reason: "Chargeback" },
          { action: "block", ip: "192.0.2.99", expires: 600 },
          { action: "challenge", device: "d".repeat(16) },
          {},
          { action: "block", ip: "nope" },
          { action: "unblock", ip: "192.0.2.99" },
        ],
      };
      body.events[3] = { action: "block" };
      const first = await sync(body);
      expect(first.status).toBe(200);
      expect(first.json.errors.map((e) => e.index)).toEqual([3, 4]);
      const short = (await resolveIdentity(SK, { id: "user_9" })).account.slice(
        0,
        16,
      );
      const state = await blockState(SK, [
        `account:${short}`,
        "ip:192.0.2.99",
        `visitor:${"d".repeat(16)}`,
      ]);
      expect(state[`account:${short}`]).toMatchObject({
        action: "block",
        note: "Chargeback",
        by: "sync",
      });
      expect(state["ip:192.0.2.99"]).toBeUndefined();
      expect(state[`visitor:${"d".repeat(16)}`].action).toBe("challenge");
      const second = await sync(body);
      expect(second.json.applied).toBe(first.json.applied);
      const after = await blockState(SK, [`account:${short}`]);
      expect(after[`account:${short}`].addedAt).toBe(
        state[`account:${short}`].addedAt,
      );
    });

    test("refuses wide ranges and never marks an IP or range safe", async () => {
      const r = await sync({
        secret: SECRET,
        events: [
          { action: "allow", ip: "0.0.0.0/0" },
          { action: "allow", ip: "::/0" },
          { action: "block", ip: "0.0.0.0/0" },
          { action: "block", ip: "2000::/3" },
          { action: "allow", ip: "198.51.100.0/24" },
          { action: "allow", ip: "198.51.100.9" },
          { action: "allow", ip: "198.51.100.9", user: { id: "user_9" } },
          { action: "block", ip: "198.51.100.0/24" },
          { action: "unblock", ip: "198.51.100.0/24" },
        ],
      });
      expect(r.status).toBe(200);
      expect(r.json.errors.map((e) => e.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
      expect(r.json.applied).toBe(2);
      const allowed = await db.send("HKEYS", [`list:alw_${SK}:items`]);
      expect(
        (allowed ?? []).filter(
          (e) => e.startsWith("ip:") || e.startsWith("cidr:"),
        ),
      ).toEqual([]);
      const blocked = await db.send("HKEYS", [`list:blk_${SK}:items`]);
      expect(blocked.some((e) => e.endsWith("/0") || e.endsWith("/3"))).toBe(
        false,
      );
    });

    test("only changes and removes what sync added", async () => {
      await applyBlocks(SK, {
        action: "block",
        targets: [{ kind: "ip", value: "198.51.100.77" }],
        by: "dashboard",
      });
      await applyBlocks(SK, {
        action: "block",
        targets: [{ kind: "ip", value: "198.51.100.78" }],
        by: "feed:fd_x",
        owner: "feed:fd_x",
      });
      const r = await sync({
        secret: SECRET,
        events: [
          { action: "unblock", ip: "198.51.100.77" },
          { action: "unblock", ip: "198.51.100.78" },
          { action: "challenge", ip: "198.51.100.77" },
        ],
      });
      expect(r.json.errors.map((e) => e.index)).toEqual([0, 1, 2]);
      expect(r.json.errors[0].error).toContain("left it alone");
      const state = await blockState(SK, [
        "ip:198.51.100.77",
        "ip:198.51.100.78",
      ]);
      expect(state["ip:198.51.100.77"]).toMatchObject({
        action: "block",
        by: "dashboard",
      });
      expect(state["ip:198.51.100.78"].by).toBe("feed:fd_x");
    });

    test("caps a call at 1,000 events", async () => {
      const r = await sync({
        secret: SECRET,
        events: Array.from({ length: 1001 }, () => ({
          action: "block",
          ip: "192.0.2.1",
        })),
      });
      expect(r.status).toBe(422);
    });
  });

  describe("entity webhooks", () => {
    test("send blocks and unblocks, but not synced ones", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      const received = [];
      const hook = Bun.serve({
        port: 0,
        async fetch(req) {
          received.push(await req.json());
          return new Response("ok");
        },
      });
      await webhooks.saveWebhooks(SK, [
        {
          id: "wh_entity",
          url: `http://localhost:${hook.port}/hook`,
          triggers: ["entity_blocked", "entity_unblocked"],
          enabled: true,
          secret: webhooks.newWebhookSecret(),
        },
      ]);
      await applyBlocks(SK, {
        action: "block",
        targets: [{ kind: "ip", value: "192.0.2.123" }],
        note: "Spam",
        by: "mcp",
      });
      await applyBlocks(SK, {
        action: "block",
        targets: [{ kind: "ip", value: "192.0.2.124" }],
        by: "sync",
      });
      await applyBlocks(SK, {
        action: "challenge",
        targets: [{ kind: "ip", value: "192.0.2.125" }],
      });
      await applyBlocks(SK, {
        action: "unblock",
        targets: [{ kind: "ip", value: "192.0.2.123" }],
      });
      for (let i = 0; i < 100 && received.length < 2; i++) await Bun.sleep(20);
      await Bun.sleep(100);
      hook.stop(true);
      await webhooks.saveWebhooks(SK, []);
      await saveServerSettings({ webhookAllowPrivate: false });
      expect(received.map((p) => p.trigger)).toEqual([
        "entity_blocked",
        "entity_unblocked",
      ]);
      expect(received[0]).toMatchObject({ type: "cap.entity", site_key: SK });
      expect(received[0].entities).toEqual([
        {
          siteKey: SK,
          action: "block",
          kind: "ip",
          value: "192.0.2.123",
          label: null,
          expiresAt: null,
          note: "Spam",
          by: "mcp",
        },
      ]);
      expect(received[1].entities[0]).toMatchObject({
        action: "unblock",
        note: "Spam",
      });
    });

    test("accepts entity triggers on key webhooks", () => {
      const { hook, error } = webhooks.validateWebhook(
        {
          url: "https://example.com/hook",
          triggers: ["entity_blocked", "entity_challenged"],
        },
        null,
        SK,
      );
      expect(error).toBeUndefined();
      expect(hook.triggers).toEqual(["entity_blocked", "entity_challenged"]);
      expect(webhooks.testPayload(SK, hook).entities[0].action).toBe("block");
    });
  });

  describe("list names", () => {
    test("are unique per project, ignoring case", async () => {
      const first = await send("POST", "/lists", {
        name: "Chargebacks",
        project: SK,
      });
      expect(first.status).toBe(200);
      const dupe = await send("POST", "/lists", {
        name: " chargebacks ",
        project: SK,
      });
      expect(dupe.status).toBe(409);
      const other = await send("POST", "/lists", {
        name: "Refunds",
        project: SK,
      });
      const rename = await send("PUT", `/lists/${other.json.id}`, {
        name: "CHARGEBACKS",
      });
      expect(rename.status).toBe(409);
      const same = await send("PUT", `/lists/${first.json.id}`, {
        name: "chargebacks",
      });
      expect(same.status).toBe(200);
      const elsewhere = await send("POST", "/lists", {
        name: "Chargebacks",
        project: (
          await send("POST", "/keys", {
            level: "balanced",
            name: "Another project",
          })
        ).json.siteKey,
      });
      expect(elsewhere.status).toBe(200);
    });
  });

  test("a cluster reads as blocked once every account in it is", async () => {
    const { listClusters } = await import("../src/account/clusters.js");
    const { accountRisk } = await import("../src/account/admin.js");
    const site = "c1057e4b10";
    const fp = "fedcba9876543210";
    const accounts = ["a", "b", "c"].map((d) => d.repeat(16));
    const now = Date.now();
    for (const [i, account] of accounts.entries())
      events.recordEvent({
        site_key: site,
        type: "account",
        account,
        action: "login:success:password",
        outcome: "pass",
        ip: `198.51.100.${i + 40}`,
        fp,
        risk_ato: 90,
        ts: now - (i + 1) * 60_000,
      });
    await events.flush();
    const cluster = async () =>
      (
        await listClusters(site, {
          siteKey: site,
          from: now - 86_400_000,
          to: Date.now() + 1000,
        })
      ).rows[0];
    const block = (action, targets) => applyBlocks(site, { action, targets });
    const users = accounts.map((value) => ({ kind: "user", value }));
    const device = async () =>
      (await accountRisk(site)).devices.find((d) => d.fp === fp);

    expect((await cluster()).block).toBeNull();
    expect((await device()).block).toBeNull();
    await block("block", users.slice(0, 2));
    expect((await cluster()).block).toBeNull();
    await block("block", [...users.slice(2), { kind: "device", value: fp }]);
    expect((await cluster()).block).toMatchObject({ action: "block" });
    expect((await device()).block).toMatchObject({ action: "block" });
    await block("unblock", users.slice(0, 1));
    expect((await cluster()).block).toBeNull();
  });
}
