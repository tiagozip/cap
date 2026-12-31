import { afterAll, beforeEach, describe, expect, test } from "bun:test";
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
  test.skip(`rule scopes skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `rule-scopes-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-rule-scopes-${process.pid}-${Date.now()}`;

  await (await import("../src/events/index.js")).initEvents();
  const { auditHook } = await import("../src/audit.js");
  const { auditRoutes } = await import("../src/audit-routes.js");
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { projectRoutes } = await import("../src/project-routes.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { ensureAccountListRule } = await import("../src/policy/rules.js");
  const { coversKey, getWebhooks } = await import("../src/policy/webhooks.js");
  const { db } = await import("#db");

  const app = new Elysia()
    .use(auditHook)
    .use(auth)
    .use(server)
    .use(projectRoutes)
    .use(policyRoutes)
    .use(auditRoutes);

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
        body: body && JSON.stringify(body),
      }),
    );
    const out = {
      status: res.status,
      json: await res.json().catch(() => null),
    };
    await Bun.sleep(15);
    return out;
  };

  const made = [];
  const newKey = async (name, project) => {
    const { json } = await call("POST", "/keys", {
      level: "balanced",
      name,
      ...(project && { project }),
    });
    made.push(json.siteKey);
    return json.siteKey;
  };
  afterAll(async () => {
    for (const sk of made.toReversed()) await call("DELETE", `/keys/${sk}`);
  });

  const country = (name, value = "FR") => ({
    name,
    action: "flag",
    conditions: [{ field: "country", op: "eq", value }],
  });
  const failures = (name, value = 5) => ({
    name,
    action: "block",
    conditions: [{ field: "account_failures_1h", op: "gt", value }],
  });
  const put = (sk, rules, extra) =>
    call("PUT", `/keys/${sk}/rules`, { rules, ...extra });
  const rulesOf = async (sk) => (await call("GET", `/keys/${sk}/rules`)).json;
  const names = async (sk) => (await rulesOf(sk)).map((r) => r.name).toSorted();
  const history = async (sk, scope) =>
    (
      await call(
        "GET",
        `/keys/${sk}/rules/revisions${scope ? `?scope=${scope}` : ""}`,
      )
    ).json;
  const restore = (sk, n, scope) =>
    call(
      "POST",
      `/keys/${sk}/rules/revisions/${n}/restore${scope ? `?scope=${scope}` : ""}`,
    );
  const log = async (path) =>
    (await call("GET", `${path}/audit?kind=rules`)).json.entries;

  let owner;
  let sibling;
  beforeEach(async () => {
    owner = await newKey("Web");
    sibling = await newKey("App", owner);
    await put(owner, [country("Web only"), failures("Failures")]);
    await put(sibling, [country("App only")]);
  });

  describe("saving rules", () => {
    test("reads say which rules belong to the project", async () => {
      for (const sk of [owner, sibling]) {
        const scopes = (await rulesOf(sk)).map((r) => [r.scope, r.stage]);
        expect(scopes.toSorted()).toEqual([
          ["key", "challenge"],
          ["project", "account"],
        ]);
      }
      const read = await rulesOf(sibling);
      const { json } = await put(
        sibling,
        read.map((r) => ({ ...r, scope: "key" })),
      );
      expect(json.rules).toEqual(read);
      const stored = JSON.parse(await db.get(`rules:${sibling}`));
      expect(stored).toHaveLength(1);
      expect(stored[0]).not.toHaveProperty("scope");
      expect(stored[0]).not.toHaveProperty("stage");
    });

    test("a list without account rules keeps the project's", async () => {
      for (const sk of [owner, sibling]) {
        const { json } = await put(sk, [country("New")]);
        expect(json.keptAccountRules).toBe(1);
        expect(json.projectRevision).toBeUndefined();
        expect(json.rules.map((r) => r.name).toSorted()).toEqual([
          "Failures",
          "New",
        ]);
        expect(await names(sk)).toEqual(["Failures", "New"]);
      }
      const { json } = await put(owner, [failures("Failures")]);
      expect(json.keptAccountRules).toBeUndefined();
      expect(await names(owner)).toEqual(["Failures"]);
    });

    test("clearAccountRules deletes them for every key", async () => {
      const { json } = await put(sibling, [country("App only")], {
        clearAccountRules: true,
      });
      expect(json.keptAccountRules).toBeUndefined();
      expect(json.projectRevision).toBeGreaterThan(0);
      expect(await names(owner)).toEqual(["Web only"]);
      expect(await names(sibling)).toEqual(["App only"]);
    });

    test("a new rule can't take the ID of a kept account rule", async () => {
      const shared = (await rulesOf(owner)).find((r) => r.scope === "project");
      const { json } = await put(sibling, [
        { ...country("Failures"), id: shared.id },
      ]);
      const ids = json.rules.map((r) => r.id);
      expect(new Set(ids).size).toBe(2);
      expect((await rulesOf(owner)).map((r) => r.id)).toContain(shared.id);
    });

    test("a stale client keeps what it didn't touch and can't overwrite", async () => {
      const base = await rulesOf(sibling);
      const own = base.filter((r) => r.scope === "key");
      const shared = base.filter((r) => r.scope === "project");
      await put(owner, [country("Web only"), failures("Failures", 9)]);

      const request = await put(
        sibling,
        [...own, country("Another", "PT"), ...shared],
        { base },
      );
      expect(request.status).toBe(200);
      const limit = (await rulesOf(owner)).find((r) => r.scope === "project");
      expect(limit.conditions[0].value).toBe(9);

      const account = await put(
        sibling,
        [...own, { ...shared[0], action: "flag" }],
        { base },
      );
      expect(account.status).toBe(409);
      expect(account.json.conflict).toBe("project");
      expect(await names(sibling)).toEqual(["Another", "App only", "Failures"]);

      const fresh = await rulesOf(sibling);
      const again = await put(
        sibling,
        fresh.map((r) =>
          r.scope === "project" ? { ...r, action: "flag" } : r,
        ),
        { base: fresh },
      );
      expect(again.status).toBe(200);
    });
  });

  describe("rule ids", () => {
    const own = async (sk) =>
      (await rulesOf(sk)).filter((r) => r.scope === "key");

    test("new rules get a random id that stays through edits and renames", async () => {
      const sk = await newKey("Ids");
      await put(sk, [country("Flag France")]);
      const [made] = await own(sk);
      expect(made.id).toMatch(/^r_[0-9a-f]{12}$/);
      await put(sk, [{ ...made, name: "Flag Paris" }]);
      const [renamed] = await own(sk);
      expect(renamed).toMatchObject({ id: made.id, name: "Flag Paris" });
    });

    test("ids saved by older versions stay", async () => {
      const sk = await newKey("Old ids");
      await put(sk, [{ ...country("Flag France"), id: "flag-france" }]);
      await put(sk, [{ ...country("Flag France", "PT"), id: "flag-france" }]);
      expect((await own(sk)).map((r) => r.id)).toEqual(["flag-france"]);
    });

    test("sending the same rules without ids keeps their ids", async () => {
      const sk = await newKey("No ids");
      const rules = [country("One"), country("Two"), country("Two", "PT")];
      await put(sk, rules);
      const before = (await own(sk)).map((r) => r.id);
      expect(new Set(before).size).toBe(3);
      await put(sk, rules);
      expect((await own(sk)).map((r) => r.id)).toEqual(before);
    });

    test("a deleted rule's id isn't used again", async () => {
      const sk = await newKey("Deleted ids");
      await put(sk, [country("One")]);
      const [{ id }] = await own(sk);
      await put(sk, []);
      await put(sk, [country("One")]);
      expect((await own(sk))[0].id).not.toBe(id);
    });

    test("a copy without an id doesn't take the original's", async () => {
      const sk = await newKey("Copies");
      await put(sk, [country("One")]);
      const [original] = await own(sk);
      await put(sk, [country("One", "PT"), original]);
      const after = await own(sk);
      expect(after).toHaveLength(2);
      expect(after.find((r) => r.id === original.id).conditions).toEqual(
        original.conditions,
      );
    });
  });

  describe("saves at the same moment", () => {
    const edits = (value) => [country("Web only", value), failures("Failures")];

    test("only one of several saves from the same base goes through", async () => {
      for (const sk of [owner, sibling]) {
        const base = await rulesOf(sk);
        const values = ["PT", "ES", "IT", "DE", "NL"];
        const done = await Promise.all(
          values.map((v) => put(sk, edits(v), { base })),
        );
        expect(done.map((d) => d.status).toSorted()).toEqual([
          200, 409, 409, 409, 409,
        ]);
        const won = values[done.findIndex((d) => d.status === 200)];
        const own = (await rulesOf(sk)).find((r) => r.scope === "key");
        expect(own.conditions[0].value).toBe(won);
      }
    });

    test("a conflict in one scope leaves the other one unsaved too", async () => {
      const base = await rulesOf(sibling);
      const done = await Promise.all(
        [7, 8, 9].map((n) =>
          put(sibling, [country(`App ${n}`), failures("Failures", n)], {
            base,
          }),
        ),
      );
      expect(done.filter((d) => d.status === 200)).toHaveLength(1);
      const n = 7 + done.findIndex((d) => d.status === 200);
      const live = await rulesOf(sibling);
      expect(live.find((r) => r.scope === "key").name).toBe(`App ${n}`);
      const account = live.find((r) => r.scope === "project");
      expect(account.conditions[0].value).toBe(n);
    });

    test("the owner's own rules survive an account rule save from a sibling", async () => {
      for (let i = 0; i < 5; i++) {
        await Promise.all([
          put(owner, [country(`Web ${i}`)]),
          put(sibling, [country("App only"), failures("Failures", 10 + i)]),
          ensureAccountListRule(owner, {
            id: "blocked",
            name: "Blocked",
            listId: `blk_${owner}`,
            action: "block",
          }),
        ]);
        const live = await rulesOf(owner);
        expect(live.map((r) => r.name)).toContain(`Web ${i}`);
        const limit = live.find((r) => r.name === "Failures");
        expect(limit.conditions[0].value).toBe(10 + i);
      }
    });
  });

  describe("limits", () => {
    const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));

    test("request and account rules each have their own limit", async () => {
      await put(
        owner,
        many(800, (i) => failures(`Account ${i}`, i)),
      );
      const own = many(800, (i) => country(`Own ${i}`));
      const shared = (await rulesOf(sibling)).filter(
        (r) => r.scope === "project",
      );
      const saved = await put(sibling, [...own, ...shared]);
      expect(saved.status).toBe(200);
      expect(await rulesOf(sibling)).toHaveLength(1600);
      const over = await put(sibling, [
        ...many(1001, (i) => country(`Own ${i}`)),
        ...shared,
      ]);
      expect(over.status).toBe(400);
      expect(over.json.error).toBe("At most 1000 rules per key");
      const account = await put(
        sibling,
        many(1001, (i) => failures(`Account ${i}`, i)),
      );
      expect(account.json.error).toBe("At most 1000 account rules per project");
    });

    test("so do regular expressions", async () => {
      const regex = (name, field, value) => ({
        name,
        action: "flag",
        conditions: [{ field, op: "matches", value }],
      });
      const rules = [
        ...many(80, (i) => regex(`Agent ${i}`, "ua", `bot${i}`)),
        ...many(80, (i) => ({
          ...regex(`Account ${i}`, "asn_org", `host${i}`),
          conditions: [
            { field: "account_failures_1h", op: "gt", value: 1 },
            { field: "asn_org", op: "matches", value: `host${i}` },
          ],
        })),
      ];
      expect((await put(sibling, rules)).status).toBe(200);
      const over = await put(
        sibling,
        many(101, (i) => regex(`Agent ${i}`, "ua", `bot${i}`)),
      );
      expect(over.json.error).toBe("At most 100 regular expressions per key");
    });

    test("a rule with conditions that aren't an array is refused", async () => {
      const bad = { name: "Bad", action: "flag", conditions: "ip" };
      expect((await put(owner, [bad])).status).toBe(400);
    });
  });

  describe("history", () => {
    test("an account rule edit through a sibling reaches every key's log", async () => {
      const read = await rulesOf(sibling);
      await put(
        sibling,
        read.map((r) => (r.scope === "project" ? { ...r, enabled: false } : r)),
      );
      const paths = [
        `/keys/${owner}`,
        `/keys/${sibling}`,
        `/projects/${owner}`,
      ];
      for (const path of paths) {
        const [entry] = await log(path);
        expect(entry.summary).toBe('turned off the account rule "Failures"');
        expect(entry.siteKey).toBeUndefined();
        expect(entry.project).toBe(owner);
        expect(entry.actor.type).toBe("dashboard");
      }
      const texts = (await log(`/projects/${owner}`)).map((e) => e.summary);
      expect(texts.join()).not.toMatch(/unchanged|saved the/);
      const own = await log(`/keys/${sibling}`);
      expect(own.some((e) => e.summary.includes("Web only"))).toBe(false);
    });

    test("one save of both kinds makes two entries, and Cap's own rules count", async () => {
      await put(sibling, [country("Both"), failures("Both accounts")]);
      const [a, b] = await log(`/keys/${sibling}`);
      expect([a.summary, b.summary].toSorted()).toEqual([
        "changed 2 account rules",
        "changed 2 rules",
      ]);
      await ensureAccountListRule(owner, {
        id: "blocklist-account",
        name: "Block list",
        listId: `blk_${owner}`,
        action: "block",
      });
      const [entry] = await log(`/keys/${sibling}`);
      expect(entry.summary).toBe('added the account rule "Block list"');
      expect(entry.actor.type).toBe("cap");
    });

    test("the log goes away with the project", async () => {
      const log = `audit:project:${owner}`;
      expect(await db.exists(log)).toBeTruthy();
      await call("DELETE", `/projects/${owner}`);
      for (const list of [log, `audit:key:${owner}`, `audit:key:${sibling}`])
        expect(await db.exists(list)).toBeFalsy();

      const { json } = await call("POST", "/projects", { name: "Empty" });
      const { id } = json.project;
      await call("PATCH", `/projects/${id}`, { name: "Renamed" });
      expect(await db.exists(`audit:project:${id}`)).toBeTruthy();
      await call("DELETE", `/projects/${id}`);
      expect(await db.exists(`audit:project:${id}`)).toBeFalsy();
    });
  });

  describe("restoring", () => {
    test("each scope has its own history and restore", async () => {
      await put(owner, [country("Later"), failures("Later accounts")]);
      const own = await history(owner);
      const shared = await history(sibling, "project");
      expect(own.revisions.map((r) => r.changes.added)).toEqual([
        ["Later"],
        ["Web only"],
      ]);
      expect(shared.revisions.map((r) => r.changes.added)).toEqual([
        ["Later accounts"],
        ["Failures"],
      ]);
      expect(shared.current).toBe(shared.revisions[0].n);

      const back = await restore(owner, own.revisions[1].n);
      expect(back.json).toMatchObject({ success: true, scope: "key" });
      expect(await names(owner)).toEqual(["Later accounts", "Web only"]);

      const old = shared.revisions[1].n;
      const one = await call(
        "GET",
        `/keys/${sibling}/rules/revisions/${old}?scope=project`,
      );
      expect(one.json.rules.map((r) => r.name)).toEqual(["Failures"]);
      expect(one.json.live.map((r) => r.name)).toEqual(["Later accounts"]);
      await restore(sibling, old, "project");
      expect(await names(owner)).toEqual(["Failures", "Web only"]);
      expect(await names(sibling)).toEqual(["App only", "Failures"]);
      expect((await log(`/keys/${owner}`))[0].summary).toBe(
        `restored revision ${old} of the account rules`,
      );
    });

    test("mixed revisions from 4.1.5 restore one scope at a time", async () => {
      const id = (rule) => ({
        id: rule.name.toLowerCase().replaceAll(" ", "-"),
        enabled: true,
        match: "all",
        ...rule,
      });
      const mixed = async (sk) => {
        const first = [id(country("Old request")), id(failures("Old account"))];
        const second = [first[0], id(failures("Old account", 8))];
        const by = { type: "dashboard", name: "Dashboard" };
        const none = { added: [], removed: [], changed: [], moved: false };
        const rows = [
          {
            n: 1,
            by,
            rules: first,
            changes: { ...none, added: ["Old request", "Old account"] },
          },
          {
            n: 2,
            by,
            rules: second,
            changes: {
              ...none,
              changed: [{ name: "Old account", fields: ["conditions"] }],
            },
          },
          { n: 3, by, rules: second, changes: none },
        ];
        await db.del(`rulerev:${sk}`);
        for (const row of rows)
          await db.send("LPUSH", [
            `rulerev:${sk}`,
            JSON.stringify({ at: Date.now(), ...row }),
          ]);
        await db.set(`rulerev:${sk}:n`, "3");
      };
      await mixed(owner);
      await mixed(sibling);

      const own = await history(owner);
      expect(own.revisions.map((r) => r.n)).toEqual([1]);
      expect(own.revisions[0].changes.added).toEqual(["Old request"]);
      const shared = await history(owner, "project");
      expect(shared.revisions.map((r) => r.n)).toEqual([2, 1]);

      await restore(sibling, 1);
      expect(await names(sibling)).toEqual(["Failures", "Old request"]);
      expect(await names(owner)).toEqual(["Failures", "Web only"]);

      await restore(owner, 1, "project");
      expect(await names(owner)).toEqual(["Old account", "Web only"]);
      expect(await names(sibling)).toEqual(["Old account", "Old request"]);
    });
  });

  describe("webhook keys", () => {
    test("a filter whose keys all left never widens to every key", async () => {
      const hook = {
        name: "Alerts",
        url: "https://example.com/hook",
        triggers: ["config_changed"],
      };
      const path = `/keys/${owner}/webhooks`;
      const made = await call("POST", path, { ...hook, keys: [sibling] });
      expect(made.status).toBe(200);
      const { id } = made.json.webhook;
      expect(
        (await call("POST", path, { ...hook, keys: ["nope"] })).status,
      ).toBe(400);

      await call("DELETE", `/projects/${owner}/keys/${sibling}`);
      const saved = await call("PUT", `${path}/${id}`, {
        ...hook,
        name: "Renamed",
        keys: [sibling],
      });
      expect(saved.status).toBe(200);
      expect(saved.json.webhook.keys).toEqual([sibling]);
      const [stored] = await getWebhooks(owner);
      expect(coversKey(stored, owner)).toBe(false);

      const strange = await call("PUT", `${path}/${id}`, {
        ...hook,
        keys: ["nope"],
      });
      expect(strange.status).toBe(400);
      expect(strange.json.field).toBe("keys");
      const every = await call("PUT", `${path}/${id}`, { ...hook, keys: [] });
      expect(every.json.webhook.keys).toEqual([]);
    });
  });
}
