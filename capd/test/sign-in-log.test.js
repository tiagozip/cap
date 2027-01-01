import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const ADMIN_KEY = "two-factor-test-admin-key-0123456789";
const PREFIX = `signinlog:twofactortest:${process.pid}:`;
const PASSWORD = "correct horse battery";

process.env.ADMIN_KEY ||= ADMIN_KEY;

let redis = null;
try {
  redis = new RedisClient(REDIS_URL);
  await redis.send("PING", []);
} catch (e) {
  redis = null;
  console.warn("[two-factor-test] redis not available, skipping:", e.message);
}

describe.skipIf(!redis)("two-factor codes", () => {
  const port = 20_000 + Math.floor(Math.random() * 12_000);
  const base = `http://127.0.0.1:${port}`;
  const dir = join(tmpdir(), `cap-two-factor-${process.pid}`);
  let proc;
  let root;
  let totp;
  let currentStep;

  const bearer = (data) =>
    btoa(
      JSON.stringify({ token: data.session_token, hash: data.hashed_token }),
    );
  const call = async (session, method, path, body, headers) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body && { "content-type": "application/json" }),
        ...(session && { authorization: `Bearer ${session}` }),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const api = (session, method, path, body, headers) =>
    call(session, method, `/server${path}`, body, headers);
  const clear = async (pattern) => {
    const keys = await redis.send("KEYS", [`${PREFIX}${pattern}`]);
    if (keys.length) await redis.send("DEL", keys);
  };
  const forget = async () => {
    await clear("two-factor-used:*");
    await clear("two-factor-tries:*");
    await clear("auth:*");
  };
  const codeFor = (secret) => totp(secret, currentStep());
  const turnOn = async (session) => {
    const setup = await api(session, "POST", "/me/two-factor/setup", {});
    expect(setup.status).toBe(200);
    expect(setup.json.uri).toContain(setup.json.secret);
    const on = await api(session, "POST", "/me/two-factor", {
      code: codeFor(setup.json.secret),
    });
    expect(on.status).toBe(200);
    await forget();
    return { secret: setup.json.secret, codes: on.json.codes };
  };
  const join2 = async (email) => {
    const made = await api(root, "POST", "/people", { email, admin: true });
    const r = await call(null, "POST", "/auth/link", {
      token: made.json.link.split("#")[1],
      password: PASSWORD,
    });
    expect(r.status).toBe(200);
    return { id: made.json.id, session: bearer(r.json) };
  };
  const _password = (email) =>
    call(null, "POST", "/auth/password", { email, password: PASSWORD });
  const _finish = (token, code) =>
    call(null, "POST", "/auth/code", { token, code });

  beforeAll(async () => {
    ({ totp, currentStep } = await import("../src/people/two-factor.js"));
    proc = Bun.spawn(["bun", "src/index.js"], {
      cwd: join(import.meta.dir, ".."),
      env: {
        ...process.env,
        REDIS_URL,
        REDIS_PREFIX: PREFIX,
        PORT: String(port),
        SERVER_HOSTNAME: "127.0.0.1",
        ADMIN_KEY,
        DATA_DIR: dir,
        HIDE_RATELIMIT_IP_WARNING: "true",
        DISABLE_RATELIMIT: "true",
        CAP_UPDATE_CHECK_URL: "http://localhost:1/x",
        CAP_ERROR_REPORTS_URL: "http://localhost:1/x",
      },
      stdout: "ignore",
      stderr: "ignore",
    });
    for (let i = 0; i < 200; i++) {
      try {
        if ((await fetch(`${base}/health/live`)).ok) break;
      } catch {}
      await Bun.sleep(50);
    }
    root = bearer(
      (await call(null, "POST", "/auth/login", { admin_key: ADMIN_KEY })).json,
    );
    const on = await api(root, "PUT", "/settings/sign-in", { password: true });
    expect(on.status).toBe(200);
  });

  afterAll(async () => {
    proc?.kill();
    await proc?.exited;
    rmSync(dir, { recursive: true, force: true });
    await clear("*");
    redis.close();
  });

  const agent = "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Firefox/145.0";
  const log = async (session, query = "") =>
    (await api(session, "GET", `/audit${query}`)).json.entries;

  test("records sign-ins, failed attempts and sign-outs with where they came from", async () => {
    const { id, session } = await join2("log@example.com");
    const { secret } = await turnOn(session);
    const sent = { "user-agent": agent };
    const attempt = (path, body) => call(null, "POST", path, body, sent);
    await attempt("/auth/password", {
      email: "log@example.com",
      password: "wrong horse battery",
    });
    await attempt("/auth/password", {
      email: "nobody@example.com",
      password: "another wrong one",
    });
    await attempt("/auth/login", { admin_key: "not-the-admin-key" });
    const step = await attempt("/auth/password", {
      email: "log@example.com",
      password: PASSWORD,
    });
    await attempt("/auth/code", { token: step.json.token, code: "000000" });
    const failed = await log(root, "?kind=failed_signins");
    expect(
      failed
        .slice(0, 4)
        .map((e) => [e.summary, e.actor.name, e.detail.reason, e.detail.tries]),
    ).toEqual([
      [
        "failed to sign in with a password",
        "log@example.com",
        "Wrong two-factor code",
        4,
      ],
      ["failed to sign in with the admin key", "", "Wrong admin key", 3],
      [
        "failed to sign in with a password",
        "nobody@example.com",
        "No user has this email",
        2,
      ],
      [
        "failed to sign in with a password",
        "log@example.com",
        "Wrong password",
        1,
      ],
    ]);
    expect(failed[0].actor.id).toBe(id);
    expect(failed[2].actor.type).toBe("unknown");
    for (const e of failed.slice(0, 4))
      expect(e.from).toMatchObject({
        ip: "127.0.0.1",
        browser: "Firefox",
        os: "Linux",
        ua: agent,
      });

    await forget();
    const code = codeFor(secret);
    const done = await call(
      null,
      "POST",
      "/auth/code",
      { token: step.json.token, code },
      sent,
    );
    expect(done.status).toBe(200);
    await call(bearer(done.json), "POST", "/server/logout", {}, sent);
    const [out, back] = await log(root, "?kind=signins");
    expect(out.summary).toBe("signed out");
    expect(out.actor.name).toBe("log@example.com");
    expect(back.summary).toBe("signed in with a password");
    expect(back.detail).toEqual({ twoFactor: true });
    expect(back.from.ip).toBe("127.0.0.1");

    const all = JSON.stringify(await log(root, "?limit=200"));
    for (const private_ of [
      PASSWORD,
      "wrong horse battery",
      "not-the-admin-key",
      step.json.token,
      done.json.session_token,
    ])
      expect(all).not.toContain(private_);
    expect(await log(root, "?q=127.0.0.1&limit=3")).toHaveLength(3);
  });

  test("names whose session was ended and shows its IP", async () => {
    const { id } = await join2("ended@example.com");
    const { json } = await api(root, "GET", "/settings/sessions");
    const theirs = json.find((s) => s.personId === id);
    expect(theirs.ip).toBe("127.0.0.1");
    await api(root, "POST", "/logout", { session: theirs.token });
    const [entry] = await log(root, "?kind=signins");
    expect(entry.summary).toStartWith("signed out ended@example.com");
  });

  test("only instance admins see where changes came from", async () => {
    const made = await api(root, "POST", "/keys", {
      name: "Log",
      level: "balanced",
    });
    const sk = made.json.siteKey;
    expect(
      (await api(root, "PUT", `/keys/${sk}/config`, { name: "Renamed" }))
        .status,
    ).toBe(200);
    await Bun.sleep(100);
    const path = `/keys/${sk}/audit`;
    const [full] = (await api(root, "GET", path)).json.entries;
    expect(full.from.ip).toBe("127.0.0.1");
    const person = await api(root, "POST", "/people", {
      email: "editor@example.com",
      access: { all: { role: "admin" }, projects: {} },
    });
    const joined = await call(null, "POST", "/auth/link", {
      token: person.json.link.split("#")[1],
      password: PASSWORD,
    });
    const editor = bearer(joined.json);
    const seen = (await api(editor, "GET", path)).json.entries;
    expect(seen.length).toBeGreaterThan(0);
    expect(JSON.stringify(seen)).not.toContain("127.0.0.1");
    expect(
      (await api(editor, "GET", `${path}?q=127.0.0.1`)).json.entries,
    ).toEqual([]);
    expect((await api(editor, "GET", "/audit")).status).toBe(403);
  });
});
