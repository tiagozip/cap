import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  createHash,
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { RedisClient } from "bun";
import { SignJWT } from "jose";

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
  test.skip(`sign-in skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `signin-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.DISABLE_RATELIMIT = "true";

  const { Elysia } = await import("elysia");
  const { signInRoutes } = await import("../src/people/sign-in-routes.js");
  const { peopleRoutes } = await import("../src/people/routes.js");
  const { saveSignInSettings, sealProviderSecret } = await import(
    "../src/people/sign-in-settings.js"
  );
  const { createPerson, getPerson, makeLink, readLink } = await import(
    "../src/people/store.js"
  );
  const { cleanMail, publicMail, saveMail, sendMail } = await import(
    "../src/mail/index.js"
  );
  const { saveServerSettings } = await import("../src/server-settings.js");
  const { db } = await import("../src/db.js");

  const ORIGIN = "http://localhost:3999";
  const app = new Elysia().use(signInRoutes).use(peopleRoutes);
  const jar = new Map();
  const ask = async (method, path, body, headers = {}) => {
    const res = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(body && { "content-type": "application/json" }),
          ...(jar.size && {
            cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
          }),
          ...headers,
        },
        body: body && JSON.stringify(body),
      }),
    );
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return {
      status: res.status,
      text,
      json,
      location: res.headers.get("location"),
    };
  };
  const bearer = (data) => ({
    authorization: `Bearer ${btoa(JSON.stringify({ token: data.session_token, hash: data.hashed_token }))}`,
  });
  const waitFor = async (check) => {
    for (let i = 0; i < 100; i++) {
      if (check()) return;
      await Bun.sleep(20);
    }
    throw new Error("timed out");
  };

  const inbox = [];
  let smtp;
  let previousSignIn;

  beforeAll(async () => {
    previousSignIn = await db.get("settings:sign-in");
    await saveServerSettings({ webhookAllowPrivate: true });
    await saveSignInSettings({
      mode: "people",
      url: ORIGIN,
      password: true,
      passkeys: true,
      magicLinks: true,
    });
    await createPerson({
      email: "ana@example.com",
      name: "Ana",
      admin: true,
      joined: true,
    });
    smtp = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(socket) {
          socket.data = { mode: "command", body: "" };
          socket.write("220 test ESMTP\r\n");
        },
        data(socket, chunk) {
          const state = socket.data;
          for (const line of chunk.toString().split(/(?<=\r\n)/)) {
            if (state.mode === "body") {
              state.body += line;
              if (!state.body.endsWith("\r\n.\r\n")) continue;
              inbox.push(state.body);
              state.mode = "command";
              state.body = "";
              socket.write("250 ok\r\n");
            } else if (/^EHLO|^HELO/i.test(line))
              socket.write("250 test greets you\r\n");
            else if (/^DATA/i.test(line)) {
              state.mode = "body";
              socket.write("354 go\r\n");
            } else if (/^QUIT/i.test(line)) {
              socket.write("221 bye\r\n");
              socket.end();
            } else socket.write("250 ok\r\n");
          }
        },
      },
    });
    const { mail, error } = await cleanMail({
      service: "smtp",
      from: "Cap <cap@example.com>",
      config: { host: "127.0.0.1", port: String(smtp.port) },
    });
    expect(error).toBeUndefined();
    await saveMail(mail);
  });

  afterAll(async () => {
    smtp?.stop(true);
    if (previousSignIn == null) await db.del("settings:sign-in");
    else await db.set("settings:sign-in", previousSignIn);
    const client = new RedisClient(REDIS_URL);
    const keys = await client.send("KEYS", [`${process.env.REDIS_PREFIX}*`]);
    if (keys.length) await client.send("DEL", keys);
    client.close();
  });

  const linkIn = (raw) => {
    const text = raw.replace(/=\r\n/g, "").replace(/=3D/g, "=");
    return /http:\/\/localhost:3999(\/\w+)#([\w-]{43})/.exec(text);
  };

  describe("email links", () => {
    test("answers the same whether or not someone has the email", async () => {
      inbox.length = 0;
      const known = await ask("POST", "/auth/email", {
        email: "ana@example.com",
      });
      const unknown = await ask("POST", "/auth/email", {
        email: "bob@example.com",
      });
      const shape = ({ status, json }) => ({
        status,
        json: { ...json, token: json.token.length },
      });
      expect(shape(unknown)).toEqual(shape(known));
      expect(unknown.json.step).toBe("email");
      await waitFor(() => inbox.length);
      await Bun.sleep(100);
      expect(inbox).toHaveLength(1);
      expect(inbox[0]).toContain("To: ana@example.com");
      expect(inbox[0]).toContain("Sign in to Cap");
    });

    test("signs in once", async () => {
      const [, path, token] = linkIn(inbox[0]);
      expect(path).toBe("/link");
      const read = await ask("POST", "/auth/link/read", { token });
      expect(read.json).toMatchObject({ kind: "magic", name: "Ana" });
      const first = await ask("POST", "/auth/link", { token });
      expect(first.status).toBe(200);
      const me = await ask("GET", "/server/me", undefined, bearer(first.json));
      expect(me.json.person.email).toBe("ana@example.com");
      expect((await ask("POST", "/auth/link", { token })).status).toBe(401);
    });

    describe("codes", () => {
      const asks = async (email = "code@example.com") => {
        inbox.length = 0;
        const { json } = await ask("POST", "/auth/email", { email });
        await waitFor(() => inbox.length);
        return {
          token: json.token,
          code: /code is (\d{6})/.exec(inbox[0])[1],
          link: linkIn(inbox[0])[2],
        };
      };
      const enter = (token, code) =>
        ask("POST", "/auth/email/code", { token, code });
      const other = (code) => (code === "111111" ? "222222" : "111111");

      beforeAll(() =>
        createPerson({ email: "code@example.com", joined: true }),
      );

      test("sign in once, and cancel the link", async () => {
        const { token, code, link } = await asks();
        expect((await enter(token, other(code))).status).toBe(401);
        const first = await enter(
          token,
          `${code.slice(0, 3)} ${code.slice(3)}`,
        );
        expect(first.status).toBe(200);
        const me = await ask(
          "GET",
          "/server/me",
          undefined,
          bearer(first.json),
        );
        expect(me.json.person.email).toBe("code@example.com");
        expect((await enter(token, code)).status).toBe(401);
        expect((await ask("POST", "/auth/link", { token: link })).status).toBe(
          401,
        );
      });

      test("stop working when the link is used", async () => {
        const { token, code, link } = await asks();
        expect((await ask("POST", "/auth/link", { token: link })).status).toBe(
          200,
        );
        expect((await enter(token, code)).status).toBe(401);
      });

      test("need the browser that asked, and stop after 5 tries", async () => {
        const { token, code } = await asks();
        const stranger = (
          await ask("POST", "/auth/email", { email: "bob@example.com" })
        ).json.token;
        expect((await enter(stranger, code)).status).toBe(401);
        for (let i = 0; i < 5; i++) await enter(token, other(code));
        expect((await enter(token, code)).status).toBe(429);
      });
    });

    test("only links to the saved address, whatever the Host header says", async () => {
      inbox.length = 0;
      await ask(
        "POST",
        "/auth/email",
        { email: "ana@example.com", reset: true },
        { host: "evil.example", "x-forwarded-host": "evil.example" },
      );
      await waitFor(() => inbox.length);
      expect(inbox[0]).not.toContain("evil.example");
      expect(linkIn(inbox[0])[1]).toBe("/join");
    });

    test("stops after 5 emails to one address in an hour", async () => {
      const answers = [];
      for (let i = 0; i < 6; i++)
        answers.push(
          (await ask("POST", "/auth/email", { email: "flood@example.com" }))
            .status,
        );
      expect(answers).toEqual([200, 200, 200, 200, 200, 429]);
    });
  });

  test("email changes require a code for the new inbox and current session", async () => {
    const person = await createPerson({
      email: "original@example.com",
      joined: true,
    });
    const login = async () =>
      bearer(
        (
          await ask("POST", "/auth/link", {
            token: await makeLink(person, "magic"),
          })
        ).json,
      );
    const auth = await login();
    const other = await login();
    const update = (patch, headers = auth) =>
      ask(
        "PUT",
        "/server/me",
        { name: "Sam", email: "new@example.com", ...patch },
        headers,
      );
    expect((await update({})).json.verificationRequired).toBe(true);
    const sent = inbox.at(-1);
    expect(sent).toContain("To: new@example.com");
    const emailCode = sent.match(/confirmation code is (\d{8})/)[1];
    expect((await update({ emailCode }, other)).status).toBe(400);
    expect(
      (await update({ emailCode, email: "elsewhere@example.com" })).status,
    ).toBe(400);
    expect((await update({ emailCode: "00000000" })).status).toBe(400);
    expect((await getPerson(person.id)).email).toBe(person.email);
    expect((await getPerson(person.id)).name).toBe("");
    expect((await update({ emailCode })).json.success).toBe(true);
    expect((await getPerson(person.id)).email).toBe("new@example.com");
    expect((await getPerson(person.id)).name).toBe("Sam");
    expect(await readLink(await makeLink(person, "reset"))).toBeNull();
    const latest = await getPerson(person.id);
    expect(await readLink(await makeLink(latest, "reset"))).toBeTruthy();
  });

  describe("your own mail webhook", () => {
    test("signs what it sends, and says no to plain http", async () => {
      const bad = await cleanMail({
        service: "webhook",
        from: "cap@example.com",
        config: { url: "http://example.com/send" },
      });
      expect(bad.field).toBe("url");
      let got;
      const hook = Bun.serve({
        port: 0,
        async fetch(request) {
          got = {
            signature: request.headers.get("cap-signature"),
            body: await request.text(),
          };
          return new Response("ok");
        },
      });
      const signingSecret = "whsec_test";
      await sendMail(
        { to: "ana@example.com", subject: "Hi\r\nBcc: x@y.zz", lines: ["<b>"] },
        {
          service: "webhook",
          from: "cap@example.com",
          config: { url: `http://127.0.0.1:${hook.port}/`, signingSecret },
        },
      );
      hook.stop(true);
      const [, at, v1] = /^t=(\d+),v1=(\w+)$/.exec(got.signature);
      expect(v1).toBe(
        createHmac("sha256", signingSecret)
          .update(`${at}.${got.body}`)
          .digest("hex"),
      );
      const sent = JSON.parse(got.body);
      expect(sent.subject).toBe("Hi Bcc: x@y.zz");
      expect(sent.html).toContain("&lt;b&gt;");
    });

    test("webhooks can send alerts by email", async () => {
      const { deliver, validateWebhook } = await import(
        "../src/policy/webhooks.js"
      );
      const make = (to) =>
        validateWebhook(
          { service: "email", triggers: ["login"], config: { to } },
          undefined,
          "@instance",
        );
      for (const bad of [
        "",
        "nope",
        "a@b.example\r\nBcc: x@y.example",
        "<a@b.example>",
      ])
        expect(make(bad).error).toBeTruthy();
      const { hook, error } = make("ops@example.com, ana@example.com");
      expect(error).toBeUndefined();
      inbox.length = 0;
      const sent = await deliver(
        { ...hook, id: "mailhook" },
        {
          type: "cap.instance",
          trigger: "login",
          at: Date.now(),
          summary: "Someone signed in with the admin key",
          ip: "203.0.113.9",
        },
      );
      expect(sent.ok).toBe(true);
      expect(inbox).toHaveLength(2);
      expect(inbox[0]).toContain("To: ops@example.com");
      expect(inbox[1]).toContain("To: ana@example.com");
      expect(inbox[0]).toContain("Someone signed in with the admin key");
      expect(inbox[0]).toContain("IP: 203.0.113.9");
    });

    test("never gives a saved secret back", async () => {
      const before = await db.get("settings:email");
      const { mail } = await cleanMail({
        service: "resend",
        from: "cap@example.com",
        config: { apiKey: "re_very_secret" },
      });
      await saveMail(mail);
      expect(await db.get("settings:email")).not.toContain("re_very_secret");
      const shown = await publicMail();
      expect(JSON.stringify(shown)).not.toContain("re_very_secret");
      expect(shown.held).toEqual(["apiKey"]);
      await db.set("settings:email", before);
    });
  });

  describe("OpenID Connect", () => {
    let idp;
    let claims;
    let tokenRequest;
    const asked = {};
    const signing = generateKeyPairSync("ec", { namedCurve: "P-256" });
    let signingKey = signing.privateKey;

    beforeAll(async () => {
      idp = Bun.serve({
        port: 0,
        async fetch(request) {
          const issuer = `http://127.0.0.1:${idp.port}`;
          const { pathname } = new URL(request.url);
          if (pathname === "/.well-known/openid-configuration")
            return Response.json({
              issuer,
              authorization_endpoint: `${issuer}/authorize`,
              token_endpoint: `${issuer}/token`,
              jwks_uri: `${issuer}/keys`,
            });
          if (pathname === "/keys")
            return Response.json({
              keys: [signing.publicKey.export({ format: "jwk" })],
            });
          tokenRequest = new URLSearchParams(await request.text());
          const id_token = await new SignJWT({
            iss: issuer,
            aud: "client-1",
            exp: Date.now() / 1000 + 60,
            nonce: asked.nonce,
            ...claims,
          })
            .setProtectedHeader({ alg: "ES256" })
            .setIssuedAt()
            .sign(signingKey);
          return Response.json({ id_token });
        },
      });
      await saveSignInSettings({
        providers: [
          {
            id: "oidc-1",
            type: "oidc",
            name: "Work",
            issuer: `http://127.0.0.1:${idp.port}`,
            clientId: "client-1",
            sealed: sealProviderSecret("shh"),
            domains: [
              {
                domain: "work.example",
                access: { projects: { p1: { role: "viewer" } } },
              },
            ],
          },
        ],
      });
    });
    afterAll(() => idp?.stop(true));

    const begin = async () => {
      jar.clear();
      const start = await ask("GET", "/auth/provider/oidc-1");
      expect(start.status).toBe(302);
      const url = new URL(start.location);
      for (const [k, v] of url.searchParams) asked[k] = v;
      return `/auth/provider/oidc-1/callback?code=abc&state=${asked.state}`;
    };
    const signInWith = async (who) => {
      claims = who;
      const back = await ask("GET", await begin());
      if (back.status !== 302) return back;
      const token = back.location.split("#")[1];
      return ask("POST", "/auth/link", { token, once: true });
    };

    test("signs in someone with a matching verified email", async () => {
      const r = await signInWith({
        sub: "s1",
        email: "ana@example.com",
        email_verified: true,
      });
      expect(r.status).toBe(200);
      expect(tokenRequest.get("client_secret")).toBe("shh");
      expect(
        createHash("sha256")
          .update(tokenRequest.get("code_verifier"))
          .digest("base64url"),
      ).toBe(asked.code_challenge);
      const again = await signInWith({ sub: "s1", email: "new@example.com" });
      expect(again.status).toBe(200);
    });

    test("a changed issuer doesn't inherit old account links", async () => {
      const { personFor, unlinkProvider } = await import(
        "../src/people/providers.js"
      );
      const old = { id: "moved", type: "oidc", issuer: "https://old.example" };
      const next = { ...old, issuer: "https://new.example" };
      const ana = { subject: "1", email: "ana@example.com" };
      expect((await personFor(old, ana)).email).toBe("ana@example.com");
      expect((await personFor(old, { subject: "1" })).email).toBe(
        "ana@example.com",
      );
      expect(await personFor(next, { subject: "1" })).toBeNull();
      await unlinkProvider("moved");
      expect(await personFor(old, { subject: "1" })).toBeNull();
      expect((await personFor(next, ana)).email).toBe("ana@example.com");
      await unlinkProvider("moved");
    });

    test("turns away strangers and unverified emails", async () => {
      for (const who of [
        { sub: "s2", email: "stranger@example.com", email_verified: true },
        { sub: "s3", email: "ana@example.com", email_verified: false },
        { sub: "s4", email: "ana@example.com" },
        { sub: "s5", email: "ana@example.com", email_verified: true },
      ])
        expect((await signInWith(who)).status).toBe(403);
    });

    test("requires a signature from the issuer's published keys", async () => {
      signingKey = generateKeyPairSync("ec", {
        namedCurve: "P-256",
      }).privateKey;
      try {
        expect((await signInWith({ sub: "s1" })).status).toBe(502);
      } finally {
        signingKey = signing.privateKey;
      }
    });

    test("turns away answers meant for someone else", async () => {
      const good = { email: "ana@example.com", email_verified: true };
      for (const who of [
        { ...good, sub: "s1", nonce: "other" },
        { ...good, sub: "s1", aud: "client-2" },
        { ...good, sub: "s1", iss: "https://evil.example" },
        { ...good, sub: "s1", exp: Date.now() / 1000 - 600 },
      ])
        expect((await signInWith(who)).status).toBe(502);
    });

    test("needs the browser that started, and works once", async () => {
      claims = { sub: "s1" };
      const callback = await begin();
      const cookies = new Map(jar);
      jar.clear();
      expect((await ask("GET", callback)).status).toBe(400);
      for (const [k, v] of cookies) jar.set(k, v);
      const back = await ask("GET", callback);
      expect(back.status).toBe(302);
      const token = back.location.split("#")[1];
      const mine = new Map(jar);
      jar.clear();
      expect(
        (await ask("POST", "/auth/link", { token, once: true })).status,
      ).toBe(401);
      for (const [k, v] of mine) jar.set(k, v);
      expect((await ask("POST", "/auth/link", { token })).status).toBe(401);
      expect(
        (await ask("POST", "/auth/link", { token, once: true })).status,
      ).toBe(200);
      for (const [k, v] of cookies) jar.set(k, v);
      expect((await ask("GET", callback)).status).toBe(400);
    });

    test("connecting needs the same user, and never matches by email", async () => {
      const { connectProvider, personFor } = await import(
        "../src/people/providers.js"
      );
      const { createPerson, personByEmail } = await import(
        "../src/people/store.js"
      );
      const gitHub = { id: "link-1", type: "github" };
      const ana = await personByEmail("ana@example.com");
      const bo = await createPerson({ email: "bo-link@example.com" });
      const who = { subject: "77", email: "ana@example.com" };
      expect(await connectProvider(gitHub, who, bo)).toBeNull();
      expect((await personFor(gitHub, who)).id).toBe(bo.id);
      expect(await connectProvider(gitHub, who, bo)).toBeNull();
      expect(await connectProvider(gitHub, who, ana)).toBe("taken");
      expect(await connectProvider(gitHub, { ...who, subject: "78" }, bo)).toBe(
        "another",
      );
    });

    test("the connect flow ends with the session that began it", async () => {
      const { startProvider } = await import("../src/people/providers.js");
      const { signInSettings } = await import(
        "../src/people/sign-in-settings.js"
      );
      const { createPerson } = await import("../src/people/store.js");
      const { db } = await import("../src/db.js");
      const [provider] = (await signInSettings()).providers;
      const cy = await createPerson({ email: "cy-link@example.com" });
      const session = "connect-session";
      const go = async (sub) => {
        const { url, state } = await startProvider(
          provider,
          "http://127.0.0.1",
          { person: cy.id, gen: cy.gen, session },
        );
        for (const [k, v] of new URL(url).searchParams) asked[k] = v;
        claims = { sub };
        jar.clear();
        jar.set("cap_signin", state);
        return ask(
          "GET",
          `/auth/provider/oidc-1/callback?code=abc&state=${state}`,
        );
      };
      expect((await go("cy-sub")).status).toBe(400);
      await db.set(`session:${session}`, "{}");
      expect((await go("s1")).status).toBe(409);
      const done = await go("cy-sub");
      expect(done.status).toBe(302);
      expect(done.location).toBe("http://127.0.0.1/settings/profile");
      expect((await signInWith({ sub: "cy-sub" })).status).toBe(200);
      await db.del(`session:${session}`);
    });

    test("a provider that is switched off signs nobody in", async () => {
      const { signInSettings } = await import(
        "../src/people/sign-in-settings.js"
      );
      const { providers } = await signInSettings();
      const back = await begin();
      await saveSignInSettings({
        providers: providers.map((p) => ({ ...p, off: true })),
      });
      expect((await ask("GET", "/auth/provider/oidc-1")).status).not.toBe(302);
      expect((await ask("GET", back)).status).not.toBe(302);
      await saveSignInSettings({ providers });
      expect((await ask("GET", "/auth/provider/oidc-1")).status).toBe(302);
    });

    test("lets an allowed domain in with the access you picked", async () => {
      const r = await signInWith({
        sub: "s9",
        email: "sam@work.example",
        email_verified: true,
        name: "Sam",
      });
      expect(r.status).toBe(200);
      const me = await ask("GET", "/server/me", undefined, bearer(r.json));
      expect(me.json).toMatchObject({
        admin: false,
        person: { name: "Sam", email: "sam@work.example" },
      });
      expect(
        (
          await signInWith({
            sub: "s10",
            email: "x@sub.work.example",
            email_verified: true,
          })
        ).status,
      ).toBe(403);
    });
  });

  describe("passkeys", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const id = randomBytes(32);
    const b64 = (v) => Buffer.from(v).toString("base64url");
    const clientData = (type, challenge, origin = ORIGIN) =>
      Buffer.from(
        JSON.stringify({ type, challenge, origin, crossOrigin: false }),
      );
    const authData = (
      flags,
      count,
      extra = Buffer.alloc(0),
      rp = "localhost",
    ) => {
      const counter = Buffer.alloc(4);
      counter.writeUInt32BE(count);
      return Buffer.concat([
        createHash("sha256").update(rp).digest(),
        Buffer.from([flags]),
        counter,
        extra,
      ]);
    };
    const attested = Buffer.concat([
      Buffer.alloc(16),
      Buffer.from([0, 32]),
      id,
      Buffer.alloc(8),
    ]);
    const assertion = (
      challenge,
      { count = 2, flags = 5, origin, rp, key } = {},
    ) => {
      const client = clientData("webauthn.get", challenge, origin);
      const data = authData(flags, count, undefined, rp);
      return {
        id: b64(id),
        response: {
          clientDataJSON: b64(client),
          authenticatorData: b64(data),
          signature: b64(
            sign(
              "sha256",
              Buffer.concat([
                data,
                createHash("sha256").update(client).digest(),
              ]),
              key ?? privateKey,
            ),
          ),
        },
      };
    };
    const challenge = async () =>
      (await ask("POST", "/auth/passkey/options")).json.challenge;

    test("an invite can set one up", async () => {
      jar.clear();
      const invited = await createPerson({
        email: "kim@example.com",
        access: { all: { role: "viewer" } },
      });
      const token = await makeLink(invited, "invite");
      const { json } = await ask("POST", "/auth/link/read", { token });
      const r = await ask("POST", "/auth/link", {
        token,
        name: "Kim",
        passkey: {
          id: b64(id),
          name: "Laptop",
          response: {
            clientDataJSON: b64(
              clientData("webauthn.create", json.passkey.challenge),
            ),
            authenticatorData: b64(authData(0x45, 1, attested)),
            publicKey: b64(publicKey.export({ format: "der", type: "spki" })),
            publicKeyAlgorithm: -7,
          },
        },
      });
      expect(r.status).toBe(200);
      const saved = await getPerson(invited.id);
      expect(saved).toMatchObject({ name: "Kim", password: null });
      expect(saved.passkeys).toHaveLength(1);
    });

    test("signs in, and refuses anything off", async () => {
      const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
      for (const wrong of [
        { origin: "http://localhost:4000" },
        { rp: "evil.example" },
        { flags: 1 },
        { flags: 4 },
        { count: 1 },
        { key: other.privateKey },
      ]) {
        const body = assertion(await challenge(), wrong);
        expect((await ask("POST", "/auth/passkey", body)).status).toBe(401);
        await db.send("DEL", await db.send("KEYS", ["auth:*"]));
      }
      const body = assertion(await challenge());
      expect((await ask("POST", "/auth/passkey", body)).status).toBe(200);
      expect((await ask("POST", "/auth/passkey", body)).status).toBe(401);
      const made = assertion(b64(randomBytes(32)), { count: 9 });
      expect((await ask("POST", "/auth/passkey", made)).status).toBe(401);
    });

    test("can't be removed while it's the only way in", async () => {
      await db.send("DEL", await db.send("KEYS", ["auth:*"]));
      const body = assertion(await challenge(), { count: 20 });
      const { json } = await ask("POST", "/auth/passkey", body);
      const auth = bearer(json);
      const path = `/server/me/passkeys/${b64(id)}`;
      expect((await ask("DELETE", path, undefined, auth)).status).toBe(409);
      expect(
        (
          await ask(
            "PUT",
            "/server/me/password",
            { password: "long enough now" },
            auth,
          )
        ).status,
      ).toBe(200);
      await saveSignInSettings({ password: false });
      expect((await ask("DELETE", path, undefined, auth)).status).toBe(409);
      const me = await ask("GET", "/server/me", undefined, auth);
      expect(me.json.person.passwordEnabled).toBe(false);
      await saveSignInSettings({ password: true });
      expect((await ask("DELETE", path, undefined, auth)).status).toBe(200);
    });
  });
}
