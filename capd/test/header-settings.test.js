import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { Elysia } from "elysia";

process.env.REDIS_PREFIX = `header-settings-test-${process.pid}:`;
process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
process.env.HIDE_RATELIMIT_IP_WARNING = "true";
process.env.CAP_UPDATE_CHECK = "false";
process.env.DATA_DIR = `${tmpdir()}/cap-header-settings-${process.pid}`;

await (await import("../src/events/index.js")).initEvents();
const { auth } = await import("../src/auth.js");
const { server } = await import("../src/server.js");
const { capServer } = await import("../src/cap.js");
const { db } = await import("../src/db.js");
const { getClientIp } = await import("../src/events/context.js");
const { setHeaders, setFiltering } = await import("../src/settings-cache.js");

const app = new Elysia().use(auth).use(server).use(capServer);
const call = (path, { method = "GET", body, headers } = {}) =>
  app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body && { body: JSON.stringify(body) }),
    }),
  );

describe("header and difficulty settings", () => {
  let authorization;
  const admin = (path, init = {}) =>
    call(path, { ...init, headers: { authorization, ...init.headers } });

  beforeAll(async () => {
    const session = await (
      await call("/auth/login", {
        method: "POST",
        body: { admin_key: process.env.ADMIN_KEY },
      })
    ).json();
    authorization = `Bearer ${btoa(
      JSON.stringify({
        token: session.session_token,
        hash: session.hashed_token,
      }),
    )}`;
  });

  afterAll(async () => {
    await db.del("settings:headers", "settings:filtering");
    setHeaders({ ipHeader: "", countryHeader: "", asnHeader: "" });
    setFiltering({ blockNonBrowserUA: false, requiredHeaders: [] });
  });

  test("a bad header name is refused and spaces are trimmed", async () => {
    const save = (ipHeader) =>
      admin("/server/settings/headers", { method: "PUT", body: { ipHeader } });
    expect((await save("X Real IP")).status).toBe(422);
    expect((await admin("/server/settings/headers")).status).toBe(200);
    expect((await save(" X-Real-IP ")).status).toBe(200);
    const saved = await admin("/server/settings/headers");
    expect(saved.status).toBe(200);
    expect((await saved.json()).ipHeader).toBe("X-Real-IP");
    expect((await save("")).status).toBe(200);
  });

  test("a bad header name saved by an older version is ignored", async () => {
    setHeaders({ ipHeader: "X Real IP", countryHeader: "a b", asnHeader: "" });
    const login = await call("/auth/login", {
      method: "POST",
      body: { admin_key: process.env.ADMIN_KEY },
    });
    expect(login.status).toBe(200);
  });

  test("required headers and difficulty can't break a key", async () => {
    const { siteKey } = await (
      await admin("/server/keys", {
        method: "POST",
        body: { level: "balanced", name: "h" },
      })
    ).json();
    const config = (body) =>
      admin(`/server/keys/${siteKey}/config`, { method: "PUT", body });
    const challenge = (headers) =>
      call(`/${siteKey}/challenge`, { method: "POST", headers });

    expect((await config({ difficulty: 4.5 })).status).toBe(422);
    expect((await config({ requiredHeaders: ["X Token"] })).status).toBe(422);
    expect(
      (await config({ requiredHeaders: [" X-Token "], protocol: "sha256-pow" }))
        .status,
    ).toBe(200);
    expect((await challenge()).status).toBe(403);
    expect((await challenge({ "x-token": "1" })).status).toBe(200);
    await admin(`/server/keys/${siteKey}`, { method: "DELETE" });
  });

  test("a forwarded address can carry a port", () => {
    setHeaders({ ipHeader: "X-Forwarded-For" });
    const ip = (value) =>
      getClientIp(
        new Request("http://localhost/", {
          headers: { "x-forwarded-for": value },
        }),
      );
    expect(ip("10.0.0.1, 198.51.100.7:51234")).toBe("198.51.100.7");
    expect(ip("[2001:db8::1]:443")).toBe("2001:db8::1");
    expect(ip("[2001:db8::1]")).toBe("2001:db8::1");
    expect(ip("2001:db8::1")).toBe("2001:db8::1");
    expect(ip("198.51.100.7")).toBe("198.51.100.7");
    expect(ip("198.51.100.7:x")).toBeNull();
  });
});
