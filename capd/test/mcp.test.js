import { afterAll, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  redisAvailable = true;
} catch (e) {
  console.warn("[mcp-test] redis not available, skipping:", e.message);
}

if (!redisAvailable) {
  test.skip(`mcp skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `mcp-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-mcp-${process.pid}`;

  await (await import("../src/events/index.js")).initEvents();
  const { createApp } = await import("../src/app.js");
  const { llmsTxt, buildOperations, CATALOG, EXCLUDED } = await import(
    "../src/mcp.js"
  );
  const { integrationPrompt } = await import(
    "../src/account/integration-prompt.js"
  );
  const { db } = await import("../src/db.js");
  const app = createApp({}, { docs: false });

  const call = async (
    method,
    path,
    { body, auth: authHeader, form, accept } = {},
  ) => {
    const headers = {};
    if (accept) headers.Accept = accept;
    if (authHeader) headers.Authorization = authHeader;
    if (body) headers["Content-Type"] = "application/json";
    if (form) headers["Content-Type"] = "application/x-www-form-urlencoded";
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers,
        body: form
          ? new URLSearchParams(form).toString()
          : body
            ? JSON.stringify(body)
            : undefined,
      }),
    );
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, json, text, headers: res.headers };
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
  const keyA = (
    await call("POST", "/server/keys", {
      body: { level: "balanced", name: "A" },
      auth: admin,
    })
  ).json.siteKey;
  const keyB = (
    await call("POST", "/server/keys", {
      body: { level: "balanced", name: "B" },
      auth: admin,
    })
  ).json.siteKey;
  for (const sk of [keyA, keyB])
    await call("PUT", `/server/keys/${sk}/config`, {
      body: { account: { enabled: true } },
      auth: admin,
    });
  const apiKey = async (body) =>
    (
      await call("POST", "/server/settings/apikeys", {
        body: { name: "agent", ...body },
        auth: admin,
      })
    ).json.apiKey;
  const full = await apiKey({});
  const readonly = await apiKey({ readonly: true });
  const scoped = await apiKey({ siteKeys: [keyA] });

  let nextId = 1;
  const rpc = (token, method, params) =>
    call("POST", "/mcp", {
      auth: `Bearer ${token}`,
      body: { jsonrpc: "2.0", id: nextId++, method, params },
    });
  const tool = async (token, name, args = {}) => {
    const r = await rpc(token, "tools/call", { name, arguments: args });
    const { content, isError } = r.json.result;
    let data = null;
    try {
      data = JSON.parse(content[0].text);
    } catch {}
    return { isError, data, text: content[0].text };
  };

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("mcp", () => {
    test("initialize answers with the client's protocol version", async () => {
      const r = await rpc(full, "initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test", version: "1" },
      });
      expect(r.json.result.protocolVersion).toBe("2025-03-26");
      expect(r.json.result.serverInfo.name).toBe("capd");
      expect(r.json.result._meta["trycap.dev/connectionId"]).toBe(
        `api:${full.split("_")[0]}`,
      );
      expect(r.json.result.capabilities.tools).toBeDefined();
    });

    test("notifications get 202 with no body", async () => {
      const r = await call("POST", "/mcp", {
        auth: `Bearer ${full}`,
        body: { jsonrpc: "2.0", method: "notifications/initialized" },
      });
      expect(r.status).toBe(202);
    });

    test("it needs an API key or session", async () => {
      const r = await call("POST", "/mcp", {
        body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      });
      expect(r.status).toBe(401);
      const bad = await rpc("nope_nope", "tools/list");
      expect(bad.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toContain(
        "/.well-known/oauth-protected-resource/mcp",
      );
    });

    test("every API route is a tool or deliberately left out", () => {
      const missing = app.routes
        .filter((r) => r.path.startsWith("/server/"))
        .map((r) => `${r.method} ${r.path}`)
        .filter((k) => !CATALOG[k] && !EXCLUDED.has(k));
      expect(missing).toEqual([]);
      expect(Object.keys(CATALOG).filter((key) => EXCLUDED.has(key))).toEqual(
        [],
      );
      expect(
        buildOperations(app)
          .map((o) => o.key)
          .sort(),
      ).toEqual(Object.keys(CATALOG).sort());
      const names = Object.values(CATALOG).map(([n]) => n);
      expect(new Set(names).size).toBe(names.length);
    });

    test("api docs list every operation's endpoint", async () => {
      const r = await call("GET", "/server/api-docs", { auth: admin });
      expect(r.status).toBe(200);
      expect(r.text).toContain("# capd API");
      const documented = Array.from(
        r.text.matchAll(/MCP operation: `([a-z_0-9]+)`/g),
        (match) => match[1],
      );
      const agentDocs = llmsTxt(
        buildOperations(app),
        "https://cap.example.com",
      );
      expect(
        Array.from(
          agentDocs.matchAll(/^- `[A-Z]+ \/server\/[^`]+` ([a-z_0-9]+):/gm),
          (match) => match[1],
        ).sort(),
      ).toEqual(documented.sort());
      expect(documented).not.toContain("block_ip");
      expect(r.text).toContain("### POST /keys/:siteKey/webhooks");
      expect(r.text).toContain("`triggers`");
      expect(r.text).toContain("MCP operation: `create_webhook`");
      expect(r.text).toContain(
        "MCP operation: `delete_site_key`, needs `confirm: true`",
      );
    });

    test("the tool list stays small and points at the operations", async () => {
      const tools = (await rpc(full, "tools/list")).json.result.tools;
      expect(tools.length).toBeLessThanOrEqual(15);
      const names = tools.map((t) => t.name);
      expect(names).toContain("search_operations");
      expect(names).toContain("run_operation");
      expect(names).not.toContain("create_site_key");
      for (const t of tools) expect(t.description.length).toBeGreaterThan(40);
    });

    test("dashboard administration requires explicit instance access", async () => {
      const previous = process.env.MCP_ADMIN_IDS;
      const run = (token, name, args = {}, confirm = true) =>
        tool(token, "run_operation", { name, arguments: args, confirm });
      try {
        expect((await run(full, "list_dashboard_users")).isError).toBe(true);
        process.env.MCP_ADMIN_IDS = [full, scoped, readonly]
          .map((token) => `api:${token.split("_")[0]}`)
          .join(",");
        expect((await run(scoped, "list_dashboard_users")).isError).toBe(true);
        expect((await run(readonly, "list_dashboard_users")).isError).toBe(
          false,
        );
        expect(
          (await run(readonly, "update_sign_in", { password: true })).isError,
        ).toBe(true);
        expect(
          (await run(full, "update_sign_in", { password: true }, false))
            .isError,
        ).toBe(true);
        expect(
          (
            await run(full, "update_sign_in", {
              url: "https://cap.example.com",
              password: true,
            })
          ).data?.success,
        ).toBe(true);
        expect(
          (await run(full, "update_sign_in", { adminKey: "off" })).isError,
        ).toBe(true);
        const other = await call("POST", "/auth/login", {
          body: { admin_key: process.env.ADMIN_KEY },
        });
        const token = other.json.hashed_token.slice(-14);
        expect(
          (await run(full, "list_sessions")).data.some(
            (s) => s.token === token,
          ),
        ).toBe(true);
        expect(
          (await run(full, "revoke_session", { session: token })).data.success,
        ).toBe(true);
        expect(
          (await run(full, "list_sessions")).data.some(
            (s) => s.token === token,
          ),
        ).toBe(false);
        const invited = await run(full, "invite_dashboard_user", {
          email: "mcp-test@example.com",
          access: { projects: { [keyA]: { role: "viewer" } } },
        });
        expect(invited.data?.link).toStartWith("https://cap.example.com/");
        const id = invited.data.id;
        expect(
          (
            await run(full, "set_project_role", {
              id,
              pid: keyA,
              grant: { role: "editor" },
            })
          ).data?.success,
        ).toBe(true);
        expect(
          (await run(full, "list_dashboard_users")).data.people.find(
            (p) => p.id === id,
          ).access.projects[keyA].role,
        ).toBe("editor");
        expect(
          (await run(full, "set_project_role", { id, pid: keyA, grant: null }))
            .data?.removed,
        ).toBe(true);
        expect((await run(full, "list_connected_apps")).isError).toBe(false);
        expect(
          (await call("GET", "/server/me", { auth: `Bot ${full}` })).status,
        ).toBe(403);
        const found = await tool(full, "search_operations");
        const names = found.data.areas
          .flatMap((a) => a.operations.map((o) => o.name))
          .sort();
        const docs = await call("GET", "/server/docs", { auth: admin });
        expect(names).toEqual(
          Array.from(
            docs.text.matchAll(/MCP operation: `([a-z_0-9]+)`/g),
            (m) => m[1],
          ).sort(),
        );
        await run(full, "update_sign_in", { password: false });
      } finally {
        if (previous === undefined) delete process.env.MCP_ADMIN_IDS;
        else process.env.MCP_ADMIN_IDS = previous;
      }
    });

    test("SQL requires separate grants, an unrestricted connection and confirmation for writes", async () => {
      const saved = {};
      const requests = [];
      const sink = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(req) {
          requests.push({
            sql: await req.text(),
            user: req.headers.get("X-ClickHouse-User"),
            readonly: new URL(req.url).searchParams.get("readonly"),
          });
          return new Response("ok");
        },
      });
      const names = async (token) =>
        (await rpc(token, "tools/list")).json.result.tools.map((t) => t.name);
      try {
        for (const mode of ["READ", "WRITE"]) {
          const key = `MCP_CLICKHOUSE_${mode}`;
          for (const k of [`${key}_URL`, `${key}_IDS`])
            saved[k] = process.env[k];
          process.env[`${key}_URL`] =
            `http://${mode}:fixture@127.0.0.1:${sink.port}/cap`;
          process.env[`${key}_IDS`] = [full, scoped, readonly]
            .map((token) => `api:${token.split("_")[0]}`)
            .join(",");
        }
        expect(await names(scoped)).not.toContain("clickhouse_read");
        expect(await names(readonly)).toContain("clickhouse_read");
        expect(await names(readonly)).not.toContain("clickhouse_write");
        expect(await names(full)).toContain("clickhouse_write");
        const sql = "SELECT 1";
        for (const token of [scoped, readonly]) {
          const r = await rpc(token, "tools/call", {
            name: "clickhouse_write",
            arguments: { sql, confirm: true },
          });
          expect(r.json.error.code).toBe(-32602);
        }
        expect(
          (await tool(full, "clickhouse_write", { sql, confirm: false }))
            .isError,
        ).toBe(true);
        expect(requests).toHaveLength(0);
        expect(
          (await tool(readonly, "clickhouse_read", { sql })).data?.result,
        ).toBe("ok");
        expect(
          (await tool(full, "clickhouse_write", { sql, confirm: true })).data
            ?.result,
        ).toBe("ok");
        expect(requests).toEqual([
          { sql, user: "READ", readonly: "1" },
          { sql, user: "WRITE", readonly: null },
        ]);
      } finally {
        sink.stop(true);
        for (const [k, v] of Object.entries(saved)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    });
    test("agents learn what belongs in a panel", async () => {
      const list = (await rpc(full, "prompts/list")).json.result.prompts;
      expect(list.map((p) => p.name)).toContain("add_panels");
      const prompt = integrationPrompt({
        siteKey: "c4f1a9e27b",
        endpoint: "https://cap.example.com",
        docs: "https://trycap.dev/guide/capd/accounts",
      });
      const llms = llmsTxt(buildOperations(app), "https://cap.example.com");
      for (const text of [prompt, llms]) {
        expect(text).toContain("Don't make a panel for");
        expect(text).toContain("before the backfill in accounts/sync");
        expect(text).toContain("https://cap.example.com/server/keys/");
        expect(text).not.toContain("undefined");
      }
      expect(prompt.indexOf("6. Add panels")).toBeLessThan(
        prompt.indexOf("7. Write a small sync"),
      );
    });

    test("send_feedback forwards the message to Cap", async () => {
      const got = [];
      const sink = Bun.serve({
        port: 0,
        fetch: async (req) => {
          got.push(await req.json());
          return Response.json({ ok: true });
        },
      });
      process.env.CAP_FEEDBACK_URL = `http://127.0.0.1:${sink.port}/v1/feedback`;
      try {
        const r = await tool(readonly, "send_feedback", {
          message: "search_events could take a device name",
          about: "search_events",
        });
        expect(r.isError).toBe(false);
        expect(r.text).toContain("thank you");
        expect(got).toHaveLength(1);
        expect(got[0].message).toBe("search_events could take a device name");
        expect(got[0].about).toBe("search_events");
        expect(got[0].id).toMatch(/^[A-Za-z0-9_-]{8}$/);
        sink.stop(true);
        const down = await tool(full, "send_feedback", { message: "hi" });
        expect(down.isError).toBe(true);
        expect(down.text).toContain("didn't go out");
      } finally {
        delete process.env.CAP_FEEDBACK_URL;
        sink.stop(true);
      }
    });

    test("read-only keys don't see write tools or write operations", async () => {
      const ro = (await rpc(readonly, "tools/list")).json.result.tools;
      const names = ro.map((t) => t.name);
      expect(names).not.toContain("set_rules");
      expect(names).toContain("search_events");
      expect(
        ro.find((t) => t.name === "run_operation").annotations.readOnlyHint,
      ).toBe(true);
      const all = await tool(full, "search_operations", { query: "site key" });
      expect(all.data.operations.map((o) => o.name)).toContain(
        "create_site_key",
      );
      const found = await tool(readonly, "search_operations", {
        query: "site key",
      });
      const roNames = found.data.operations.map((o) => o.name);
      expect(roNames).not.toContain("create_site_key");
      expect(roNames).toContain("get_secret_key");
    });

    test("search finds operations by keyword and area", async () => {
      const r = await tool(full, "search_operations", {
        query: "test webhook",
      });
      const [first] = r.data.operations;
      expect(first.name).toBe("test_webhook");
      expect(first.route).toBe("POST /keys/:siteKey/webhooks/:id/test");
      expect(first.inputSchema.required).toEqual(["siteKey", "id"]);
      const lists = await tool(full, "search_operations", { area: "lists" });
      expect(lists.data.operations.every((o) => o.area === "Lists")).toBe(true);
      expect(lists.data.operations.map((o) => o.name)).toContain(
        "add_list_items",
      );
      const areas = await tool(full, "search_operations");
      const keys = areas.data.areas.find((a) => a.area === "Keys");
      expect(keys.operations.find((o) => o.name === "delete_site_key")).toEqual(
        expect.objectContaining({ write: true, destructive: true }),
      );
      expect(
        keys.operations.find((o) => o.name === "list_site_keys").tool,
      ).toBe("list_site_keys");
    });

    test("tools call the API with the caller's access", async () => {
      const list = await tool(full, "list_site_keys");
      expect(list.isError).toBe(false);
      expect(list.data.map((k) => k.siteKey).sort()).toEqual(
        [keyA, keyB].sort(),
      );

      const mine = await tool(scoped, "list_site_keys");
      expect(mine.data.map((k) => k.siteKey)).toEqual([keyA]);
      const other = await tool(scoped, "get_site_key", { siteKey: keyB });
      expect(other.isError).toBe(true);

      const write = await tool(readonly, "run_operation", {
        name: "create_site_key",
        arguments: { name: "x", level: "balanced" },
      });
      expect(write.isError).toBe(true);
      expect(write.text).toContain("read-only");
      const hidden = await tool(readonly, "set_rules", {
        siteKey: keyA,
        rules: [],
      });
      expect(hidden.isError).toBe(true);
      expect(hidden.text).toContain("read-only");
    });

    test("operations change the server", async () => {
      const vague = await tool(full, "run_operation", {
        name: "create_site_key",
        arguments: { name: "x" },
      });
      expect(vague.isError).toBe(true);
      expect(vague.text).toContain("Ask the person");
      const r = await tool(full, "run_operation", {
        name: "update_site_key",
        arguments: { siteKey: keyA, name: "Renamed" },
      });
      expect(r.isError).toBe(false);
      const after = await tool(full, "get_site_key", { siteKey: keyA });
      expect(after.data.key.name).toBe("Renamed");
    });

    test("enforce and proof settings need confirm", async () => {
      const args = { siteKey: keyA, account: { mode: "enforce" } };
      const held = await tool(full, "run_operation", {
        name: "update_site_key",
        arguments: args,
      });
      expect(held.isError).toBe(true);
      expect(held.text).toContain("confirm: true");
      const ok = await tool(full, "run_operation", {
        name: "update_site_key",
        arguments: { siteKey: keyA, account: { mode: "observe" } },
      });
      expect(ok.isError).toBe(false);
      const confirmed = await tool(full, "run_operation", {
        name: "update_site_key",
        arguments: args,
        confirm: true,
      });
      expect(confirmed.isError).toBe(false);
    });

    test("check thresholds need confirm, the risky score doesn't", async () => {
      const held = await tool(full, "run_operation", {
        name: "update_site_key",
        arguments: { siteKey: keyA, account: { takeoverScore: 60 } },
      });
      expect(held.isError).toBe(true);
      expect(held.text).toContain("confirm: true");
      const risky = await tool(full, "run_operation", {
        name: "update_site_key",
        arguments: { siteKey: keyA, account: { riskyScore: 75 } },
      });
      expect(risky.isError).toBe(false);
      const reset = await tool(full, "run_operation", {
        name: "update_site_key",
        arguments: { siteKey: keyA, account: { riskyScore: 70 } },
      });
      expect(reset.isError).toBe(false);
    });

    test("connectors can be set up without ever showing the key", async () => {
      const set = await tool(full, "run_operation", {
        name: "set_connector",
        arguments: {
          siteKey: keyA,
          id: "abuseipdb",
          enabled: true,
          secret: "abuse-key-0123",
          events: ["signup"],
        },
      });
      expect(set.isError).toBe(false);
      const list = await tool(full, "run_operation", {
        name: "list_connectors",
        arguments: { siteKey: keyA },
      });
      expect(list.text).not.toContain("abuse-key-0123");
      const row = list.data.connectors.find((c) => c.id === "abuseipdb");
      expect(row).toMatchObject({
        enabled: true,
        secret: "set",
        events: ["signup"],
      });
      const bad = await tool(full, "run_operation", {
        name: "set_connector",
        arguments: { siteKey: keyA, id: "ipqs", enabled: true },
      });
      expect(bad.isError).toBe(true);
      const gone = await tool(full, "run_operation", {
        name: "remove_connector",
        arguments: { siteKey: keyA, id: "abuseipdb" },
        confirm: true,
      });
      expect(gone.isError).toBe(false);
    });

    test("minting an API key or reading a secret needs confirm", async () => {
      for (const [name, args] of [
        ["create_api_key", { name: "persist" }],
        ["get_secret_key", { siteKey: keyA }],
      ]) {
        const held = await tool(full, "run_operation", {
          name,
          arguments: args,
        });
        expect(held.isError).toBe(true);
        expect(held.text).toContain("confirm: true");
      }
    });

    test("destructive operations need confirm", async () => {
      const temp = (
        await call("POST", "/server/keys", {
          body: { level: "balanced", name: "T" },
          auth: admin,
        })
      ).json.siteKey;
      const refused = await tool(full, "run_operation", {
        name: "delete_site_key",
        arguments: { siteKey: temp },
      });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("confirm: true");
      const rotate = await tool(full, "run_operation", {
        name: "rotate_secret_key",
        arguments: { siteKey: temp },
      });
      expect(rotate.text).toContain("confirm: true");
      expect(
        (await call("GET", `/server/keys/${temp}`, { auth: admin })).status,
      ).toBe(200);
      const done = await tool(full, "run_operation", {
        name: "delete_site_key",
        arguments: { siteKey: temp },
        confirm: true,
      });
      expect(done.isError).toBe(false);
      expect(
        (await call("GET", `/server/keys/${temp}`, { auth: admin })).status,
      ).toBe(404);
    });

    test("curated tools combine operations", async () => {
      const rules = await tool(full, "get_rules", {
        siteKey: keyA,
        catalog: true,
      });
      expect(rules.isError).toBe(false);
      expect(rules.data.rules).toBeDefined();
      expect(rules.data.catalog).toBeDefined();
      const plain = await tool(full, "get_rules", { siteKey: keyA });
      expect(plain.data.catalog).toBeUndefined();
      const preview = await tool(full, "set_rules", {
        siteKey: keyA,
        rules: [],
        preview: true,
      });
      expect(preview.isError).toBe(false);
      const both = await tool(full, "lookup_profile", {
        siteKey: keyA,
        ip: "203.0.113.7",
        device: "abc",
      });
      expect(both.isError).toBe(true);
      expect(both.text).toContain("exactly one");
      const insights = await tool(full, "get_insights", {
        siteKey: keyA,
        view: "changes",
      });
      expect(insights.isError).toBe(false);
    });

    test("a resource address with a broken escape is not found", async () => {
      const r = await rpc(full, "resources/read", {
        uri: "capd://keys/%/rules",
      });
      expect(r.json.error.code).toBe(-32002);
    });

    test("times come back as ISO dates and ISO from and to are accepted", async () => {
      const events = await import("../src/events/index.js");
      const ts = Date.UTC(2026, 10, 30, 12, 0, 0);
      for (let i = 0; i < 12; i++)
        events.recordEvent({
          site_key: keyA,
          type: "account",
          account: "9".repeat(16),
          action: "login:failed:bad_password",
          outcome: "pass",
          ip: "192.0.2.50",
          ts: Date.now() - (i + 1) * 60_000,
        });
      await events.flush();
      const profile = await tool(full, "lookup_profile", {
        siteKey: keyA,
        user: "9".repeat(16),
      });
      expect(profile.isError).toBe(false);
      expect(profile.text).toMatch(/"last":"20\d\d-\d\d-\d\dT/);
      expect(profile.text).not.toMatch(/"last":1\d{12}/);
      expect(profile.text).not.toContain(`"site_key":"${keyA}"`);
      expect(profile.data.events.events).toHaveLength(10);
      const more = await tool(full, "lookup_profile", {
        siteKey: keyA,
        user: "9".repeat(16),
        cursor: profile.data.events.next,
      });
      expect(more.data.events.events).toHaveLength(2);
      const raw = await tool(full, "lookup_profile", {
        siteKey: keyA,
        user: "9".repeat(16),
        full: true,
      });
      expect(raw.text).toMatch(/"last":1\d{12}/);
      const windowed = await tool(full, "search_events", {
        siteKey: keyA,
        from: new Date(ts).toISOString(),
      });
      expect(windowed.isError).toBe(false);
      const { tools } = (await rpc(full, "tools/list")).json.result;
      const { from, to } = tools.find((t) => t.name === "search_events")
        .inputSchema.properties;
      for (const { anyOf } of [from, to])
        expect(anyOf).toContainEqual({ type: "string" });
    });

    test("a user lookup names the cluster the account is in", async () => {
      const events = await import("../src/events/index.js");
      const members = ["7", "8", "6"].map((d) => d.repeat(16));
      for (const [i, account] of members.entries())
        events.recordEvent({
          site_key: keyA,
          type: "account",
          account,
          action: "login:success:password",
          outcome: "pass",
          ip: `198.51.100.${i + 1}`,
          fp: "abcdef0123456789",
          ts: Date.now() - (i + 1) * 60_000,
        });
      await events.flush();
      const r = await tool(full, "lookup_profile", {
        siteKey: keyA,
        user: members[0],
        range: "7d",
      });
      expect(r.isError).toBe(false);
      expect(r.data.cluster.accounts).toBe(3);
      expect(r.data.cluster.links.device).toBe(1);
      const alone = await tool(full, "lookup_profile", {
        siteKey: keyA,
        user: "5".repeat(16),
        range: "7d",
      });
      expect(alone.data.cluster).toBeUndefined();
      const id = r.data.cluster.id;
      const seen = await tool(full, "get_insights", {
        siteKey: keyA,
        view: "accounts",
        range: "7d",
      });
      expect(seen.isError).toBe(false);
      expect(seen.data.clusters.top[0]).toMatchObject({ id, accounts: 3 });
      const plan = await tool(full, "block", {
        siteKey: keyA,
        action: "challenge",
        cluster: id,
        range: "7d",
        dryRun: true,
      });
      expect(plan.data).toMatchObject({ users: 3, devices: 1, ips: 0 });
      const unconfirmed = await tool(full, "block", {
        siteKey: keyA,
        action: "challenge",
        cluster: id,
        range: "7d",
      });
      expect(unconfirmed.isError).toBe(true);
      const done = await tool(full, "block", {
        siteKey: keyA,
        action: "challenge",
        cluster: id,
        range: "7d",
        confirm: true,
      });
      expect(done.isError).toBe(false);
      const after = await tool(full, "lookup_profile", {
        siteKey: keyA,
        device: "abcdef0123456789",
        range: "7d",
      });
      expect(after.text).toContain("challenge");
    });

    test("block replaces the legacy IP tools", async () => {
      const r = await tool(full, "block", {
        siteKey: keyA,
        action: "block",
        targets: [{ kind: "ip", value: "203.0.113.9" }],
        expires: 3600,
        note: "From a test",
      });
      expect(r.isError).toBe(false);
      const listed = await tool(full, "list_blocks", { siteKey: keyA });
      expect(listed.data.rows.map((x) => x.value)).toContain("203.0.113.9");
      await tool(full, "block", {
        siteKey: keyA,
        action: "block",
        targets: [{ kind: "device", value: "58666df6f9fea757" }],
        expires: 3600,
      });
      const devices = await tool(full, "list_blocks", { siteKey: keyA });
      expect(
        devices.data.rows.find((x) => x.value === "58666df6f9fea757")
          ?.device_name,
      ).toBe("puffy scarlet mole");
      const mass = await tool(full, "block", {
        siteKey: keyA,
        action: "block",
        entity: "ip",
      });
      expect(mass.isError).toBe(true);
      expect(mass.text).toContain("dryRun");
      await tool(full, "block", {
        siteKey: keyA,
        action: "unblock",
        targets: [{ kind: "ip", value: "203.0.113.9" }],
      });
      const after = await tool(full, "list_blocks", { siteKey: keyA });
      expect(after.data.rows.map((x) => x.value)).not.toContain("203.0.113.9");
      const found = await tool(full, "search_operations", {
        query: "block ip",
      });
      const names = found.data.operations.map((o) => o.name);
      expect(names).not.toContain("block_ip");
      expect(names).toContain("block_entities");
      const legacy = await tool(full, "run_operation", { name: "block_ip" });
      expect(legacy.isError).toBe(true);
    });

    test("missing arguments and unknown tools are reported", async () => {
      const r = await tool(full, "get_site_key", {});
      expect(r.isError).toBe(true);
      expect(r.text).toContain("siteKey");
      const op = await tool(full, "run_operation", { name: "get_site_key" });
      expect(op.isError).toBe(true);
      expect(op.text).toContain("siteKey");
      const nope = await tool(full, "run_operation", { name: "nope" });
      expect(nope.text).toContain("search_operations");
      const u = await rpc(full, "tools/call", { name: "nope" });
      expect(u.json.error.code).toBe(-32602);
    });

    test("batches answer each request", async () => {
      const r = await call("POST", "/mcp", {
        auth: `Bearer ${full}`,
        body: [
          { jsonrpc: "2.0", id: 91, method: "ping" },
          { jsonrpc: "2.0", method: "notifications/initialized" },
          { jsonrpc: "2.0", id: 92, method: "tools/list" },
        ],
      });
      expect(r.json.map((m) => m.id)).toEqual([91, 92]);
    });
  });

  describe("oauth", () => {
    const verifier = "v".repeat(50);
    const challenge = new Bun.CryptoHasher("sha256")
      .update(verifier)
      .digest("base64url");
    const redirectUri = "http://127.0.0.1:33418/callback";

    const authorize = async (scope, state = "xyz", status = 302) => {
      const reg = await call("POST", "/oauth/register", {
        body: { client_name: "Test agent", redirect_uris: [redirectUri] },
      });
      expect(reg.status).toBe(201);
      const clientId = reg.json.client_id;
      const qs = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri.replace("33418", "40001"),
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        ...(scope && { scope }),
      });
      const go = await call("GET", `/oauth/authorize?${qs}`);
      expect(go.status).toBe(status);
      if (status !== 302) return {};
      const id = go.headers.get("location").split("/").pop();
      return { clientId, id };
    };

    test("an app this server forgot gets a page that says how to fix it", async () => {
      const page = await call("GET", "/oauth/authorize?client_id=gone", {
        accept: "text/html",
      });
      expect(page.status).toBe(400);
      expect(page.headers.get("content-type")).toContain("text/html");
      expect(page.text).toContain("add it again");
    });

    test("metadata points clients at the authorization server", async () => {
      const pr = await call("GET", "/.well-known/oauth-protected-resource/mcp");
      expect(pr.json.resource).toBe("http://localhost/mcp");
      const as = await call("GET", "/.well-known/oauth-authorization-server");
      expect(as.json.code_challenge_methods_supported).toEqual(["S256"]);
      expect(as.json.registration_endpoint).toBe(
        "http://localhost/oauth/register",
      );
    });

    test("the state comes back whole and oversized ones are refused", async () => {
      const state = "s".repeat(978);
      const { id } = await authorize(undefined, state);
      const ok = await call("POST", `/server/oauth/requests/${id}`, {
        auth: admin,
        body: { allow: true, access: "read" },
      });
      expect(new URL(ok.json.redirect).searchParams.get("state")).toBe(state);
      await authorize(undefined, "s".repeat(4097), 400);
    });

    test("an approved app signs in with PKCE and keeps access after a refresh", async () => {
      const { clientId, id } = await authorize();
      const info = await call("GET", `/server/oauth/requests/${id}`, {
        auth: admin,
      });
      expect(info.json.clientName).toBe("Test agent");
      const agentTry = await call("POST", `/server/oauth/requests/${id}`, {
        auth: `Bot ${full}`,
        body: { allow: true },
      });
      expect(agentTry.status).toBe(403);
      const ok = await call("POST", `/server/oauth/requests/${id}`, {
        auth: admin,
        body: { allow: true, access: "full" },
      });
      const back = new URL(ok.json.redirect);
      expect(back.searchParams.get("state")).toBe("xyz");
      const code = back.searchParams.get("code");

      const wrong = await call("POST", "/oauth/token", {
        form: {
          grant_type: "authorization_code",
          code,
          client_id: clientId,
          code_verifier: "w".repeat(50),
        },
      });
      expect(wrong.status).toBe(400);

      const { clientId: c2, id: id2 } = await authorize();
      const ok2 = await call("POST", `/server/oauth/requests/${id2}`, {
        auth: admin,
        body: { allow: true, access: "full" },
      });
      const code2 = new URL(ok2.json.redirect).searchParams.get("code");
      const tok = await call("POST", "/oauth/token", {
        form: {
          grant_type: "authorization_code",
          code: code2,
          client_id: c2,
          redirect_uri: redirectUri.replace("33418", "40001"),
          code_verifier: verifier,
        },
      });
      expect(tok.status).toBe(200);
      expect(tok.json.access_token).toStartWith("capo_");

      const tools = (await rpc(tok.json.access_token, "tools/list")).json.result
        .tools;
      expect(tools.map((t) => t.name)).toContain("set_rules");
      const created = await tool(tok.json.access_token, "run_operation", {
        name: "create_list",
        arguments: { name: "From an agent", project: keyA },
      });
      expect(created.isError).toBe(false);
      const worker = `/server/keys/${keyA}/review/agent/worker`;
      await call("PUT", `/server/keys/${keyA}/config`, {
        auth: admin,
        body: { account: { enabled: true } },
      });
      const refused = await call("POST", worker, {
        auth: `Bearer ${tok.json.access_token}`,
      });
      expect(refused.status).toBe(403);
      expect(refused.json.error).toContain("from the dashboard");
      expect((await call("POST", worker, { auth: admin })).status).toBe(200);
      await call("PUT", `/server/keys/${keyA}/config`, {
        auth: admin,
        body: { account: { enabled: false } },
      });

      const again = await call("POST", "/oauth/token", {
        form: {
          grant_type: "refresh_token",
          refresh_token: tok.json.refresh_token,
          client_id: c2,
        },
      });
      expect(again.json.access_token).toStartWith("capo_");
      const reused = await call("POST", "/oauth/token", {
        form: {
          grant_type: "refresh_token",
          refresh_token: tok.json.refresh_token,
          client_id: c2,
        },
      });
      expect(reused.status).toBe(400);
      const { keepJson, readJson } = await import("../src/oauth-tokens.js");
      await keepJson("oauth:grant:revoked", { id: "revoked" }, 60);
      expect(await readJson("oauth:grant:revoked")).toBeNull();

      const grants = await call("GET", "/server/oauth/grants", { auth: admin });
      const grant = grants.json.find((g) => g.clientName === "Test agent");
      const log = await call("GET", `/server/oauth/grants/${grant.id}/log`, {
        auth: admin,
      });
      expect(log.json.calls).toHaveLength(1);
      expect(log.json.calls[0]).toMatchObject({
        tool: "create_list",
        status: 200,
      });
      const agentLog = await call(
        "GET",
        `/server/oauth/grants/${grant.id}/log`,
        {
          auth: `Bearer ${again.json.access_token}`,
        },
      );
      expect(agentLog.status).toBe(403);
      const previous = process.env.MCP_ADMIN_IDS;
      try {
        const init = await rpc(again.json.access_token, "initialize", {});
        const connectionId = init.json.result._meta["trycap.dev/connectionId"];
        expect(connectionId).toBe(`mcp:${grant.id}`);
        process.env.MCP_ADMIN_IDS = connectionId;
        const apps = await tool(again.json.access_token, "run_operation", {
          name: "list_connected_apps",
        });
        expect(apps.data.some((g) => g.id === grant.id)).toBe(true);
        const approval = await call("POST", "/server/oauth/requests/unused", {
          auth: `Bearer ${again.json.access_token}`,
          body: { allow: true, access: "full" },
        });
        expect(approval.status).toBe(403);
      } finally {
        if (previous === undefined) delete process.env.MCP_ADMIN_IDS;
        else process.env.MCP_ADMIN_IDS = previous;
      }
      const minted = await call("POST", "/server/settings/apikeys", {
        auth: `Bearer ${again.json.access_token}`,
        body: { name: "From an agent" },
      });
      expect(minted.json.apiKey).toBeTruthy();
      const mintedId = minted.json.apiKey.split("_")[0];
      expect(await db.exists(`apikey:${mintedId}`)).toBeTruthy();
      const child = await call("POST", "/server/settings/apikeys", {
        auth: `Bot ${minted.json.apiKey}`,
        body: { name: "From the agent's key" },
      });
      const childId = child.json.apiKey.split("_")[0];
      expect(await db.hget(`apikey:${childId}`, "grant")).toBe(grant.id);
      await db.del(`apikey:${childId}`);
      await db.srem("apikeys", childId);
      const listed = await call("GET", "/server/oauth/grants", { auth: admin });
      expect(listed.json.find((g) => g.id === grant.id).apiKeys).toEqual([
        { id: mintedId, name: "From an agent" },
      ]);
      const before = await call("GET", "/server/settings/apikeys", {
        auth: admin,
      });
      expect(before.json.find((k) => k.id === mintedId).app).toEqual({
        name: "Test agent",
        connected: true,
      });
      const kept = await call("DELETE", `/server/oauth/grants/${grant.id}`, {
        auth: admin,
      });
      expect(kept.json).toEqual({ success: true, apiKeys: 1 });
      expect(await db.exists(`apikey:${mintedId}`)).toBeTruthy();
      const after = await call("GET", "/server/settings/apikeys", {
        auth: admin,
      });
      expect(after.json.find((k) => k.id === mintedId).app).toEqual({
        name: "Test agent",
        connected: false,
      });
      await call("DELETE", `/server/oauth/grants/${grant.id}?apiKeys=delete`, {
        auth: admin,
      });
      expect(await db.exists(`apikey:${mintedId}`)).toBeFalsy();
      expect(await db.sismember("apikeys", mintedId)).toBeFalsy();
      const gone = await call("GET", `/server/oauth/grants/${grant.id}/log`, {
        auth: admin,
      });
      expect(gone.status).toBe(404);
      const revoked = await rpc(again.json.access_token, "tools/list");
      expect(revoked.status).toBe(401);
    });

    test("read-only approval hides write tools and denial goes back to the app", async () => {
      const { clientId, id } = await authorize();
      const ok = await call("POST", `/server/oauth/requests/${id}`, {
        auth: admin,
        body: { allow: true, access: "read" },
      });
      const code = new URL(ok.json.redirect).searchParams.get("code");
      const tok = await call("POST", "/oauth/token", {
        form: {
          grant_type: "authorization_code",
          code,
          client_id: clientId,
          code_verifier: verifier,
        },
      });
      const names = (
        await rpc(tok.json.access_token, "tools/list")
      ).json.result.tools.map((t) => t.name);
      expect(names).toContain("search_events");
      expect(names).not.toContain("set_rules");

      const { id: id2 } = await authorize();
      const no = await call("POST", `/server/oauth/requests/${id2}`, {
        auth: admin,
        body: { allow: false },
      });
      expect(new URL(no.json.redirect).searchParams.get("error")).toBe(
        "access_denied",
      );
    });

    test("an app limited to some site keys only sees those", async () => {
      const { clientId, id } = await authorize();
      const ok = await call("POST", `/server/oauth/requests/${id}`, {
        auth: admin,
        body: { allow: true, siteKeys: [keyB] },
      });
      const code = new URL(ok.json.redirect).searchParams.get("code");
      const tok = await call("POST", "/oauth/token", {
        form: {
          grant_type: "authorization_code",
          code,
          client_id: clientId,
          code_verifier: verifier,
        },
      });
      const keys = await tool(tok.json.access_token, "list_site_keys");
      expect(keys.data.map((k) => k.siteKey)).toEqual([keyB]);
      const other = await tool(tok.json.access_token, "get_site_key", {
        siteKey: keyA,
      });
      expect(other.isError).toBe(true);
      const tools = (await rpc(tok.json.access_token, "tools/list")).json.result
        .tools;
      expect(tools.find((t) => t.name === "list_site_keys").title).toBe(
        "List site keys",
      );
    });

    test("unregistered redirects are refused without redirecting", async () => {
      const reg = await call("POST", "/oauth/register", {
        body: { redirect_uris: ["http://evil.example/cb"] },
      });
      expect(reg.status).toBe(400);
      const { clientId } = await authorize();
      const go = await call(
        "GET",
        `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: "https://evil.example/cb", code_challenge: challenge, code_challenge_method: "S256" })}`,
      );
      expect(go.status).toBe(400);
      expect(go.headers.get("location")).toBeNull();
      const wrongType = await call(
        "GET",
        `/oauth/authorize?${new URLSearchParams({ response_type: "token", client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256" })}`,
      );
      expect(wrongType.status).toBe(400);
      expect(wrongType.headers.get("location")).toBeNull();
    });

    test("a refresh token used again long after it was spent ends the app's access", async () => {
      const { id, clientId } = await authorize();
      const ok = await call("POST", `/server/oauth/requests/${id}`, {
        auth: admin,
        body: { allow: true, access: "read" },
      });
      const tok = await call("POST", "/oauth/token", {
        form: {
          grant_type: "authorization_code",
          code: new URL(ok.json.redirect).searchParams.get("code"),
          client_id: clientId,
          code_verifier: verifier,
        },
      });
      const refresh = (token) =>
        call("POST", "/oauth/token", {
          form: {
            grant_type: "refresh_token",
            refresh_token: token,
            client_id: clientId,
          },
        });
      const next = await refresh(tok.json.refresh_token);
      expect(next.json.access_token).toStartWith("capo_");
      expect((await refresh(tok.json.refresh_token)).status).toBe(400);
      expect((await rpc(next.json.access_token, "tools/list")).status).toBe(
        200,
      );
      const { sha, readJson, writeJson } = await import(
        "../src/oauth-tokens.js"
      );
      const spentKey = `oauth:spent:${sha(tok.json.refresh_token)}`;
      const spent = await readJson(spentKey);
      await writeJson(spentKey, { ...spent, at: Date.now() - 120_000 }, 60);
      expect((await refresh(tok.json.refresh_token)).status).toBe(400);
      expect((await rpc(next.json.access_token, "tools/list")).status).toBe(
        401,
      );
    });

    test("app registration stops after too many in an hour", async () => {
      const counter = `oauth:registered:${Math.floor(Date.now() / 3_600_000)}`;
      await db.set(counter, "2000");
      const reg = await call("POST", "/oauth/register", {
        body: { client_name: "One too many", redirect_uris: [redirectUri] },
      });
      await db.del(counter);
      expect(reg.status).toBe(429);
    });
  });
}
