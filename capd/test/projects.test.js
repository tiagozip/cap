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
  test.skip(`projects skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `projects-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-projects-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { projectRoutes } = await import("../src/project-routes.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { auditRoutes } = await import("../src/audit-routes.js");
  const { record } = await import("../src/audit.js");
  const { db } = await import("#db");

  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(projectRoutes)
    .use(policyRoutes)
    .use(auditRoutes);

  const call = async (method, path, body) => {
    const headers = { Authorization: admin };
    if (body) headers["Content-Type"] = "application/json";
    const res = await app.handle(
      new Request(`http://localhost/server${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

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

  const before = new Set(
    (await call("GET", "/projects")).json.map((p) => p.id),
  );
  afterAll(async () => {
    for (const p of (await call("GET", "/projects")).json)
      if (!before.has(p.id)) await call("DELETE", `/projects/${p.id}`);
  });

  const listed = async (id) =>
    (await call("GET", "/projects")).json.find((p) => p.id === id);

  describe("empty projects", () => {
    test("a project can be created without a key and shows in the list", async () => {
      const r = await call("POST", "/projects", { name: "Storefront" });
      expect(r.status).toBe(200);
      const { id } = r.json.project;
      expect(id).toStartWith("p_");
      expect(r.json.project.keys).toEqual([]);
      expect(await listed(id)).toMatchObject({ name: "Storefront", keys: [] });
      const one = await call("GET", `/projects/${id}`);
      expect(one.json.project).toMatchObject({ id, name: "Storefront" });
    });

    test("the first key fills the project and becomes its ID", async () => {
      const { id } = (await call("POST", "/projects", { name: "Checkout" }))
        .json.project;
      const key = await call("POST", "/keys", {
        level: "balanced",
        name: "Web",
        project: id,
      });
      expect(key.status).toBe(200);
      const { siteKey } = key.json;
      expect(key.json.project).toMatchObject({
        id: siteKey,
        name: "Checkout",
        keys: [{ siteKey, name: "Web" }],
      });
      expect(await listed(id)).toBeUndefined();
      expect(await listed(siteKey)).toMatchObject({ name: "Checkout" });
      const second = await call("POST", "/keys", {
        level: "balanced",
        name: "App",
        project: siteKey,
      });
      expect(second.json.project.keys).toHaveLength(2);
    });

    test("account protection is off by default and saves never persist defaults", async () => {
      const { id } = (await call("POST", "/projects", { name: "Toggle" })).json
        .project;
      const { siteKey: pid } = (
        await call("POST", "/keys", {
          level: "balanced",
          name: "Web",
          project: id,
        })
      ).json;
      const { siteKey: other } = (
        await call("POST", "/keys", {
          level: "balanced",
          name: "App",
          project: pid,
        })
      ).json;
      const stored = async (sk) =>
        JSON.parse(await db.hget(`key:${sk}`, "config")).account;
      const flags = async () =>
        Object.fromEntries(
          (await call("GET", "/keys")).json
            .filter((k) => k.siteKey === pid || k.siteKey === other)
            .map((k) => [k.siteKey, k.accounts]),
        );

      expect(await flags()).toEqual({ [pid]: false, [other]: false });
      await call("PUT", `/keys/${pid}/config`, { name: "Web 2" });
      expect(await stored(pid)).toBeUndefined();
      await call("PUT", `/keys/${other}/config`, {
        account: { mode: "enforce" },
      });
      expect(await stored(pid)).toEqual({ mode: "enforce" });
      expect(await stored(other)).toBeUndefined();
      expect(await flags()).toEqual({ [pid]: false, [other]: false });

      await call("PATCH", `/projects/${pid}`, { account: { enabled: true } });
      expect(await stored(pid)).toEqual({ mode: "enforce", enabled: true });
      expect(await flags()).toEqual({ [pid]: true, [other]: true });
      await call("PUT", `/keys/${pid}/config`, { name: "Web 3" });
      expect(await stored(pid)).toEqual({ mode: "enforce", enabled: true });
      await call("PATCH", `/projects/${pid}`, { account: { enabled: false } });
      expect(await flags()).toEqual({ [pid]: false, [other]: false });
    });

    test("an empty project can be renamed and deleted", async () => {
      const { id } = (await call("POST", "/projects", { name: "Draft" })).json
        .project;
      await call("PATCH", `/projects/${id}`, { name: "Renamed" });
      expect((await listed(id)).name).toBe("Renamed");
      const blocked = await call("PATCH", `/projects/${id}`, {
        account: { enabled: true },
      });
      expect(blocked.status).toBe(409);
      expect((await call("DELETE", `/projects/${id}`)).status).toBe(200);
      expect(await listed(id)).toBeUndefined();
    });

    test("deleting a named project's last key leaves it empty", async () => {
      const { id } = (await call("POST", "/projects", { name: "Blog" })).json
        .project;
      const { siteKey } = (
        await call("POST", "/keys", {
          level: "balanced",
          name: "Main",
          project: id,
        })
      ).json;
      const del = await call("DELETE", `/keys/${siteKey}`);
      expect(del.json.success).toBe(true);
      expect(del.json.project).toStartWith("p_");
      expect(await listed(del.json.project)).toMatchObject({
        name: "Blog",
        keys: [],
      });
    });

    test("a project keeps its change log with no key and with the next one", async () => {
      const { id } = (await call("POST", "/projects", { name: "Logged" })).json
        .project;
      const { siteKey } = (
        await call("POST", "/keys", {
          level: "balanced",
          name: "Main",
          project: id,
        })
      ).json;
      const log = async (pid, query = "") =>
        (await call("GET", `/projects/${pid}/audit${query}`)).json.entries.map(
          (e) => e.summary,
        );
      await record({ project: siteKey, kind: "lists", summary: "shared" });
      await record({ siteKey, kind: "rules", summary: "own" });
      const { project } = (await call("DELETE", `/keys/${siteKey}`)).json;
      expect(await log(project)).toEqual(["own", "shared"]);
      expect(await log(project, "?siteKey=project")).toEqual(["shared"]);
      const next = (
        await call("POST", "/keys", { level: "balanced", name: "New", project })
      ).json;
      expect(await log(next.siteKey)).toEqual(["own", "shared"]);
      const own = await call("GET", `/keys/${next.siteKey}/audit`);
      expect(own.json.entries).toEqual([]);
    });

    test("deleting a plain key leaves no empty project behind", async () => {
      const { siteKey } = (
        await call("POST", "/keys", { level: "balanced", name: "Solo" })
      ).json;
      const del = await call("DELETE", `/keys/${siteKey}`);
      expect(del.json.success).toBe(true);
      expect(del.json.project).toBeUndefined();
    });

    test("deleting a whole project doesn't leave it behind as empty", async () => {
      const { id } = (await call("POST", "/projects", { name: "Gone" })).json
        .project;
      const { siteKey } = (
        await call("POST", "/keys", {
          level: "balanced",
          name: "Main",
          project: id,
        })
      ).json;
      expect((await call("DELETE", `/projects/${siteKey}`)).status).toBe(200);
      const names = (await call("GET", "/projects")).json.map((p) => p.name);
      expect(names).not.toContain("Gone");
    });

    test("two keys created at once into an empty project share it", async () => {
      const { id } = (await call("POST", "/projects", { name: "Race" })).json
        .project;
      const [a, b] = await Promise.all([
        call("POST", "/keys", { level: "balanced", name: "A", project: id }),
        call("POST", "/keys", { level: "balanced", name: "B", project: id }),
      ]);
      expect(a.json.project.id).toBe(b.json.project.id);
      const project = await listed(a.json.project.id);
      expect(project.name).toBe("Race");
      expect(project.keys).toHaveLength(2);
      const late = await call("POST", "/keys", {
        level: "balanced",
        name: "C",
        project: id,
      });
      expect(late.json.project.id).toBe(project.id);
      expect(late.json.project.keys).toHaveLength(3);
    });

    test("deleting a project's last key erases its account data", async () => {
      const { id } = (await call("POST", "/projects", { name: "Erase" })).json
        .project;
      const { siteKey } = (
        await call("POST", "/keys", {
          level: "balanced",
          name: "Main",
          project: id,
        })
      ).json;
      await db.set(`csig:${siteKey}`, "[]");
      await call("DELETE", `/keys/${siteKey}`);
      expect(await db.exists(`csig:${siteKey}`)).toBeFalsy();
    });

    test("deleting a key forgets its connector keys", async () => {
      const { siteKey } = (
        await call("POST", "/keys", { level: "balanced", name: "Conn" })
      ).json;
      await db.set(`conn:${siteKey}`, '{"ipqs":{"secret":"sealed"}}');
      await db.send("HSET", [`connst:${siteKey}`, "ipqs", "{}"]);
      await call("DELETE", `/keys/${siteKey}`);
      expect(await db.exists(`conn:${siteKey}`)).toBeFalsy();
      expect(await db.exists(`connst:${siteKey}`)).toBeFalsy();
    });

    describe("moving the key a project is named after", () => {
      const rule = (name, conditions, action = "block") => ({
        name,
        match: "all",
        action,
        conditions,
      });
      const accountRule = rule("Too many failures", [
        { field: "account_failures_1h", op: "gt", value: "5" },
      ]);
      const keyRule = rule("Block curl", [
        { field: "ua", op: "contains", value: "curl" },
      ]);
      const newKey = async (name, project) =>
        (
          await call("POST", "/keys", {
            level: "balanced",
            name,
            ...(project && { project }),
          })
        ).json.siteKey;
      const names = async (key) =>
        (await call("GET", `/keys/${key}/rules`)).json.map((r) => r.name);
      const account = async (key) =>
        (await call("GET", `/keys/${key}`)).json.key.config.account;
      const projectOf = async (key) =>
        (await call("GET", `/keys/${key}`)).json.key.project;

      const setup = async () => {
        const one = await newKey("One");
        const pid = one;
        await call("POST", "/projects", { siteKey: one, name: "Acme" });
        const two = await newKey("Two", pid);
        await call("PATCH", `/projects/${pid}`, {
          account: { enabled: true, maxFactor: 7 },
        });
        await call("PUT", `/keys/${one}/rules`, {
          rules: [keyRule, accountRule],
        });
        await db.set(`acct:${pid}:abcdef`, "x");
        return { one, two, pid };
      };

      const kept = async ({ two, pid }) => {
        expect(await db.get(`acct:${pid}:abcdef`)).toBe("x");
        expect(await projectOf(two)).toMatchObject({
          id: pid,
          name: "Acme",
          keys: [{ siteKey: two }],
        });
        expect((await account(two)).enabled).toBe(true);
        expect((await account(two)).maxFactor).toBe(7);
        expect(await names(two)).toEqual(["Too many failures"]);
        expect((await call("GET", `/projects/${pid}`)).status).toBe(200);
      };

      test("to a new project keeps the accounts, settings and rules in the old one", async () => {
        const p = await setup();
        const moved = await call("DELETE", `/projects/${p.pid}/keys/${p.one}`);
        expect(moved.status).toBe(200);
        await kept(p);
        const own = await projectOf(p.one);
        expect(own.id).toStartWith("p_");
        expect(own).toMatchObject({ name: "One", keys: [{ siteKey: p.one }] });
        expect((await account(p.one))?.enabled ?? false).toBe(false);
        expect(await names(p.one)).toEqual(["Block curl"]);
      });

      test("to another project and back again", async () => {
        const p = await setup();
        const other = await newKey("Other");
        const moved = await call("POST", `/projects/${other}/keys`, {
          siteKey: p.one,
          discard: true,
        });
        expect(moved.status).toBe(200);
        await kept(p);
        expect((await projectOf(p.one)).id).toBe(other);
        expect(await names(p.one)).toEqual(["Block curl"]);
        await call("PATCH", `/projects/${p.pid}`, {
          account: { maxFactor: 3 },
        });
        expect((await account(p.two)).maxFactor).toBe(3);
        expect((await account(p.one))?.maxFactor).not.toBe(3);

        const back = await call("POST", `/projects/${p.pid}/keys`, {
          siteKey: p.one,
        });
        expect(back.status).toBe(200);
        expect((await projectOf(p.one)).id).toBe(p.pid);
        expect((await account(p.one)).maxFactor).toBe(3);
        expect((await names(p.one)).toSorted()).toEqual([
          "Block curl",
          "Too many failures",
        ]);
        await call("PUT", `/keys/${p.one}/config`, {
          difficulty: 5,
          account: { maxFactor: 4 },
        });
        expect((await account(p.two)).maxFactor).toBe(4);
      });

      test("deleting it leaves the project alone", async () => {
        const p = await setup();
        expect((await call("DELETE", `/keys/${p.one}`)).status).toBe(200);
        await kept(p);
        await call("PUT", `/keys/${p.two}/rules`, {
          rules: [keyRule, { ...accountRule, name: "Changed" }],
        });
        expect((await names(p.two)).toSorted()).toEqual([
          "Block curl",
          "Changed",
        ]);
        const listed = (await call("GET", "/projects")).json;
        expect(listed.find((x) => x.id === p.pid)?.name).toBe("Acme");
        expect((await call("DELETE", `/projects/${p.pid}`)).status).toBe(200);
        expect(await db.get(`acct:${p.pid}:abcdef`)).toBeNull();
        expect(await db.exists(`rules:own:${p.pid}`)).toBeFalsy();
      });

      test("webhooks stay with the project unless they only cover that key", async () => {
        const p = await setup();
        const hook = (name, keys) => ({
          name,
          url: "https://example.com/hook",
          triggers: ["block"],
          keys,
        });
        for (const h of [hook("All", []), hook("Mine", [p.one])]) {
          const made = await call("POST", `/keys/${p.one}/webhooks`, h);
          expect(made.status).toBe(200);
        }
        await call("DELETE", `/projects/${p.pid}/keys/${p.one}`);
        const of = async (key) =>
          (await call("GET", `/keys/${key}/webhooks`)).json.map((h) => h.name);
        expect(await of(p.two)).toEqual(["All"]);
        expect(await of(p.one)).toEqual(["Mine"]);
      });

      test("the last key can't be moved out", async () => {
        const only = await newKey("Only");
        const res = await call("DELETE", `/projects/${only}/keys/${only}`);
        expect(res.status).toBe(409);
      });
    });

    test("an unknown project ID is refused when creating a key", async () => {
      const r = await call("POST", "/keys", {
        level: "balanced",
        name: "x",
        project: "p_000000000000",
      });
      expect(r.status).toBe(404);
    });
  });
}
