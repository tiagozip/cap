import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { tmpdir } from "node:os";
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
  test.skip(`project lists skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `project-lists-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-project-lists-${process.pid}-${Date.now()}`;

  await (await import("../src/events/index.js")).initEvents();
  const { createApp } = await import("../src/app.js");
  const lists = await import("../src/policy/lists.js");
  const { migrateSharedLists } = await import(
    "../src/policy/list-migration.js"
  );
  const { invalidateRules, rawRules } = await import("../src/policy/rules.js");
  const { listCustomSignals, saveCustomSignals } = await import(
    "../src/account/custom-signals.js"
  );
  const { bustScope } = await import("../src/account/scope.js");
  const { db } = await import("../src/db.js");

  const app = createApp({}, { docs: false });
  let admin;
  const send = async (method, path, body, auth = admin) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(auth && { Authorization: auth }),
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const wipe = async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
    bustScope();
    invalidateRules();
  };

  const rule = (list, field = "list", name = "On the list") => ({
    id: name.toLowerCase().replaceAll(" ", "-"),
    name,
    enabled: true,
    match: "all",
    action: "flag",
    conditions: [{ field, op: "in_list", value: list }],
  });

  const makeKey = async (name) => {
    const { siteKey } = (
      await send("POST", "/server/keys", { level: "balanced", name })
    ).json;
    return siteKey;
  };

  const inProject = async (siteKey) =>
    (await send("GET", `/server/keys/${siteKey}/lists`)).json.lists.filter(
      (l) => l.id.startsWith("l_"),
    );

  beforeEach(async () => {
    await wipe();
    const { json } = await send(
      "POST",
      "/auth/login",
      { admin_key: process.env.ADMIN_KEY },
      null,
    );
    admin = `Bearer ${btoa(JSON.stringify({ token: json.session_token, hash: json.hashed_token }))}`;
  });

  afterAll(wipe);

  describe("migration of shared lists", () => {
    const shared = async (name) => {
      const id = await lists.createList({
        name,
        description: "Old",
        kind: "ip",
      });
      await lists.addItems(
        id,
        [
          { kind: "ip", value: "192.0.2.1", note: "Scraper", ttl: 3600 },
          { kind: "ip", value: "192.0.2.2" },
        ],
        "api:k1",
      );
      return id;
    };
    const age = (siteKey, created) =>
      db.hmset(`key:${siteKey}`, ["created", String(created)]);

    test("lists from before the first key join it when it's created", async () => {
      const id = await shared("Bad IPs");
      const siteKey = await makeKey("First");
      expect((await inProject(siteKey)).map((l) => l.id)).toEqual([id]);
    });

    test("a list one project uses goes to that project", async () => {
      await age(await makeKey("Old"), 1);
      const user = await makeKey("User");
      const id = await shared("Bad IPs");
      await db.set(`rules:${user}`, JSON.stringify([rule(id)]));
      await migrateSharedLists();
      expect(await lists.listProject(id)).toBe(user);
      expect(await db.smembers("lists")).toEqual([id]);
    });

    test("a list several projects use is copied, and their rules follow", async () => {
      const [a, b, c] = [
        await makeKey("A"),
        await makeKey("B"),
        await makeKey("C"),
      ];
      await age(a, 1);
      await age(b, 2);
      await age(c, 3);
      const id = await shared("Bad IPs");
      await db.set(`rules:${a}`, JSON.stringify([rule(id)]));
      await db.set(
        `rules:${b}`,
        JSON.stringify([
          {
            ...rule(id),
            conditions: [{ field: "country", op: "eq", value: "PT" }],
            unless: [{ match: "all", conditions: rule(id).conditions }],
          },
        ]),
      );
      await db.hmset(`key:${b}`, [
        "views",
        JSON.stringify([
          { id: "v", filters: { field: "list", op: "on", value: id } },
        ]),
      ]);
      await saveCustomSignals(c, [
        { id: "s", name: "S", conditions: rule(id).conditions },
      ]);
      await migrateSharedLists();

      const inB = lists.copyIdOf(id, b);
      const inC = lists.copyIdOf(id, c);
      expect((await db.smembers("lists")).sort()).toEqual(
        [id, inB, inC].sort(),
      );
      expect(await lists.listProject(id)).toBe(a);
      expect(await lists.listProject(inB)).toBe(b);
      expect(await lists.listProject(inC)).toBe(c);
      expect(await db.hgetall(`list:${inB}:items`)).toEqual(
        await db.hgetall(`list:${id}:items`),
      );
      expect(await lists.getList(inB)).toMatchObject({
        name: "Bad IPs",
        description: "Old",
        kind: "ip",
      });
      expect((await rawRules(a))[0].conditions[0].value).toBe(id);
      expect((await rawRules(b))[0].unless[0].conditions[0].value).toBe(inB);
      expect((await listCustomSignals(c))[0].conditions[0].value).toBe(inC);
      expect(await db.hget(`key:${b}`, "views")).toContain(inB);
    });

    test("an unused list goes to the oldest project", async () => {
      await age(await makeKey("New"), 9);
      const old = await makeKey("Old");
      await age(old, 1);
      const id = await shared("Nobody");
      await migrateSharedLists();
      expect(await lists.listProject(id)).toBe(old);
    });

    test("running it again after a crash halfway ends the same", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      const c = await makeKey("C");
      await age(a, 1);
      await age(b, 2);
      await age(c, 3);
      const id = await shared("Bad IPs");
      for (const sk of [a, b, c])
        await db.set(`rules:${sk}`, JSON.stringify([rule(id)]));
      const inB = lists.copyIdOf(id, b);
      const inC = lists.copyIdOf(id, c);
      await lists.copyList(id, b, inB);
      await db.set(`rules:${b}`, JSON.stringify([rule(inB)]));
      await db.send("HSET", [`list:${inC}:items`, "ip:192.0.2.1", "{}"]);
      await migrateSharedLists();
      const after = await db.hgetall(`list:${inC}:items`);
      expect(after).toEqual(await db.hgetall(`list:${id}:items`));
      expect(await lists.listProject(id)).toBe(a);
      expect((await db.smembers("lists")).sort()).toEqual(
        [id, inB, inC].sort(),
      );
      expect((await rawRules(b))[0].conditions[0].value).toBe(inB);
      expect((await rawRules(c))[0].conditions[0].value).toBe(inC);
      await lists.removeItems(inC, [{ kind: "ip", value: "192.0.2.2" }]);
      await migrateSharedLists();
      expect((await lists.getList(inC)).items).toHaveLength(1);
    });

    test("keys of one project share the list instead of copying it", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      await send("POST", `/server/projects/${a}/keys`, { siteKey: b });
      const id = await shared("Bad IPs");
      for (const sk of [a, b])
        await db.set(`rules:${sk}`, JSON.stringify([rule(id)]));
      await migrateSharedLists();
      expect(await db.smembers("lists")).toEqual([id]);
      expect(await lists.listProject(id)).toBe(a);
    });

    const failing = async (method, bad, run) => {
      const real = RedisClient.prototype[method];
      RedisClient.prototype[method] = function (...args) {
        if (bad(...args)) return Promise.reject(new Error("Valkey is slow"));
        return real.apply(this, args);
      };
      try {
        return await run();
      } finally {
        RedisClient.prototype[method] = real;
      }
    };

    test("a failed read never hands a list to the wrong project", async () => {
      const old = await makeKey("Old");
      const user = await makeKey("User");
      await age(old, 1);
      await age(user, 2);
      const id = await shared("Bad IPs");
      await db.set(`rules:${user}`, JSON.stringify([rule(id)]));
      await failing(
        "get",
        (key) => String(key).endsWith(`rules:${user}`),
        () => migrateSharedLists().catch(() => {}),
      );
      expect(await lists.listProject(id)).toBeNull();
      await migrateSharedLists();
      expect(await lists.listProject(id)).toBe(user);
    });

    test("one list that fails doesn't hold up the others", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      await age(a, 1);
      await age(b, 2);
      const bad = await shared("Bad");
      await Bun.sleep(5);
      const good = await shared("Good");
      for (const sk of [a, b])
        await db.set(`rules:${sk}`, JSON.stringify([rule(bad)]));
      await failing(
        "send",
        (cmd, args) =>
          cmd === "HGETALL" && args[0].endsWith(`list:${bad}:items`),
        () => migrateSharedLists().catch(() => {}),
      );
      expect(await lists.listProject(bad)).toBeNull();
      expect(await lists.listProject(good)).toBe(a);
      expect((await rawRules(b))[0].conditions[0].value).toBe(bad);
    });

    test("servers that start together make one copy with its own name", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      await age(a, 1);
      await age(b, 2);
      const id = await shared("Bad IPs");
      for (const sk of [a, b])
        await db.set(`rules:${sk}`, JSON.stringify([rule(id)]));
      await Promise.all([
        migrateSharedLists(),
        migrateSharedLists(),
        Bun.sleep(2).then(migrateSharedLists),
      ]);
      const copy = lists.copyIdOf(id, b);
      expect((await db.smembers("lists")).sort()).toEqual([id, copy].sort());
      expect(await lists.getList(copy)).toMatchObject({
        name: "Bad IPs",
        project: b,
      });
      expect((await lists.getList(copy)).items).toHaveLength(2);
      expect((await rawRules(b))[0].conditions[0].value).toBe(copy);
    });

    test("a copy another server just finished isn't renamed or emptied", async () => {
      await makeKey("A");
      const b = await makeKey("B");
      const id = await shared("Bad IPs");
      const to = lists.copyIdOf(id, b);
      await lists.copyList(id, b, to);
      const real = RedisClient.prototype.exists;
      let early = true;
      RedisClient.prototype.exists = function (key) {
        if (!early || !String(key).endsWith(`list:${to}`))
          return real.call(this, key);
        early = false;
        return Promise.resolve(false);
      };
      await lists.copyList(id, b, to);
      RedisClient.prototype.exists = real;
      expect(early).toBe(false);
      expect((await lists.getList(to)).name).toBe("Bad IPs");
      expect((await lists.getList(to)).items).toHaveLength(2);
    });

    test("a large list keeps every entry, note and expiry", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      await age(a, 1);
      await age(b, 2);
      const id = await shared("Big");
      const items = Array.from({ length: 25_000 }, (_, i) => ({
        kind: "ip",
        value: `10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`,
        ...(i % 2 && { ttl: 600, note: `n${i}` }),
      }));
      for (let i = 0; i < items.length; i += 5_000)
        await lists.addItems(id, items.slice(i, i + 5_000));
      await db.send("HSET", [`list:${id}:items`, "ip:192.0.2.9", "0"]);
      for (const sk of [a, b])
        await db.set(`rules:${sk}`, JSON.stringify([rule(id)]));
      await migrateSharedLists();
      const copy = await db.hgetall(`list:${lists.copyIdOf(id, b)}:items`);
      expect(Object.keys(copy)).toHaveLength(25_003);
      expect(copy).toEqual(await db.hgetall(`list:${id}:items`));
    });

    test("an old revision can still be restored after the copy", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      await age(a, 1);
      await age(b, 2);
      const id = await shared("Bad IPs");
      const off = { ...rule(id), enabled: false };
      await db.set(`rules:${a}`, JSON.stringify([rule(id)]));
      await db.set(`rules:${b}`, JSON.stringify([off]));
      await db.set(`rulerev:${b}:n`, "1");
      await db.send("LPUSH", [
        `rulerev:${b}`,
        JSON.stringify({
          n: 1,
          at: 1,
          by: null,
          rules: [rule(id)],
          changes: { added: ["On the list"], removed: [], changed: [] },
        }),
      ]);
      await migrateSharedLists();
      const copy = lists.copyIdOf(id, b);
      expect((await rawRules(b))[0]).toMatchObject({
        enabled: false,
        conditions: [{ value: copy }],
      });
      const back = await send(
        "POST",
        `/server/keys/${b}/rules/revisions/1/restore`,
      );
      expect(back.status).toBe(200);
      expect((await rawRules(b))[0]).toMatchObject({
        enabled: true,
        conditions: [{ value: copy }],
      });
    });

    test("the disposable email list stays with the server", async () => {
      await makeKey("A");
      const id = lists.DISPOSABLE_LIST_ID;
      await lists.createList({ id, name: "Disposable email domains" });
      await db.hmset(`list:${id}`, ["source", "disposable"]);
      await migrateSharedLists();
      expect(await lists.listProject(id)).toBeNull();
    });
  });

  describe("lists in projects", () => {
    test("a new list needs a project when there are several", async () => {
      expect((await send("POST", "/server/lists", { name: "X" })).status).toBe(
        400,
      );
      const a = await makeKey("A");
      const only = await send("POST", "/server/lists", { name: "X" });
      expect(only.status).toBe(200);
      const b = await makeKey("B");
      const unclear = await send("POST", "/server/lists", { name: "Y" });
      expect(unclear.status).toBe(400);
      expect(unclear.json.error).toContain("Send project");
      const named = { name: "x", project: b };
      expect((await send("POST", "/server/lists", named)).status).toBe(200);
      expect((await send("POST", "/server/lists", named)).status).toBe(409);
      expect(
        (await send("POST", "/server/lists", { name: "Z", project: "nope" }))
          .status,
      ).toBe(404);
      const all = (await send("GET", "/server/lists")).json;
      expect(all.find((l) => l.name === "X").project).toBe(a);
      expect(all.find((l) => l.name === "x").project).toBe(b);
      expect((await inProject(a)).map((l) => l.name)).toEqual(["X"]);
    });

    test("rules, signals and pages only take the project's own lists", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      const { id } = (
        await send("POST", "/server/lists", { name: "Theirs", project: b })
      ).json;
      await send("PATCH", `/server/projects/${a}`, {
        account: { enabled: true },
      });
      const saved = await send("PUT", `/server/keys/${a}/rules`, {
        rules: [rule(id)],
      });
      expect(saved.status).toBe(400);
      expect(saved.json.error).toContain("isn't in this key's project");
      expect(
        (
          await send("POST", `/server/keys/${a}/custom-signals`, {
            name: "S",
            conditions: rule(id, "account_list").conditions,
          })
        ).status,
      ).toBe(400);
      expect((await send("GET", `/server/keys/${a}/lists/${id}`)).status).toBe(
        404,
      );
      expect(
        (await send("PUT", `/server/keys/${b}/rules`, { rules: [rule(id)] }))
          .status,
      ).toBe(200);
    });

    test("a scoped API key only reaches its own project's lists", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      const make = async (project) =>
        (await send("POST", "/server/lists", { name: "L", project })).json.id;
      const mine = await make(a);
      const theirs = await make(b);
      const { apiKey } = (
        await send("POST", "/server/settings/apikeys", {
          name: "a",
          siteKeys: [a],
        })
      ).json;
      const as = (method, path, body) =>
        send(method, `/server/lists${path}`, body, `Bot ${apiKey}`);
      expect((await as("GET", "")).json.map((l) => l.id)).toEqual([mine]);
      expect((await as("GET", `?project=${a}`)).json.map((l) => l.id)).toEqual([
        mine,
      ]);
      expect((await as("GET", `?project=${b}`)).status).toBe(403);
      expect(
        (await send("GET", `/server/lists?project=${b}`)).json.map((l) => l.id),
      ).toEqual([theirs]);
      const items = [{ kind: "ip", value: "192.0.2.1" }];
      expect((await as("POST", `/${mine}/items`, { items })).status).toBe(200);
      for (const [method, path, body] of [
        ["GET", `/${theirs}`],
        ["GET", `/${theirs}/hits`],
        ["PUT", `/${theirs}`, { name: "Mine now" }],
        ["POST", `/${theirs}/items`, { items }],
        ["PATCH", `/${theirs}/items`, { items }],
        ["DELETE", `/${theirs}/items`, { items }],
        ["DELETE", `/${theirs}`],
        ["POST", "", { name: "New", project: b }],
        ["POST", "/disposable"],
      ])
        expect([method, path, (await as(method, path, body)).status]).toEqual([
          method,
          path,
          403,
        ]);
      const made = await as("POST", "", { name: "New" });
      expect(await lists.listProject(made.json.id)).toBe(a);
    });
  });

  test("counts on saved views don't tell a partly scoped key about lists", async () => {
    const a = await makeKey("A");
    const b = await makeKey("B");
    await send("POST", `/server/projects/${a}/keys`, { siteKey: b });
    const { id } = (
      await send("POST", "/server/lists", { name: "L", project: a })
    ).json;
    const views = [
      {
        id: "v",
        name: "V",
        filters: { field: "list", op: "noton", value: id },
        range: "7d",
      },
    ];
    await send("PUT", `/server/keys/${b}/explore/views`, { views });
    const count = async (auth) =>
      (
        await send(
          "GET",
          `/server/keys/${b}/explore/views?counts=true`,
          undefined,
          auth,
        )
      ).json.views[0].count;
    const { apiKey } = (
      await send("POST", "/server/settings/apikeys", {
        name: "b",
        siteKeys: [b],
      })
    ).json;
    expect(await count()).toBe(0);
    expect(await count(`Bot ${apiKey}`)).toBeNull();
  });

  test("no route shows or changes another project's lists and rules", async () => {
    const a = await makeKey("A");
    const mate = await makeKey("Mate");
    const b = await makeKey("B");
    await send("POST", `/server/projects/${a}/keys`, { siteKey: mate });
    const hide = async (project) => {
      const { id } = (
        await send("POST", "/server/lists", {
          name: "Hidden list",
          project,
          items: [{ kind: "ip", value: "192.0.2.77", note: "Hidden note" }],
        })
      ).json;
      const saved = await send("PUT", `/server/keys/${project}/rules`, {
        rules: [rule(id, "list", "Hidden rule")],
      });
      expect(saved.status).toBe(200);
      return id;
    };
    const ids = { [a]: await hide(a), [b]: await hide(b) };
    const keyFor = async (body) =>
      `Bot ${(await send("POST", "/server/settings/apikeys", body)).json.apiKey}`;
    const scoped = await keyFor({ name: "mate", siteKeys: [mate] });
    const readonly = await keyFor({ name: "reads", readonly: true });
    const before = await Promise.all(
      [a, b].flatMap((sk) => [rawRules(sk), lists.getList(ids[sk])]),
    );
    const { readPosts } = await import("../src/guards.js");
    const shown = [];
    const wrote = [];
    const visible = new Set();
    const quiet = ["log", "warn", "error", "info", "debug", "dir"].map(
      (level) => spyOn(console, level).mockImplementation(() => {}),
    );
    for (const { method, path } of app.routes) {
      if (!path.startsWith("/server/") || path === "/server/live") continue;
      for (const target of [a, b, mate]) {
        const id = ids[target] ?? ids[a];
        const url = path
          .replace(":siteKey", target)
          .replace(":pid", target === mate ? a : target)
          .replace(":sk", target)
          .replace(":revision", "1")
          .replace(/:\w+/g, id);
        await db.send(
          "DEL",
          await db.send("KEYS", ["rl:*"]).then((k) => [...k, "rl:none"]),
        );
        if (method === "GET") {
          const all = await send(method, url);
          if (JSON.stringify(all.json)?.includes("Hidden")) visible.add(path);
          const { status, json } = await send(method, url, undefined, scoped);
          if (status === 200 && JSON.stringify(json).includes("Hidden"))
            shown.push(`${path} on ${target === mate ? "mate" : "other"}`);
          continue;
        }
        const body = { rules: [], name: "x", items: [] };
        for (const auth of [scoped, readonly]) {
          if (target === mate && auth === scoped) continue;
          const { status } = await send(method, url, body, auth);
          if (status < 400 && !readPosts.has(path))
            wrote.push(`${method} ${path}`);
        }
      }
    }
    for (const spy of quiet) spy.mockRestore();
    expect([...visible]).toContain("/server/lists/:id");
    expect([...visible]).toContain("/server/keys/:siteKey/rules");
    expect([...visible]).toContain("/server/keys/:siteKey/rules/revisions");
    expect(shown).toEqual([]);
    expect(wrote).toEqual([]);
    expect(
      await Promise.all(
        [a, b].flatMap((sk) => [rawRules(sk), lists.getList(ids[sk])]),
      ),
    ).toEqual(before);
  }, 60_000);

  describe("moving keys", () => {
    const listIn = async (project, name = "Bad IPs") =>
      (
        await send("POST", "/server/lists", {
          name,
          project,
          items: [{ kind: "ip", value: "192.0.2.1" }],
        })
      ).json.id;

    test("a project's only key takes its lists along", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      const id = await listIn(a);
      const taken = await listIn(b);
      await send("PUT", `/server/keys/${a}/rules`, { rules: [rule(id)] });
      const moved = await send("POST", `/server/projects/${b}/keys`, {
        siteKey: a,
      });
      expect(moved.status).toBe(200);
      expect((await inProject(b)).map((l) => [l.id, l.name]).sort()).toEqual(
        [
          [id, "Bad IPs 2"],
          [taken, "Bad IPs"],
        ].sort(),
      );
      expect((await rawRules(a))[0].conditions[0].value).toBe(id);
    });

    test("one of several keys leaves with copies of what its rules check", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      const c = await makeKey("C");
      await send("POST", `/server/projects/${a}/keys`, { siteKey: b });
      const used = await listIn(a);
      const unused = await listIn(a, "Other");
      await send("PUT", `/server/keys/${b}/rules`, { rules: [rule(used)] });

      await send("DELETE", `/server/projects/${a}/keys/${b}`);
      const [copy, ...rest] = await inProject(b);
      expect(rest).toEqual([]);
      expect(copy.name).toBe("Bad IPs");
      expect(copy.count).toBe(1);
      expect(copy.id).not.toBe(used);
      expect((await rawRules(b))[0].conditions[0].value).toBe(copy.id);
      expect((await inProject(a)).map((l) => l.id).sort()).toEqual(
        [used, unused].sort(),
      );

      await send("POST", `/server/projects/${a}/keys`, { siteKey: b });
      await send("POST", `/server/projects/${c}/keys`, { siteKey: b });
      const [there] = await inProject(c);
      expect((await rawRules(b))[0].conditions[0].value).toBe(there.id);
    });

    test("a key that leaves keeps its saved views and rule history working", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      await send("POST", `/server/projects/${a}/keys`, { siteKey: b });
      const used = await listIn(a);
      const viewed = await listIn(a, "Viewed");
      await send("PUT", `/server/keys/${b}/rules`, { rules: [rule(used)] });
      await db.hmset(`key:${b}`, [
        "views",
        JSON.stringify([
          { id: "v", filters: { field: "list", op: "on", value: viewed } },
        ]),
      ]);
      const [{ n }] = (await send("GET", `/server/keys/${b}/rules/revisions`))
        .json.revisions;
      await send("DELETE", `/server/projects/${a}/keys/${b}`);
      const mine = new Map((await inProject(b)).map((l) => [l.name, l.id]));
      expect([...mine.keys()].sort()).toEqual(["Bad IPs", "Viewed"]);
      expect(await db.hget(`key:${b}`, "views")).toContain(mine.get("Viewed"));
      await send("PUT", `/server/keys/${b}/rules`, { rules: [] });
      const back = await send(
        "POST",
        `/server/keys/${b}/rules/revisions/${n}/restore`,
      );
      expect(back.status).toBe(200);
      expect((await rawRules(b))[0].conditions[0].value).toBe(
        mine.get("Bad IPs"),
      );
    });

    test("a rule can be restored after its list was copied twice", async () => {
      const [a, b, c] = [
        await makeKey("A"),
        await makeKey("B"),
        await makeKey("C"),
      ];
      await send("POST", `/server/projects/${a}/keys`, { siteKey: b });
      await send("PUT", `/server/keys/${b}/rules`, {
        rules: [rule(await listIn(a))],
      });
      const moves = [
        ["DELETE", `/server/projects/${a}/keys/${b}`],
        ["POST", `/server/projects/${a}/keys`, { siteKey: b }],
        ["DELETE", `/server/projects/${a}/keys/${b}`],
        ["POST", `/server/projects/${a}/keys`, { siteKey: b }],
        ["POST", `/server/projects/${c}/keys`, { siteKey: b }],
      ];
      for (const move of moves) expect((await send(...move)).status).toBe(200);
      const here = (await inProject(c)).map((l) => l.id);
      const { revisions } = (
        await send("GET", `/server/keys/${b}/rules/revisions`)
      ).json;
      for (const { n, count } of revisions.filter((r) => r.count)) {
        const back = await send(
          "POST",
          `/server/keys/${b}/rules/revisions/${n}/restore`,
        );
        expect(back.status).toBe(200);
        expect(count).toBe(1);
        expect(here).toContain((await rawRules(b))[0].conditions[0].value);
      }
    });

    test("a list isn't deleted when its rules can't be read", async () => {
      const a = await makeKey("A");
      const id = await listIn(a);
      await db.set(
        `rules:${a}`,
        JSON.stringify([
          {
            ...rule(id),
            conditions: [
              ...rule(id).conditions,
              { field: "country", op: "eq", value: "PT" },
            ],
          },
        ]),
      );
      invalidateRules();
      const real = RedisClient.prototype.get;
      RedisClient.prototype.get = function (key) {
        return String(key).endsWith(`rules:${a}`)
          ? Promise.reject(new Error("Valkey is slow"))
          : real.call(this, key);
      };
      const res = await send("DELETE", `/server/lists/${id}`);
      RedisClient.prototype.get = real;
      expect(res.status).toBe(500);
      expect(await db.exists(`list:${id}:items`)).toBe(true);
    });

    test("deleting a project deletes its lists, and only its lists", async () => {
      const a = await makeKey("A");
      const b = await makeKey("B");
      const gone = await listIn(a);
      const kept = await listIn(b);
      await send("DELETE", `/server/projects/${a}`);
      expect(await db.exists(`list:${gone}`)).toBe(false);
      expect(await db.exists(`list:${gone}:items`)).toBe(false);
      expect(await lists.listProject(kept)).toBe(b);
    });

    test("a project keeps its lists while it has no key", async () => {
      const a = await makeKey("A");
      await send("PATCH", `/server/projects/${a}`, { name: "Shop" });
      const id = await listIn(a);
      const { project } = (await send("DELETE", `/server/keys/${a}`)).json;
      expect(project).toStartWith("p_");
      expect(await lists.listProject(id)).toBe(project);
      const { siteKey } = (
        await send("POST", "/server/keys", {
          level: "balanced",
          name: "New",
          project,
        })
      ).json;
      expect((await inProject(siteKey)).map((l) => l.id)).toEqual([id]);
    });
  });
}
