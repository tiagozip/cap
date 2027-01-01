import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const ADMIN_KEY = "two-factor-test-admin-key-0123456789";
const PREFIX = `twofactortest:${process.pid}:`;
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
  const mails = [];
  let smtp;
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
    await clear("rl:*");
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
  const tokenOf = ({ link }) =>
    /join#([\w-]{43})/.exec(link ?? mails.at(-1))[1];
  const join2 = async (email) => {
    const made = await api(root, "POST", "/people", { email, admin: true });
    const r = await call(null, "POST", "/auth/link", {
      token: tokenOf(made.json),
      password: PASSWORD,
    });
    expect(r.status).toBe(200);
    return { id: made.json.id, session: bearer(r.json) };
  };
  const password = (email) =>
    call(null, "POST", "/auth/password", { email, password: PASSWORD });
  const finish = (token, code) =>
    call(null, "POST", "/auth/code", { token, code });

  beforeAll(async () => {
    ({ totp, currentStep } = await import("../src/people/two-factor.js"));
    smtp = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open: (s) => {
          s.data = { text: "" };
          s.write("220 test\r\n");
        },
        data: (s, chunk) => {
          for (const line of chunk.toString().split(/(?<=\r\n)/)) {
            if (s.data.body) {
              s.data.text += line;
              if (!s.data.text.endsWith("\r\n.\r\n")) continue;
              mails.push(s.data.text.replace(/=\r\n/g, ""));
              s.data = { text: "" };
              s.write("250 ok\r\n");
            } else if (/^DATA/i.test(line)) {
              s.data.body = true;
              s.write("354 go\r\n");
            } else s.write(/^QUIT/i.test(line) ? "221 bye\r\n" : "250 ok\r\n");
          }
        },
      },
    });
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
    const on = await api(root, "PUT", "/settings/sign-in", {
      password: true,
      magicLinks: false,
      url: base,
    });
    expect(on.status).toBe(200);
    await api(root, "PUT", "/settings/server", { webhookAllowPrivate: true });
    const mail = await api(root, "PUT", "/settings/email", {
      service: "smtp",
      from: "Cap <cap@example.com>",
      config: { host: "127.0.0.1", port: String(smtp.port) },
    });
    expect(mail.status).toBe(200);
  });

  afterAll(async () => {
    smtp?.stop(true);
    proc?.kill();
    await proc?.exited;
    rmSync(dir, { recursive: true, force: true });
    await clear("*");
    redis.close();
  });

  afterEach(forget);

  test("makes the codes from the RFC 6238 test values", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(totp(secret, 1)).toBe("287082");
    expect(totp(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totp(secret, Math.floor(20000000000 / 30))).toBe("353130");
  });

  test("a password alone gives no session", async () => {
    const { session } = await join2("one@example.com");
    const { secret } = await turnOn(session);
    expect((await api(session, "GET", "/me")).json.twoFactor).toEqual({
      on: true,
      app: true,
      email: false,
      codesLeft: 10,
    });
    const first = await password("one@example.com");
    expect(first.status).toBe(200);
    expect(first.json.step).toBe("code");
    expect(first.json.session_token).toBeUndefined();
    expect((await finish(first.json.token, "000000")).status).toBe(403);
    const code = codeFor(secret);
    const done = await finish(first.json.token, code);
    expect(done.status).toBe(200);
    expect((await api(bearer(done.json), "GET", "/me")).status).toBe(200);
    expect((await finish(first.json.token, code)).status).toBe(410);
    const again = await password("one@example.com");
    expect((await finish(again.json.token, code)).status).toBe(403);
  });

  test("a recovery code works once, and new ones replace the old", async () => {
    const { session } = await join2("two@example.com");
    const { secret, codes } = await turnOn(session);
    expect(new Set(codes).size).toBe(10);
    const first = await password("two@example.com");
    expect(
      (await finish(first.json.token, codes[0].toUpperCase())).status,
    ).toBe(200);
    const again = await password("two@example.com");
    expect((await finish(again.json.token, codes[0])).status).toBe(403);
    expect((await api(session, "GET", "/me")).json.twoFactor.codesLeft).toBe(9);
    const fresh = await api(session, "POST", "/me/two-factor/codes", {
      code: codeFor(secret),
    });
    expect(fresh.json.codes).toHaveLength(10);
    expect((await finish(again.json.token, codes[1])).status).toBe(403);
    expect((await finish(again.json.token, fresh.json.codes[1])).status).toBe(
      200,
    );
  });

  test("guessing stops after 10 tries, but recovery codes keep working", async () => {
    const { session } = await join2("three@example.com");
    const { secret, codes } = await turnOn(session);
    const { token } = (await password("three@example.com")).json;
    for (let i = 0; i < 10; i++) {
      await finish(token, "000000");
      await clear("auth:*");
    }
    expect((await finish(token, codeFor(secret))).status).toBe(429);
    expect((await finish(token, codes[3])).status).toBe(200);
    await forget();
  });

  test("a reset link can't be used to skip the code", async () => {
    const { id, session } = await join2("four@example.com");
    const { codes } = await turnOn(session);
    const made = await api(root, "POST", `/people/${id}/link`);
    const token = tokenOf(made.json);
    const read = await call(null, "POST", "/auth/link/read", { token });
    expect(read.json.code).toBe(true);
    const use = (code) =>
      call(null, "POST", "/auth/link", { token, password: PASSWORD, code });
    expect((await use()).status).toBe(403);
    expect((await use("000000")).status).toBe(403);
    expect((await use(codes[0])).status).toBe(200);
  });

  test("turning it off needs a code", async () => {
    const { session } = await join2("five@example.com");
    const { codes } = await turnOn(session);
    const off = (code) => api(session, "POST", "/me/two-factor/off", { code });
    expect((await off("000000")).status).toBe(403);
    expect((await off(codes[0])).status).toBe(200);
    expect(
      (await password("five@example.com")).json.session_token,
    ).toBeString();
  });

  const mailed = () => /code is (\d{6})/.exec(mails.at(-1))[1];
  const other = (code) => (code === "000000" ? "111111" : "000000");
  const turnOnEmail = async (session) => {
    const asked = await api(session, "POST", "/me/two-factor/email", {});
    expect(asked.status).toBe(200);
    const on = await api(session, "POST", "/me/two-factor/email", {
      code: mailed(),
    });
    expect(on.status).toBe(200);
    return on.json.codes;
  };

  test("a code by email can be the second step", async () => {
    const { session } = await join2("mail@example.com");
    const asked = await api(session, "POST", "/me/two-factor/email", {});
    expect(asked.json.email).toBe("mail@example.com");
    const first = mailed();
    const turn = (code) =>
      api(session, "POST", "/me/two-factor/email", { code });
    expect((await turn(other(first))).status).toBe(403);
    const on = await turn(first);
    expect(on.json.codes).toHaveLength(10);

    const begun = await password("mail@example.com");
    expect(begun.json).toMatchObject({ step: "code", ways: ["email"] });
    expect(begun.json.session_token).toBeUndefined();
    const { token } = begun.json;
    const send = (t) => call(null, "POST", "/auth/code/email", { token: t });
    expect((await send("nope")).status).toBe(410);
    expect((await send(token)).json.email).toBe("mail@example.com");
    const code = mailed();
    expect((await finish(token, other(code))).status).toBe(403);
    const second = await password("mail@example.com");
    expect((await finish(second.json.token, code)).status).toBe(403);
    expect((await finish(token, code)).status).toBe(200);
    expect((await finish(token, code)).status).toBe(410);
    expect((await finish(second.json.token, on.json.codes[0])).status).toBe(
      200,
    );
    await forget();
  });

  test("email isn't offered to someone who came in by email", async () => {
    const { session } = await join2("loop@example.com");
    const { secret } = await turnOn(session);
    expect(await turnOnEmail(session)).toBeUndefined();
    expect((await password("loop@example.com")).json.ways).toEqual([
      "app",
      "email",
    ]);
    await api(root, "PUT", "/settings/sign-in", { magicLinks: true });
    try {
      const count = mails.length;
      await call(null, "POST", "/auth/email", { email: "loop@example.com" });
      for (let i = 0; i < 100 && mails.length === count; i++)
        await Bun.sleep(20);
      const link = /link#([\w-]{43})/.exec(mails.at(-1))[1];
      const begun = await call(null, "POST", "/auth/link", { token: link });
      expect(begun.json.ways).toEqual(["app"]);
      const { token } = begun.json;
      expect(
        (await call(null, "POST", "/auth/code/email", { token })).status,
      ).toBe(410);
      expect((await finish(token, codeFor(secret))).status).toBe(200);
    } finally {
      await api(root, "PUT", "/settings/sign-in", { magicLinks: false });
      await forget();
    }
  });

  test("a code sent to turn email on can't turn the app off", async () => {
    const { session } = await join2("mix@example.com");
    const { secret } = await turnOn(session);
    await api(session, "POST", "/me/two-factor/email", {});
    const off = (body) => api(session, "POST", "/me/two-factor/off", body);
    expect((await off({ code: mailed() })).status).toBe(403);
    expect((await api(session, "POST", "/me/two-factor/code")).status).toBe(
      409,
    );
    await turnOnEmail(session);
    await api(session, "POST", "/me/two-factor/code");
    expect((await off({ code: mailed() })).status).toBe(200);
    expect((await api(session, "GET", "/me")).json.twoFactor).toMatchObject({
      app: false,
      email: true,
      codesLeft: 10,
    });
    expect((await off({ code: codeFor(secret), email: true })).status).toBe(
      403,
    );
    await api(session, "POST", "/me/two-factor/code");
    expect((await off({ code: mailed(), email: true })).status).toBe(200);
    expect((await api(session, "GET", "/me")).json.twoFactor).toEqual({
      on: false,
    });
    await forget();
  });

  test("codes by email alone don't meet the server's requirement", async () => {
    const admin = await join2("need-admin@example.com");
    const mailOnly = await join2("need-mail@example.com");
    await turnOn(admin.session);
    await turnOnEmail(mailOnly.session);
    const set = (session, requireTwoFactor) =>
      api(session, "PUT", "/settings/sign-in", { requireTwoFactor });
    expect((await set(mailOnly.session, true)).status).toBe(409);
    expect((await set(admin.session, true)).status).toBe(200);
    try {
      const blocked = await api(mailOnly.session, "GET", "/people");
      expect(blocked.json.code).toBe("TWO_FACTOR_NEEDED");
    } finally {
      await set(root, false);
      await forget();
    }
  });

  test("a new browser sends an email once", async () => {
    const { session } = await join2("alerts@example.com");
    const on = await api(session, "PUT", "/me/security", { alerts: true });
    expect(on.status).toBe(200);
    const enter = async (ua) => {
      const before = mails.length;
      const r = await call(
        null,
        "POST",
        "/auth/password",
        { email: "alerts@example.com", password: PASSWORD },
        { "user-agent": ua },
      );
      expect(r.status).toBe(200);
      await Bun.sleep(250);
      return mails.slice(before);
    };
    const firefox =
      "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0";
    const sent = await enter(firefox);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("New sign-in");
    expect(await enter(firefox)).toHaveLength(0);
  });

  test("only another instance admin can turn it off for someone", async () => {
    const six = await join2("six@example.com");
    await turnOn(six.session);
    const at = `/people/${six.id}/two-factor`;
    expect((await api(six.session, "DELETE", at)).status).toBe(403);
    const made = await api(root, "POST", "/people", {
      email: "viewer@example.com",
      access: { all: { role: "admin" } },
    });
    const viewer = await call(null, "POST", "/auth/link", {
      token: tokenOf(made.json),
      password: PASSWORD,
    });
    expect((await api(bearer(viewer.json), "DELETE", at)).status).toBe(403);
    expect((await api(root, "DELETE", at)).status).toBe(200);
    expect((await password("six@example.com")).json.session_token).toBeString();
  });

  test("the admin key can ask for a code too", async () => {
    const { codes } = await turnOn(root);
    const first = await call(null, "POST", "/auth/login", {
      admin_key: ADMIN_KEY,
    });
    expect(first.json.step).toBe("code");
    expect(first.json.session_token).toBeUndefined();
    const done = await finish(first.json.token, codes[0]);
    expect(done.status).toBe(200);
    const off = await api(bearer(done.json), "POST", "/me/two-factor/off", {
      code: codes[1],
    });
    expect(off.status).toBe(200);
  });

  test("removing someone removes their codes", async () => {
    const { id, session } = await join2("seven@example.com");
    await turnOn(session);
    expect((await api(root, "DELETE", `/people/${id}`)).status).toBe(200);
    expect(await redis.send("KEYS", [`${PREFIX}two-factor*${id}*`])).toEqual(
      [],
    );
  });

  test("requiring codes stops everything but setup", async () => {
    const admin = await join2("rule-admin@example.com");
    const other = await join2("rule-other@example.com");
    const require = (session, on) =>
      api(session, "PUT", "/settings/sign-in", { requireTwoFactor: on });
    expect((await require(admin.session, true)).status).toBe(409);
    await turnOn(admin.session);
    expect((await require(admin.session, true)).status).toBe(200);
    try {
      const blocked = await api(other.session, "GET", "/people");
      expect(blocked.status).toBe(403);
      expect(blocked.json.code).toBe("TWO_FACTOR_NEEDED");
      expect((await api(other.session, "GET", "/mefoo")).status).not.toBe(200);
      expect((await api(other.session, "GET", "/me")).json.needsTwoFactor).toBe(
        true,
      );
      expect((await api(root, "GET", "/people")).status).toBe(200);
      const { secret } = await turnOn(other.session);
      expect((await api(other.session, "GET", "/people")).status).toBe(200);
      expect((await api(other.session, "GET", "/me")).json.needsTwoFactor).toBe(
        false,
      );
      const off = await api(other.session, "POST", "/me/two-factor/off", {
        code: codeFor(secret),
      });
      expect(off.status).toBe(409);
    } finally {
      expect((await require(root, false)).status).toBe(200);
    }
  });

  test("sessions last as long as the setting says", async () => {
    const days = async (sessionDays) => {
      await api(root, "PUT", "/settings/sign-in", { sessionDays });
      await forget();
      const { json } = await call(null, "POST", "/auth/login", {
        admin_key: ADMIN_KEY,
      });
      return Math.round((json.expires - Date.now()) / 86_400_000);
    };
    expect(await days(1)).toBe(1);
    expect(await days(90)).toBe(90);
    expect(await days(30)).toBe(30);
    const bad = await api(root, "PUT", "/settings/sign-in", { sessionDays: 0 });
    expect(bad.status).toBe(422);
  });

  test("the audit log can be kept for another time", async () => {
    const set = (auditDays) =>
      api(root, "PUT", "/settings/server", { auditDays });
    expect((await set(0)).status).toBe(200);
    expect((await api(root, "GET", "/audit")).json.days).toBe(0);
    expect((await set(-1)).status).toBe(422);
    expect((await set(90)).status).toBe(200);
    await Bun.sleep(100);
    const { json } = await api(root, "GET", "/audit?kind=settings");
    expect(json.days).toBe(90);
    expect(json.entries.map((e) => e.summary)).toContain(
      "set the audit log to be kept forever",
    );
  });

  test("instance admins can read everything about one user", async () => {
    const who = await join2("detail@example.com");
    const key = await api(who.session, "POST", "/settings/apikeys", {
      name: "Deploys",
      readonly: true,
    });
    expect(key.status).toBe(200);
    const { status, json } = await api(root, "GET", `/people/${who.id}`);
    expect(status).toBe(200);
    expect(json).toMatchObject({
      email: "detail@example.com",
      admin: true,
      hasPassword: true,
      passkeys: [],
      providers: [],
      apps: [],
      twoFactor: { on: false },
    });
    expect(json.seen).toBeGreaterThan(Date.now() - 60_000);
    expect(json.apiKeys).toHaveLength(1);
    expect(json.apiKeys[0]).toMatchObject({ name: "Deploys", readonly: true });
    expect(JSON.stringify(json)).not.toContain("$argon2");
    expect(json.password).toBeUndefined();
    await api(root, "PUT", `/people/${who.id}`, {
      admin: false,
      access: { all: { role: "admin" }, projects: {} },
    });
    expect((await api(who.session, "GET", `/people/${who.id}`)).status).toBe(
      403,
    );
    expect(
      (await api(root, "GET", "/people/00000000000000000000")).status,
    ).toBe(404);
  });
});
