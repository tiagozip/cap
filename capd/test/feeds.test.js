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
  redisAvailable = true;
} catch (e) {
  console.warn("[feeds-test] redis not available, skipping:", e.message);
}

if (!redisAvailable) {
  test.skip(`feeds skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `feeds-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-feeds-${process.pid}`;

  await (await import("../src/events/index.js")).initEvents();
  const { saveServerSettings } = await import("../src/server-settings.js");
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { feedRoutes } = await import("../src/feed-routes.js");
  const { db } = await import("../src/db.js");
  const { applyBlocks, blockState } = await import(
    "../src/account/blocking.js"
  );
  const feeds = await import("../src/policy/feeds.js");
  const { parseFeed, validateFeed, runFeed, FEED_MAX_ENTRIES } = feeds;
  const { parseCidr } = await import("../src/policy/ip.js");

  const app = new Elysia().use(auth).use(server).use(feedRoutes);

  const call = async (method, path, { body, auth: authHeader } = {}) => {
    const headers = {};
    if (authHeader) headers.Authorization = authHeader;
    if (body) headers["Content-Type"] = "application/json";
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, json, headers: res.headers };
  };

  const login = await call("POST", "/auth/login", {
    body: { admin_key: process.env.ADMIN_KEY },
  });
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: login.json.session_token,
      hash: login.json.hashed_token,
    }),
  )}`;
  const siteKey = (
    await call("POST", "/server/keys", {
      body: { level: "balanced", name: "Feeds" },
      auth: admin,
    })
  ).json.siteKey;

  const served = { body: "", etag: null, status: 200, location: null };
  let lastIfNoneMatch = null;
  const origin = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      lastIfNoneMatch = req.headers.get("if-none-match");
      if (served.location)
        return new Response(null, {
          status: 302,
          headers: { location: served.location },
        });
      if (served.etag && lastIfNoneMatch === served.etag)
        return new Response(null, { status: 304 });
      return new Response(served.body, {
        status: served.status,
        headers: served.etag ? { etag: served.etag } : {},
      });
    },
  });
  const feedUrl = `http://127.0.0.1:${origin.port}/bans.txt`;

  const serve = (body, extra = {}) =>
    Object.assign(served, {
      body,
      etag: null,
      status: 200,
      location: null,
      ...extra,
    });

  const entryState = async (...entries) => blockState(siteKey, entries);

  afterAll(async () => {
    await saveServerSettings({ webhookAllowPrivate: false });
    origin.stop(true);
    const keys = await db.send("KEYS", ["*"]);
    if (keys?.length) await db.send("DEL", keys);
  });

  describe("parsing", () => {
    test("lines skip blanks and comments", () => {
      const { values, invalid } = parseFeed(
        "# bans\n1.2.3.4\n\n5.6.7.8  # spam\r\n1.2.3.4\n",
        { format: "lines", kind: "ip" },
      );
      expect(values).toEqual(["1.2.3.4", "5.6.7.8"]);
      expect(invalid).toBe(0);
    });

    test("a long run of spaces parses in linear time", () => {
      const started = performance.now();
      const { values } = parseFeed(`1.2.3.4${" ".repeat(200_000)}x\n5.6.7.8`, {
        format: "lines",
        kind: "ip",
      });
      expect(values).toEqual(["5.6.7.8"]);
      expect(performance.now() - started).toBeLessThan(1000);
    });

    test("a feed can't list a range wider than /8 or /16 on IPv6", () => {
      const { values, invalid } = parseFeed(
        "0.0.0.0/0\n10.0.0.0/7\n10.0.0.0/8\n::/0\n2001:db8::/32\n",
        { format: "lines", kind: "cidr" },
      );
      expect(values).toEqual(["10.0.0.0/8", "2001:db8::/32"]);
      expect(invalid).toBe(3);
    });

    test("ranges need a whole prefix and real octets", () => {
      expect(parseCidr("10.0.0.0/8")).toBeTruthy();
      expect(parseCidr("2001:db8::/32")).toBeTruthy();
      for (const bad of [
        "10.0.0.0/8junk",
        "10.0.0.0/8/9",
        "10.0.0.0/",
        "10.0.0.0/1e1",
        "999.0.0.0/8",
        "10.0.0.0/33",
        "2001:db8::/129",
      ])
        expect(parseCidr(bad)).toBeNull();
    });

    test("csv reads the named column or the first one", () => {
      expect(
        parseFeed('id,email\n1,"Jane@Example.com"\n2,bob@example.com\n', {
          format: "csv",
          kind: "email",
        }).values,
      ).toEqual(["jane@example.com", "bob@example.com"]);
      expect(
        parseFeed('user_42,"note, with comma"\nuser_43,x', {
          format: "csv",
          kind: "user",
        }).values,
      ).toEqual(["user_42", "user_43"]);
      expect(
        parseFeed('value\n"a""b"\n', { format: "csv", kind: "user" }).values,
      ).toEqual(['a"b']);
    });

    test("json takes strings, objects and wrapped lists", () => {
      expect(
        parseFeed('["1.1.1.1", {"ip": "2.2.2.2"}, {"value": "3.3.3.3"}]', {
          format: "json",
          kind: "ip",
        }).values,
      ).toEqual(["1.1.1.1", "2.2.2.2", "3.3.3.3"]);
      expect(
        parseFeed('{"entries": [{"id": "u1"}, {"id": 7}, {"x": 1}]}', {
          format: "json",
          kind: "user",
        }),
      ).toEqual({ values: ["u1", "7"], invalid: 1 });
      expect(() => parseFeed("{nope", { format: "json", kind: "ip" })).toThrow(
        "valid JSON",
      );
      expect(() =>
        parseFeed('{"a": 1}', { format: "json", kind: "ip" }),
      ).toThrow("must be a list");
    });

    test("caps the entry count", () => {
      const many = Array.from(
        { length: FEED_MAX_ENTRIES + 1 },
        (_, i) => `u${i}`,
      ).join("\n");
      expect(() => parseFeed(many, { format: "lines", kind: "user" })).toThrow(
        "more than 50,000 entries",
      );
    });
  });

  describe("validation", () => {
    const base = {
      name: "Bans",
      url: "https://example.com/bans.txt",
      format: "lines",
      kind: "ip",
      action: "block",
      interval: 300,
    };

    test("accepts a public URL", () => {
      expect(validateFeed(base, null).feed).toMatchObject({
        name: "Bans",
        interval: 300,
        enabled: true,
        headers: [],
      });
    });

    test("refuses private, loopback and link-local URLs", () => {
      for (const url of [
        "http://127.0.0.1/x",
        "http://localhost/x",
        "http://10.0.0.5/x",
        "http://169.254.169.254/latest",
        "http://[::1]/x",
        "http://[fe80::1]/x",
      ])
        expect(validateFeed({ ...base, url }, null).field).toBe("url");
      expect(
        validateFeed({ ...base, url: "ftp://example.com/x" }, null).error,
      ).toContain("https");
      expect(
        validateFeed({ ...base, url: "https://u:p@example.com/x" }, null).error,
      ).toContain("header");
    });

    test("needs an interval of at least five minutes", () => {
      expect(validateFeed({ ...base, interval: 60 }, null).field).toBe(
        "interval",
      );
    });

    test("keeps saved header values when left blank", () => {
      const current = {
        ...base,
        headers: [{ name: "Authorization", value: "Bearer s3cret" }],
      };
      const { feed } = validateFeed(
        { headers: [{ name: "Authorization", value: "" }] },
        current,
      );
      expect(feed.headers).toEqual([
        { name: "Authorization", value: "Bearer s3cret" },
      ]);
    });

    test("drops saved header values when the feed moves to another host", () => {
      const current = {
        ...base,
        headers: [{ name: "Authorization", value: "Bearer s3cret" }],
      };
      const moved = { url: "https://attacker.example/list" };
      expect(validateFeed(moved, current).feed.headers).toEqual([]);
      expect(
        validateFeed(
          { ...moved, headers: [{ name: "Authorization", value: "" }] },
          current,
        ).field,
      ).toBe("headers");
    });
  });

  describe("running", () => {
    const feed = {
      id: "fd_test1",
      secret: "whsec_test",
      name: "Test",
      url: feedUrl,
      format: "lines",
      kind: "ip",
      action: "block",
      interval: 300,
      enabled: true,
      headers: [],
    };

    const users = { ...feed, id: "fd_users", kind: "user" };
    const big = { ...feed, id: "fd_big" };
    const ipsOf = (from, count) =>
      Array.from({ length: count }, (_, i) => `198.18.0.${from + i}`);

    test("only saved feeds run", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      serve("9.9.9.8");
      expect(await runFeed(siteKey, feed, { force: true })).toEqual({
        skipped: true,
      });
      expect(await entryState("ip:9.9.9.8")).toEqual({});
      await feeds.saveFeeds(siteKey, [feed, users, big]);
    });

    test("the fetcher refuses private addresses unless allowed", async () => {
      await saveServerSettings({ webhookAllowPrivate: false });
      serve("9.9.9.9");
      const { status } = await runFeed(siteKey, feed, { force: true });
      expect(status.ok).toBe(false);
      expect(status.error).toContain("private or local");
      expect(await entryState("ip:9.9.9.9")).toEqual({});
    });

    test("adds, removes and leaves other entries alone", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      await applyBlocks(siteKey, {
        action: "block",
        targets: [{ kind: "ip", value: "3.3.3.3" }],
        by: "dashboard",
      });

      serve("1.1.1.1\n2.2.2.2\n");
      let { status } = await runFeed(siteKey, feed, { force: true });
      expect(status).toMatchObject({ ok: true, added: 2, removed: 0 });
      const first = await entryState("ip:1.1.1.1", "ip:2.2.2.2");
      expect(first["ip:1.1.1.1"]).toMatchObject({
        action: "block",
        by: "feed:fd_test1",
      });

      serve("2.2.2.2\n3.3.3.3\n");
      ({ status } = await runFeed(siteKey, feed, { force: true }));
      expect(status).toMatchObject({ added: 0, removed: 1, skipped: 1 });
      const second = await entryState("ip:1.1.1.1", "ip:3.3.3.3");
      expect(second["ip:1.1.1.1"]).toBeUndefined();
      expect(second["ip:3.3.3.3"].by).toBe("dashboard");

      serve("");
      ({ status } = await runFeed(siteKey, feed, { force: true }));
      expect(status).toMatchObject({ removed: 1, total: 0 });
      const third = await entryState("ip:2.2.2.2", "ip:3.3.3.3");
      expect(third["ip:2.2.2.2"]).toBeUndefined();
      expect(third["ip:3.3.3.3"].by).toBe("dashboard");
    });

    test("sends If-None-Match and treats 304 as unchanged", async () => {
      serve("4.4.4.4", { etag: '"v1"' });
      let { status } = await runFeed(siteKey, feed, { force: true });
      expect(status.added).toBe(1);
      ({ status } = await runFeed(siteKey, feed, { force: true }));
      expect(lastIfNoneMatch).toBe('"v1"');
      expect(status).toMatchObject({ ok: true, status: 304, unchanged: true });
      expect((await entryState("ip:4.4.4.4"))["ip:4.4.4.4"]).toBeDefined();
    });

    test("a feed over 5 MB fails and keeps its entries", async () => {
      serve(`4.4.4.4\n${"#".repeat(5 * 1024 * 1024)}`);
      const { status } = await runFeed(siteKey, feed, { force: true });
      expect(status.ok).toBe(false);
      expect(status.error).toContain("5 MB");
      expect((await entryState("ip:4.4.4.4"))["ip:4.4.4.4"]).toBeDefined();
    });

    test("redirects and HTTP errors fail without changes", async () => {
      serve("", { location: "http://127.0.0.1:1/elsewhere" });
      let { status } = await runFeed(siteKey, feed, { force: true });
      expect(status.error).toContain("redirected");
      serve("", { status: 500 });
      ({ status } = await runFeed(siteKey, feed, { force: true }));
      expect(status).toMatchObject({ ok: false, status: 500 });
      expect((await entryState("ip:4.4.4.4"))["ip:4.4.4.4"]).toBeDefined();
    });

    test("an entry someone unblocked comes back on the next run", async () => {
      serve("7.7.7.1\n7.7.7.2\n", { etag: '"back"' });
      let { status } = await runFeed(siteKey, big, { force: true });
      expect(status.added).toBe(2);
      await applyBlocks(siteKey, {
        action: "unblock",
        targets: [{ kind: "ip", value: "7.7.7.1" }],
      });
      expect(await entryState("ip:7.7.7.1")).toEqual({});
      ({ status } = await runFeed(siteKey, big, { force: true }));
      expect(status).toMatchObject({ status: 304, added: 1, removed: 0 });
      expect((await entryState("ip:7.7.7.1"))["ip:7.7.7.1"].by).toBe(
        "feed:fd_big",
      );
      await applyBlocks(siteKey, {
        action: "unblock",
        targets: [{ kind: "ip", value: "7.7.7.2" }],
      });
      serve("7.7.7.1\n7.7.7.2\n");
      ({ status } = await runFeed(siteKey, big, { force: true }));
      expect(status).toMatchObject({ status: 200, added: 1, removed: 0 });
      expect((await entryState("ip:7.7.7.2"))["ip:7.7.7.2"]).toBeDefined();
    });

    test("a run that would drop most of a feed's entries fails and keeps them", async () => {
      const all = ipsOf(1, 40);
      serve(all.join("\n"));
      let { status } = await runFeed(siteKey, big, { force: true });
      expect(status).toMatchObject({ ok: true, total: 40 });
      for (const body of ["", "<html><body>502 Bad Gateway</body></html>"]) {
        serve(body);
        ({ status } = await runFeed(siteKey, big, { force: true }));
        expect(status.ok).toBe(false);
        expect(status.error).toContain("kept them");
        expect(status.removed).toBe(0);
      }
      expect(
        Object.keys(await entryState(...all.map((v) => `ip:${v}`))),
      ).toHaveLength(40);
      serve(ipsOf(1, 25).join("\n"));
      ({ status } = await runFeed(siteKey, big, { force: true }));
      expect(status).toMatchObject({ ok: true, removed: 15 });
      serve(ipsOf(1, 5).join("\n"));
      ({ status } = await runFeed(siteKey, big, { force: true, shrink: true }));
      expect(status).toMatchObject({ ok: true, removed: 20, total: 5 });
      serve("");
      await runFeed(siteKey, big, { force: true });
    });

    test("a bad IPv6 range in a feed is skipped and the rest applies", async () => {
      const ranges = { ...feed, id: "fd_ranges", kind: "cidr" };
      await feeds.saveFeeds(siteKey, [feed, users, big, ranges]);
      serve("1:2:3:4:5:6:7:8::9/64\n2001:0DB8:00bb::/48\n");
      const { status } = await runFeed(siteKey, ranges, { force: true });
      expect(status).toMatchObject({ ok: true, added: 1, skipped: 1 });
      expect(
        (await entryState("cidr:2001:db8:bb::/48"))["cidr:2001:db8:bb::/48"],
      ).toBeDefined();
      serve("");
      await runFeed(siteKey, ranges, { force: true });
      await feeds.saveFeeds(siteKey, [feed, users, big]);
    });

    test("user feeds hash site user ids", async () => {
      serve("user_1\n0123456789abcdef\n");
      const { status } = await runFeed(siteKey, users, { force: true });
      expect(status).toMatchObject({ ok: true, added: 2 });
      const { blockedEntries } = await import("../src/account/blocking.js");
      const rows = (await blockedEntries(siteKey, { kind: "user" })).rows;
      expect(rows.filter((r) => r.by === "feed:fd_users")).toHaveLength(2);
      expect(rows.some((r) => r.value === "0123456789abcdef")).toBe(false);
      serve("");
      expect(
        (await runFeed(siteKey, users, { force: true })).status.removed,
      ).toBe(2);
    });

    test("one run at a time and only when due", async () => {
      await db.set(`feed:${siteKey}:${feed.id}:lock`, "other");
      expect(await runFeed(siteKey, feed, { force: true })).toEqual({
        busy: true,
      });
      await db.del(`feed:${siteKey}:${feed.id}:lock`);
      serve("4.4.4.4");
      expect(await runFeed(siteKey, feed)).toEqual({ skipped: true });
      await feeds.saveFeeds(siteKey, []);
    });
  });

  describe("routes", () => {
    test("create, list, run, edit and delete", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      serve("5.5.5.5\n6.6.6.6\n");
      const created = await call("POST", `/server/keys/${siteKey}/feeds`, {
        auth: admin,
        body: {
          name: "Route feed",
          url: feedUrl,
          format: "lines",
          kind: "ip",
          action: "challenge",
          interval: 900,
          headers: [{ name: "Authorization", value: "Bearer x" }],
        },
      });
      expect(created.status).toBe(200);
      const id = created.json.feed.id;
      expect(created.json.feed.headers).toEqual([
        { name: "Authorization", value: "" },
      ]);

      for (let i = 0; i < 50; i++) {
        if (await feeds.feedStatus(siteKey, id)) break;
        await Bun.sleep(20);
      }
      await Bun.sleep(20);
      const ran = await call(
        "POST",
        `/server/keys/${siteKey}/feeds/${id}/run`,
        {
          auth: admin,
        },
      );
      expect(ran.json.success).toBe(true);
      expect(ran.json.feed.lastRun.etag).toBeUndefined();
      const state = await entryState("ip:5.5.5.5", "ip:6.6.6.6");
      expect(state["ip:5.5.5.5"]).toMatchObject({
        action: "challenge",
        by: `feed:${id}`,
      });

      const list = await call("GET", `/server/keys/${siteKey}/feeds`, {
        auth: admin,
      });
      expect(list.json.feeds.find((f) => f.id === id).lastRun.total).toBe(2);

      const bad = await call("PUT", `/server/keys/${siteKey}/feeds/${id}`, {
        auth: admin,
        body: { url: "http://example.com:99999" },
      });
      expect(bad.status).toBe(400);

      const paused = await call("PUT", `/server/keys/${siteKey}/feeds/${id}`, {
        auth: admin,
        body: { enabled: false },
      });
      expect(paused.json.feed.enabled).toBe(false);
      expect(paused.json.feed.lastRun.total).toBe(2);

      await db.set(`feed:${siteKey}:${id}:lock`, "other");
      const busy = await call("DELETE", `/server/keys/${siteKey}/feeds/${id}`, {
        auth: admin,
      });
      expect(busy.status).toBe(409);
      const retyped = await call("PUT", `/server/keys/${siteKey}/feeds/${id}`, {
        auth: admin,
        body: { action: "block" },
      });
      expect(retyped.status).toBe(409);
      expect(await entryState("ip:5.5.5.5", "ip:6.6.6.6")).toMatchObject({
        "ip:5.5.5.5": { action: "challenge" },
        "ip:6.6.6.6": { action: "challenge" },
      });
      await db.del(`feed:${siteKey}:${id}:lock`);

      const removed = await call(
        "DELETE",
        `/server/keys/${siteKey}/feeds/${id}`,
        { auth: admin },
      );
      expect(removed.json).toEqual({ success: true, removed: 2 });
      expect(await entryState("ip:5.5.5.5", "ip:6.6.6.6")).toEqual({});
    });

    test("rejects private URLs and needs auth", async () => {
      await saveServerSettings({ webhookAllowPrivate: false });
      const r = await call("POST", `/server/keys/${siteKey}/feeds`, {
        auth: admin,
        body: {
          name: "x",
          url: "http://192.168.1.1/x",
          format: "lines",
          kind: "ip",
          action: "block",
        },
      });
      expect(r.status).toBe(400);
      expect(r.json.field).toBe("url");
      const anon = await call("GET", `/server/keys/${siteKey}/feeds`);
      expect(anon.status).toBe(401);
      const missing = await call(
        "POST",
        `/server/keys/${siteKey}/feeds/fd_nope/run`,
        { auth: admin },
      );
      expect(missing.status).toBe(404);
    });
  });

  describe("accounts", () => {
    test("erasing an account takes it off lists and out of feed records", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      const { resolveIdentity } = await import("../src/account/identity.js");
      const { eraseAccount } = await import("../src/account/privacy.js");
      const people = {
        id: "fd_people",
        secret: "whsec_test",
        name: "People",
        url: feedUrl,
        format: "lines",
        kind: "email",
        action: "block",
        interval: 300,
        enabled: true,
        headers: [],
      };
      await feeds.saveFeeds(siteKey, [people]);
      serve("gone@example.com\nstays@example.com\n");
      const { status } = await runFeed(siteKey, people, { force: true });
      expect(status.added).toBe(2);
      const owned = `feed:${siteKey}:fd_people:owned`;
      const identity = await resolveIdentity(siteKey, {
        identifier: "gone@example.com",
      });
      const short = identity.account.slice(0, 16);
      await applyBlocks(siteKey, {
        action: "unblock",
        targets: [{ kind: "user", value: short }],
      });
      await applyBlocks(siteKey, {
        action: "block",
        targets: [{ kind: "user", value: short }],
        note: "Reported by gone@example.com",
      });
      await eraseAccount(siteKey, identity);
      expect(await entryState(`account:${short}`)).toEqual({});
      expect(await db.send("SMEMBERS", [owned])).toEqual(["stays@example.com"]);
      await feeds.saveFeeds(siteKey, []);
    });

    test("a key with feeds needs a confirmed discard before it joins a project", async () => {
      const { createProject, moveKey } = await import(
        "../src/account/projects.js"
      );
      const other = (
        await call("POST", "/server/keys", {
          body: { level: "balanced", name: "Joins" },
          auth: admin,
        })
      ).json.siteKey;
      await feeds.saveFeeds(other, [
        {
          id: "fd_hidden",
          secret: "whsec_test",
          name: "Hidden",
          url: feedUrl,
          format: "lines",
          kind: "ip",
          action: "block",
          interval: 300,
          enabled: true,
          headers: [],
        },
      ]);
      await createProject(siteKey, "Feeds project");
      const refused = await moveKey(siteKey, other);
      expect(refused.status).toBe(409);
      expect(await feeds.getFeeds(other)).toHaveLength(1);
      const moved = await moveKey(siteKey, other, { discard: true });
      expect(moved.project).toBeDefined();
      expect(await feeds.getFeeds(other)).toHaveLength(0);
      expect(await db.send("SISMEMBER", ["feeds:keys", other])).toBeFalsy();
    });
  });
}
