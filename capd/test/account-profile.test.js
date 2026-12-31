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
  test.skip(`account profile skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-profile-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-profile-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia().use(auth).use(server).use(policyRoutes);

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

  const call = async (method, path, body) => {
    const res = await app.handle(
      new Request(`http://localhost/server${path}`, {
        method,
        headers: {
          Authorization: admin,
          ...(body && { "Content-Type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const { json: created } = await call("POST", "/keys", {
    level: "balanced",
    name: "Profile",
  });
  const { siteKey } = created;
  await app.handle(
    new Request(`http://localhost/server/keys/${siteKey}/config`, {
      method: "PUT",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ account: { enabled: true } }),
    }),
  );

  const OWNER = "a".repeat(16);
  const OTHER = "b".repeat(16);
  const FULL = "a".repeat(64);
  const HOME = "1111111111111111";
  const PHONE = "2222222222222222";
  const now = Date.now();
  const proofAt = now - 3 * 3_600_000;

  const ev = (fields) =>
    events.recordEvent({
      site_key: siteKey,
      type: "account",
      ip: "192.0.2.1",
      country: "PT",
      city: "Lisbon",
      lat: 38.72,
      lon: -9.14,
      asn: 64500,
      asn_org: "Home ISP",
      browser: "Firefox",
      os: "macOS",
      platform: "desktop",
      fp: HOME,
      ...fields,
    });

  ev({
    account: OWNER,
    action: "login:attempt",
    outcome: "pass",
    token_id: "tok1",
    flags: ["method:password"],
    ts: now - 4 * 3_600_000,
  });
  ev({
    account: OWNER,
    action: "login:succeeded",
    outcome: "pass",
    token_id: "tok1",
    ts: now - 4 * 3_600_000 + 1000,
  });
  ev({
    account: OWNER,
    action: "login:stepup",
    outcome: "pass",
    reason: "stepup_passed",
    ts: proofAt,
  });
  ev({
    account: OWNER,
    action: "login:attempt",
    outcome: "challenge",
    reason: "new_network_after_failures",
    rule: "watch-phones",
    flags: ["account:new_network_after_failures", "signal:new_isp"],
    fp: PHONE,
    ip: "198.51.100.7",
    country: "ES",
    city: "Madrid",
    lat: 40.42,
    lon: -3.7,
    asn: 64502,
    asn_org: "Mobile Co",
    browser: "Safari",
    os: "iOS",
    platform: "mobile",
    ts: now - 3_600_000,
  });
  ev({
    account: OTHER,
    action: "login:attempt",
    outcome: "pass",
    ts: now - 2 * 3_600_000,
  });
  ev({
    account: OTHER,
    action: "login:failed:bad_password",
    outcome: "pass",
    reason: "bad_password",
    ts: now - 2 * 3_600_000 + 500,
  });
  ev({
    account: OWNER,
    action: "signup:attempt",
    outcome: "block",
    rule: "watch-phones",
    ts: now - 10 * 86_400_000,
  });
  events.recordEvent({
    site_key: siteKey,
    type: "redeem",
    outcome: "pass",
    ip: "192.0.2.1",
    fp: HOME,
    token_id: "tok1",
    score: 0.42,
    ts: now - 4 * 3_600_000 - 2000,
  });
  await events.flush();

  await db.send("SET", [`ach:${siteKey}:${OWNER}`, FULL]);
  await db.send("HSET", [
    `acct:${siteKey}:${FULL}`,
    "lb",
    "Owner@Example.com",
    "ca",
    String(now - 400 * 86_400_000),
    "mfa",
    "1",
    "evf",
    "1",
    "tr",
    JSON.stringify({ plan: "pro" }),
    "d:dev-home",
    String(proofAt + 20),
    "df:dev-home",
    String(proofAt + 20),
    "n:64500:PT",
    String(proofAt + 20),
  ]);

  const { json: list } = await call("POST", "/lists", {
    name: "Watched devices",
    project: siteKey,
  });
  await call("POST", `/lists/${list.id}/items`, {
    items: [{ kind: "visitor", value: PHONE }],
  });

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("user profile", () => {
    test("rejects bad hashes, unknown accounts and keys", async () => {
      expect((await call("GET", `/keys/${siteKey}/users/xyz`)).status).toBe(
        404,
      );
      expect(
        (await call("GET", `/keys/${siteKey}/users/${"c".repeat(16)}`)).status,
      ).toBe(404);
      expect((await call("GET", `/keys/nope/users/${OWNER}`)).status).toBe(404);
    });

    test("returns scores, traits and linked entities", async () => {
      const r = await call("GET", `/keys/${siteKey}/users/${OWNER}`);
      expect(r.status).toBe(200);
      const j = r.json;
      expect(j.label).toBe("Owner@Example.com");
      expect(j.held).toBe(true);
      expect(j.traits).toMatchObject({
        emailDomain: "example.com",
        name: null,
        mfa: true,
        emailVerified: true,
      });
      expect(j.traits.registeredAt).toBe(now - 400 * 86_400_000);
      expect(j.traits.custom).toEqual({ plan: "pro" });
      expect(j.scores.bot).toEqual({ latest: 42, max: 42 });
      expect(j.totals.events).toBe(5);
      expect(j.totals.devices).toBe(2);
      expect(j.countries.map((c) => c.v).sort()).toEqual(["ES", "PT"]);
      const [phone, home] = j.linked.devices;
      expect(phone).toMatchObject({
        fp: PHONE,
        browser: "Safari",
        os: "iOS",
        n: 1,
        challenged: 1,
        trusted: false,
      });
      expect(phone.lists).toEqual([{ id: list.id, name: "Watched devices" }]);
      expect(home).toMatchObject({ fp: HOME, n: 4, trusted: true, lists: [] });
      expect(j.linked.ips.map((i) => i.ip)).toEqual([
        "198.51.100.7",
        "192.0.2.1",
      ]);
      expect(j.linked.ips[1]).toMatchObject({ org: "Home ISP", n: 4 });
      expect(j.linked.networks.map((n) => n.asn).sort()).toEqual([
        64500, 64502,
      ]);
      expect(j.locations.map((l) => l.city).sort()).toEqual([
        "Lisbon",
        "Madrid",
      ]);
      expect(j.trust.browsers).toEqual([
        {
          id: "dev-home",
          at: proofAt + 20,
          first: proofAt + 20,
          fp: HOME,
        },
      ]);
      expect(j.trust.networks[0]).toMatchObject({ asn: 64500, country: "PT" });
      expect(j.lists).toEqual([]);
      expect(j.activity.range.bucket).toBe(86_400_000);
      expect(j.activity.series.reduce((s, b) => s + b.attempts, 0)).toBe(3);
    });

    test("pages events with bot scores from the solve", async () => {
      const first = await call(
        "GET",
        `/keys/${siteKey}/users/${OWNER}?limit=3`,
      );
      expect(first.json.events.events).toHaveLength(3);
      expect(first.json.events.next).toBeTruthy();
      expect(first.json.events.events[0].fp).toBe(PHONE);
      const rest = await call(
        "GET",
        `/keys/${siteKey}/users/${OWNER}?limit=3&cursor=${first.json.events.next}`,
      );
      expect(rest.json.events.events).toHaveLength(2);
      const only = await call(
        "GET",
        `/keys/${siteKey}/users/${OWNER}?limit=3&only=events&cursor=${first.json.events.next}`,
      );
      expect(Object.keys(only.json).sort()).toEqual(["account", "events"]);
      expect(only.json.events.events.map((e) => e.id)).toEqual(
        rest.json.events.events.map((e) => e.id),
      );
      expect(rest.json.events.next).toBeNull();
      expect(first.json.events.events[0].lists).toEqual([
        { id: list.id, name: "Watched devices" },
      ]);
      const scored = [...first.json.events.events, ...rest.json.events.events]
        .filter((e) => e.token_id === "tok1")
        .map((e) => e.bot);
      expect(scored).toEqual([42, 42]);
    });

    test("respects the range", async () => {
      const r = await call("GET", `/keys/${siteKey}/users/${OWNER}?range=24h`);
      expect(r.json.totals.events).toBe(4);
      const wide = await call(
        "GET",
        `/keys/${siteKey}/users/${OWNER}?range=90d`,
      );
      expect(wide.json.totals.events).toBe(5);
    });

    test("shows list membership for the account", async () => {
      await call("POST", `/lists/${list.id}/items`, {
        items: [{ kind: "account", value: OWNER }],
      });
      const r = await call("GET", `/keys/${siteKey}/users/${OWNER}`);
      expect(r.json.lists).toEqual([{ id: list.id, name: "Watched devices" }]);
      await call("DELETE", `/lists/${list.id}/items`, {
        items: [{ kind: "account", value: OWNER }],
      });
    });
  });

  describe("device profile", () => {
    test("rejects bad and unknown fingerprints", async () => {
      expect((await call("GET", `/keys/${siteKey}/devices/nope`)).status).toBe(
        404,
      );
      expect(
        (await call("GET", `/keys/${siteKey}/devices/${"3".repeat(16)}`))
          .status,
      ).toBe(404);
    });

    test("lists every account on the device with outcomes", async () => {
      const r = await call("GET", `/keys/${siteKey}/devices/${HOME}`);
      expect(r.status).toBe(200);
      const j = r.json;
      expect(j.multipleAccounts).toBe(true);
      expect(j.device).toMatchObject({ browser: "Firefox", os: "macOS" });
      expect(j.totals.events).toBe(7);
      expect(j.scores.bot.latest).toBe(42);
      const owner = j.accounts.find((a) => a.account === OWNER);
      const other = j.accounts.find((a) => a.account === OTHER);
      expect(owner).toMatchObject({
        label: "Owner@Example.com",
        outcome: "denied",
        blocked: 1,
        succeeded: 1,
        trusted: true,
        stepups: 1,
      });
      expect(other).toMatchObject({
        outcome: "failed",
        trusted: false,
        failed: 1,
      });
      expect(j.trustedBy).toEqual([OWNER]);
      expect(j.ips.map((i) => i.ip)).toEqual(["192.0.2.1"]);
      expect(j.countries).toEqual([expect.objectContaining({ v: "PT", n: 6 })]);
      expect(j.lists).toEqual([]);
      expect(j.events.events).toHaveLength(7);
      expect(j.events.events.find((e) => e.type === "redeem").bot).toBe(42);
    });

    test("shows the lists a device is on", async () => {
      const r = await call("GET", `/keys/${siteKey}/devices/${PHONE}`);
      expect(r.json.lists).toEqual([{ id: list.id, name: "Watched devices" }]);
      expect(r.json.multipleAccounts).toBe(false);
      expect(r.json.accounts[0]).toMatchObject({
        account: OWNER,
        outcome: "challenged",
      });
    });
  });

  describe("score explanations and timeline filters", async () => {
    const { json: key } = await call("POST", "/keys", {
      level: "balanced",
      name: "Explain",
    });
    const sk = key.siteKey;
    await app.handle(
      new Request(`http://localhost/server/keys/${sk}/config`, {
        method: "PUT",
        headers: { Authorization: admin, "Content-Type": "application/json" },
        body: JSON.stringify({ account: { enabled: true } }),
      }),
    );
    const USER = "e".repeat(16);
    const HOME_FP = "5555555555555555";
    const EVIL = "6666666666666666";
    const at = (h) => now - h * 3_600_000;
    const base = {
      site_key: sk,
      type: "account",
      account: USER,
      ip: "192.0.2.20",
      country: "PT",
      asn: 64500,
      asn_org: "Home ISP",
      browser: "Firefox",
      os: "macOS",
      fp: HOME_FP,
    };
    const away = {
      fp: EVIL,
      ip: "203.0.113.9",
      country: "NL",
      asn: 64999,
      asn_org: "Hoster",
      browser: "HeadlessChrome",
      os: "Linux",
    };
    const rec = (fields) => events.recordEvent({ ...base, ...fields });
    rec({
      action: "login:attempt",
      outcome: "pass",
      token_id: "tA",
      risk_ato: 30,
      risk_abuse: 5,
      flags: ["signal:new_isp"],
      ts: at(5),
    });
    rec({
      ...away,
      action: "login:attempt",
      outcome: "challenge",
      rule: "r1",
      token_id: "tB",
      risk_ato: 88,
      risk_abuse: 20,
      flags: [
        "method:password",
        "account:new_network_after_failures",
        "signal:new_device",
        "signal:datacenter_ip",
      ],
      ts: at(3),
    });
    rec({
      ...away,
      action: "login:failed:bad_password",
      outcome: "pass",
      token_id: "tB",
      risk_ato: 88,
      risk_abuse: 20,
      ts: at(3) + 500,
    });
    rec({
      ...away,
      action: "login:attempt",
      outcome: "pass",
      token_id: "tC",
      risk_ato: 75,
      risk_abuse: 10,
      flags: ["signal:new_device"],
      ts: at(2),
    });
    rec({
      ...away,
      action: "login:succeeded",
      outcome: "pass",
      token_id: "tC",
      risk_ato: 75,
      risk_abuse: 10,
      ts: at(2) + 500,
    });
    rec({
      action: "login:attempt",
      outcome: "pass",
      token_id: "tD",
      risk_ato: 10,
      risk_abuse: 0,
      flags: ["signal:new_language"],
      ts: at(1),
    });
    rec({
      action: "login:succeeded",
      outcome: "pass",
      token_id: "tD",
      risk_ato: 10,
      risk_abuse: 0,
      ts: at(1) + 300,
    });
    await events.flush();

    test("says where an impossible trip started", async () => {
      const account = "f".repeat(USER.length);
      const trip = { account, fp: "c".repeat(HOME_FP.length), risk_ato: 40 };
      rec({
        ...trip,
        action: "login:succeeded",
        city: "Lisbon",
        lat: 38.7,
        lon: -9.1,
        ts: at(2),
      });
      rec({
        ...trip,
        action: "login:attempt",
        outcome: "challenge",
        token_id: "tTrip",
        ip: "192.0.2.77",
        country: "JP",
        city: "Tokyo",
        lat: 35.7,
        lon: 139.7,
        flags: ["signal:impossible_travel"],
        ts: at(1),
      });
      await events.flush();
      const { json: j } = await call("GET", `/keys/${sk}/users/${account}`);
      const { latest } = j.explain.account_takeover;
      expect(latest).toMatchObject({ city: "Tokyo", country: "JP" });
      expect(latest.cameFrom).toMatchObject({ city: "Lisbon", country: "PT" });
    });

    test("explains the latest and peak takeover scores", async () => {
      const { json: j } = await call("GET", `/keys/${sk}/users/${USER}`);
      expect(j.scores.account_takeover).toEqual({ latest: 10, max: 88 });
      const { latest, peak } = j.explain.account_takeover;
      expect(latest).toMatchObject({
        value: 10,
        action: "login:attempt",
        ts: at(1),
        factors: [{ flag: "signal:new_language", weight: 5, points: 5 }],
      });
      expect(peak).toMatchObject({
        value: 88,
        action: "login:attempt",
        outcome: "challenge",
        rule: "r1",
        fp: EVIL,
        country: "NL",
        org: "Hoster",
        ts: at(3),
        proof: false,
      });
      expect(peak.factors).toEqual([
        { flag: "account:new_network_after_failures", weight: 45, points: 45 },
        { flag: "signal:datacenter_ip", weight: 20, points: 11 },
        { flag: "signal:new_device", weight: 15, points: 7 },
      ]);
      expect(j.explain.account_abuse.peak).toMatchObject({ value: 20 });
      expect(j.explain.account_abuse.peak.factors).toEqual([
        { flag: "signal:datacenter_ip", weight: 30, points: 20 },
      ]);
      expect(j.explain.bot).toEqual({ latest: null, peak: null });
    });

    test("summarizes risky events into a takeover story", async () => {
      const { json: j } = await call("GET", `/keys/${sk}/users/${USER}`);
      expect(j.takeover).toMatchObject({
        threshold: 70,
        first: { ts: at(3) },
        attempts: 2,
        challenged: 1,
        denied: 0,
        failed: 1,
        succeeded: 1,
        lastSuccess: { ts: at(2) + 500 },
        proved: 0,
      });
      expect(j.takeover.countries).toEqual([
        expect.objectContaining({ v: "NL", n: 4 }),
      ]);
      expect(j.takeover.devices[0]).toMatchObject({
        v: EVIL,
        browser: "HeadlessChrome",
      });
      expect(j.totals).toMatchObject({ devices: 2, countries: 2 });
    });

    test("counts and narrows the timeline", async () => {
      const { json: j } = await call("GET", `/keys/${sk}/users/${USER}`);
      expect(j.facets.events).toEqual([{ id: "login", label: "Login", n: 7 }]);
      expect(j.facets.statuses).toEqual({
        attempt: 4,
        succeeded: 2,
        failed: 1,
      });
      expect(j.facets.outcomes).toEqual({ pass: 6, challenge: 1 });
      const page = async (q) =>
        (await call("GET", `/keys/${sk}/users/${USER}?only=events&${q}`)).json
          .events.events;
      expect((await page("status=failed")).map((e) => e.action)).toEqual([
        "login:failed:bad_password",
      ]);
      expect(await page("event=login&status=succeeded")).toHaveLength(2);
      expect((await page("outcome=challenge")).map((e) => e.token_id)).toEqual([
        "tB",
      ]);
      expect((await page("changes=1")).map((e) => e.token_id)).toEqual([
        "tC",
        "tB",
        "tA",
      ]);
      expect(await page("event=signup")).toHaveLength(0);
      expect(
        (await call("GET", `/keys/${sk}/users/${USER}?outcome=nope`)).status,
      ).toBe(422);
    });

    test("explains a device's scores and who it targeted", async () => {
      const { json: j } = await call("GET", `/keys/${sk}/devices/${EVIL}`);
      expect(j.explain.account_takeover.latest).toMatchObject({
        value: 75,
        action: "login:attempt",
        ts: at(2),
      });
      expect(j.takeover.accounts).toEqual([
        expect.objectContaining({ v: USER, n: 4 }),
      ]);
      expect(j.accounts[0].trust).toEqual({ browsers: [], networks: [] });
      expect(j.facets.statuses).toMatchObject({ attempt: 2 });
    });
  });

  describe("account insight", () => {
    test("counts logins against the previous period", async () => {
      const r = await call(
        "GET",
        `/keys/${siteKey}/accounts/insight?range=24h&event=login`,
      );
      expect(r.status).toBe(200);
      const j = r.json;
      expect(j.current).toMatchObject({
        attempts: 3,
        failed: 1,
        succeeded: 1,
        allowed: 2,
        challenged: 1,
        denied: 0,
        accounts: 2,
      });
      expect(j.previous.attempts).toBe(0);
      expect(j.series.reduce((s, b) => s + b.attempts, 0)).toBe(3);
      expect(j.rules).toEqual([
        expect.objectContaining({ v: "watch-phones", n: 1, challenged: 1 }),
      ]);
      expect(j.signals.map((s) => [s.kind, s.id]).sort()).toEqual([
        ["account", "new_network_after_failures"],
        ["signal", "new_isp"],
      ]);
    });

    test("switches to signups and widens the range", async () => {
      const r = await call(
        "GET",
        `/keys/${siteKey}/accounts/insight?range=30d&event=signup`,
      );
      expect(r.json.current).toMatchObject({ attempts: 1, denied: 1 });
      expect(r.json.rules).toEqual([
        expect.objectContaining({ v: "watch-phones", n: 1, denied: 1 }),
      ]);
      expect(
        (
          await call(
            "GET",
            `/keys/${siteKey}/accounts/insight?event=transaction`,
          )
        ).status,
      ).toBe(422);
    });
  });

  describe("linked entity scores", () => {
    test("adds the latest scores to devices, accounts and risky lists", async () => {
      const { json: key } = await call("POST", "/keys", {
        level: "balanced",
        name: "Scores",
      });
      const sk = key.siteKey;
      await app.handle(
        new Request(`http://localhost/server/keys/${sk}/config`, {
          method: "PUT",
          headers: { Authorization: admin, "Content-Type": "application/json" },
          body: JSON.stringify({ account: { enabled: true } }),
        }),
      );
      const USER = "d".repeat(16);
      const DEVICE = "4444444444444444";
      const base = {
        site_key: sk,
        type: "account",
        ip: "192.0.2.9",
        fp: DEVICE,
        browser: "Chrome",
        os: "Windows",
      };
      events.recordEvent({
        ...base,
        account: USER,
        action: "login:attempt",
        outcome: "challenge",
        risk_ato: 40,
        risk_abuse: 10,
        ts: now - 2 * 3_600_000,
      });
      events.recordEvent({
        ...base,
        account: USER,
        action: "login:attempt",
        outcome: "challenge",
        risk_ato: 82,
        risk_abuse: 30,
        ts: now - 3_600_000,
      });
      events.recordEvent({
        ...base,
        type: "redeem",
        outcome: "pass",
        token_id: "tok-scores",
        score: 0.9,
        ts: now - 3_600_000 - 1000,
      });
      await events.flush();

      const user = await call("GET", `/keys/${sk}/users/${USER}`);
      expect(user.json.linked.devices[0]).toMatchObject({
        fp: DEVICE,
        scores: { ato: 82, abuse: 30, bot: 90 },
      });
      const device = await call("GET", `/keys/${sk}/devices/${DEVICE}`);
      expect(device.json.accounts[0]).toMatchObject({
        account: USER,
        scores: { ato: 82, abuse: 30, bot: null },
      });
      const overview = await call(
        "GET",
        `/keys/${sk}/accounts/overview?range=24h`,
      );
      expect(overview.json.risk.users[0]).toMatchObject({
        account: USER,
        bot: null,
      });
      expect(overview.json.risk.devices[0]).toMatchObject({
        fp: DEVICE,
        bot: 90,
      });
    });
  });
}
