import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const ADMIN_KEY = "people-test-admin-key-0123456789abcdef";
const PREFIX = `peopletest:${process.pid}:`;
const PASSWORD = "correct horse battery";

const prng = (seed, length) => {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    state ^= seed.charCodeAt(i);
    state +=
      (state << 1) + (state << 4) + (state << 7) + (state << 8) + (state << 24);
  }
  state >>>= 0;
  let out = "";
  while (out.length < length) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    out += state.toString(16).padStart(8, "0");
  }
  return out.slice(0, length);
};
const solve = (token, { c, s, d }) =>
  Array.from({ length: c }, (_, i) => {
    const salt = prng(`${token}${i + 1}`, s);
    const target = prng(`${token}${i + 1}d`, d);
    let n = 0;
    while (
      !createHash("sha256")
        .update(salt + n)
        .digest("hex")
        .startsWith(target)
    )
      n++;
    return n;
  });

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch (e) {
  console.warn("[people-test] redis not available, skipping:", e.message);
}

describe.skipIf(!redisAvailable)("dashboard people", () => {
  const port = 20_000 + Math.floor(Math.random() * 12_000);
  const base = `http://127.0.0.1:${port}`;
  const dir = join(tmpdir(), `cap-people-${process.pid}`);
  let proc;
  let root;
  let owner;
  let shop;
  let blog;

  const bearer = (data) =>
    btoa(
      JSON.stringify({ token: data.session_token, hash: data.hashed_token }),
    );
  const call = async (session, method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body && { "content-type": "application/json" }),
        ...(session && {
          authorization: session.startsWith("Bot ")
            ? session
            : `Bearer ${session}`,
        }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, text, ...(json && { json }) };
  };
  const api = (session, method, path, body) =>
    call(session, method, `/server${path}`, body);
  const tokenOf = (link) => link.split("#")[1];
  const accept = async (link, name = "") => {
    const r = await call(null, "POST", "/auth/link", {
      token: tokenOf(link),
      password: PASSWORD,
      name,
    });
    expect(r.status).toBe(200);
    return bearer(r.json);
  };
  const invite = async (session, email, access, extra) => {
    const r = await api(session, "POST", "/people", {
      email,
      access,
      ...extra,
    });
    expect(r.text).toContain("success");
    expect(r.status).toBe(200);
    return { ...r.json, session: r.json.link && (await accept(r.json.link)) };
  };
  const project = async (name) => {
    const r = await api(root, "POST", "/keys", { level: "balanced", name });
    expect(r.status).toBe(200);
    const { json } = await api(root, "GET", "/projects");
    const projects = json.projects ?? json;
    const found = projects.find((p) =>
      p.keys.some((k) => (k.siteKey ?? k) === r.json.siteKey),
    );
    return { siteKey: r.json.siteKey, pid: found.id };
  };

  beforeAll(async () => {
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
      stdout: "pipe",
      stderr: "pipe",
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
    shop = await project("Shop");
    blog = await project("Blog");
  });

  afterAll(async () => {
    proc?.kill();
    await proc?.exited;
    rmSync(dir, { recursive: true, force: true });
    const client = new RedisClient(REDIS_URL);
    const keys = await client.send("KEYS", [`${PREFIX}*`]);
    if (keys.length) await client.send("DEL", keys);
    client.close();
  });

  test("starts with admin key only and password off", async () => {
    expect((await call(null, "GET", "/auth/options")).json).toMatchObject({
      mode: "key",
      userMethods: false,
      password: false,
      passkeys: false,
    });
    expect(
      (
        await call(null, "POST", "/auth/password", {
          email: "a@example.com",
          password: PASSWORD,
        })
      ).status,
    ).toBe(403);
  });

  test("enabling password sign-in and inviting an admin works without a mode switch", async () => {
    const on = await api(root, "PUT", "/settings/sign-in", {
      password: true,
      passkeys: true,
    });
    expect(on.status).toBe(200);
    const created = await invite(
      root,
      "Owner@Example.com",
      { projects: {} },
      { admin: true, name: "Owner" },
    );
    owner = created.session;
    const me = (await api(owner, "GET", "/me")).json;
    expect(me).toMatchObject({
      mode: "people",
      admin: true,
      person: { email: "owner@example.com", name: "Owner" },
    });
    root = owner;
  });

  test("keeps a sign-in method enabled when the proxy is off", async () => {
    const r = await api(owner, "PUT", "/settings/sign-in", {
      adminKey: "off",
      password: false,
      passkeys: false,
      magicLinks: false,
      providers: [],
    });
    expect(r.status).toBe(409);
    expect(r.json.error).toContain("sign-in method");
  });

  test("profile pictures persist through renames and can be removed", async () => {
    const picture =
      "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAABu0lEQVR4AezTMWoEMRAF0cX3P7QjgTIFjVw747eJBE3r71Txfz5+KQECUvyfDwEExATieA0gICYQx2sAATGBOF4DCIgJxPH/swEx9D2egJ1GcCcggL5HErDTCO4EBND3SAJ2GsGdgAD6HknATiO4ExBA3yMJ2GkEdwIC6HvkHwrYY90XAQIWiegkIAK/YglYJKKTgAj8iiVgkYhOAiLwK5aARSI6CYjAr1gCFonoJOAy+NPzBJwIXZ4TcBnw6XkCToQuzwm4DPj0PAEnQpfnBFwGfHqegBOhy3MCLgM+PU/AidDlOQGXAZ+ef6eA01d/0ZyAWAYBBMQE4ngNICAmEMdrAAExgTheAwiICcTxGvAeAfGXPDReA2JxBBAQE4jjNYCAmEAcrwEExATieA0gICYQx2vAUMB0nYApweE+AUOA03UCpgSH+wQMAU7XCZgSHO4TMAQ4XSdgSnC4T8AQ4HSdgCnB4T4BQ4DT9WcKmH71F+0TEMsggICYQByvAQTEBOJ4DSAgJhDHawABMYE4XgOeIyD+py+N14BYLAEExATieA0gICYQx2sAATGBOF4DCIgJxPEacBBwe/wLAAD//6iEpRYAAAAGSURBVAMAR/kAwebXsZMAAAAASUVORK5CYII=";
    const update = (patch) =>
      api(owner, "PUT", "/me", { name: "Owner", ...patch });
    expect((await update({ picture })).status).toBe(200);
    expect((await update({ name: "Renamed" })).status).toBe(200);
    expect((await api(owner, "GET", "/me")).json.person.picture).toBe(picture);
    expect(
      (await api(owner, "GET", "/people")).json.people.find(
        (p) => p.email === "owner@example.com",
      ).picture,
    ).toBe(picture);
    expect(
      (await update({ picture: "https://example.com/image" })).status,
    ).toBe(400);
    const wrongSize = Buffer.from(picture, "base64");
    wrongSize.writeUInt32BE(2000, 16);
    expect(
      (await update({ picture: wrongSize.toString("base64") })).status,
    ).toBe(400);
    expect((await update({ picture: "" })).status).toBe(200);
    expect((await api(owner, "GET", "/me")).json.person.picture).toBeFalsy();
  });

  test("signs in with a password and counts wrong ones", async () => {
    const wrong = await call(null, "POST", "/auth/password", {
      email: "owner@example.com",
      password: "not the password",
    });
    const nobody = await call(null, "POST", "/auth/password", {
      email: "nobody@example.com",
      password: "not the password",
    });
    expect(wrong.status).toBe(401);
    expect(nobody.json).toEqual(wrong.json);
    const right = await call(null, "POST", "/auth/password", {
      email: "owner@example.com",
      password: PASSWORD,
    });
    expect(right.status).toBe(200);
  });

  test("an invite works once", async () => {
    const r = await api(owner, "POST", "/people", {
      email: "once@example.com",
      access: { all: { role: "viewer" } },
    });
    const token = tokenOf(r.json.link);
    const read = await call(null, "POST", "/auth/link/read", { token });
    expect(read.json).toMatchObject({
      kind: "invite",
      email: "once@example.com",
    });
    const session = await accept(r.json.link);
    expect((await api(session, "GET", "/me")).json.access.all.role).toBe(
      "viewer",
    );
    const again = await call(null, "POST", "/auth/link", {
      token,
      password: PASSWORD,
    });
    expect(again.status).toBe(401);
    expect((await api(owner, "DELETE", `/people/${r.json.id}`)).status).toBe(
      200,
    );
  });

  test("personal sign-out stays scoped even for an admin", async () => {
    const { session } = await invite(owner, "browsers@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const mine = (await api(session, "GET", "/settings/sessions")).json;
    expect(mine).toHaveLength(1);
    const id = (await api(session, "GET", "/me")).json.person.id;
    expect(mine[0]).toMatchObject({ current: true, personId: id });
    const all = (await api(owner, "GET", "/settings/sessions")).json;
    const other = all.find((s) => s.personId === id);
    expect(other).toMatchObject({ current: false, token: mine[0].token });
    const target = { session: other.token };
    expect(
      (await api(owner, "POST", "/logout", { ...target, own: true })).status,
    ).toBe(404);
    expect(
      (
        await api(session, "POST", "/logout", {
          session: all.find((s) => s.current).token,
        })
      ).status,
    ).toBe(404);
    expect((await api(session, "GET", "/me")).status).toBe(200);
    expect((await api(owner, "POST", "/logout", target)).json.success).toBe(
      true,
    );
    expect((await api(session, "GET", "/me")).status).toBe(401);
    expect((await api(owner, "GET", "/me")).status).toBe(200);
  });

  test("people only see their projects", async () => {
    const { session } = await invite(owner, "editor@example.com", {
      projects: { [shop.pid]: { role: "editor" } },
    });
    const me = (await api(session, "GET", "/me")).json;
    expect(me.access.all).toBeNull();
    expect(me.access.projects[shop.pid].role).toBe("editor");
    const keys = (await api(session, "GET", "/keys")).json;
    const seen = JSON.stringify(keys);
    expect(seen).toContain(shop.siteKey);
    expect(seen).not.toContain(blog.siteKey);
    const projects = (await api(session, "GET", "/projects")).text;
    expect(projects).toContain(shop.siteKey);
    expect(projects).not.toContain(blog.siteKey);
    expect((await api(session, "GET", `/keys/${shop.siteKey}`)).status).toBe(
      200,
    );
    expect((await api(session, "GET", `/keys/${blog.siteKey}`)).status).toBe(
      403,
    );
    expect(
      (
        await api(session, "PUT", `/keys/${shop.siteKey}/config`, {
          name: "Shop 2",
        })
      ).status,
    ).toBe(200);
    expect((await api(session, "DELETE", `/keys/${shop.siteKey}`)).status).toBe(
      403,
    );
    expect((await api(session, "GET", "/people")).status).toBe(403);
    expect((await api(session, "GET", "/settings/server")).status).toBe(403);
    expect((await api(session, "GET", "/settings/sign-in")).status).toBe(403);
    expect((await api(session, "GET", "/settings/email")).status).toBe(403);
    expect((await api(session, "GET", "/audit")).status).toBe(403);
    expect(
      (await api(session, "POST", "/projects", { name: "New" })).status,
    ).toBe(403);
  });

  test("viewers can't change anything or read secrets", async () => {
    const { session } = await invite(owner, "viewer@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const at = `/keys/${shop.siteKey}`;
    expect((await api(session, "GET", `${at}/events`)).status).toBe(200);
    expect((await api(session, "GET", `${at}/rules`)).status).toBe(200);
    expect((await api(session, "GET", `${at}/secret`)).status).toBe(403);
    expect((await api(session, "GET", `${at}/events/export`)).status).toBe(403);
    expect((await api(session, "GET", `${at}/events?q=1.2.3.4`)).status).toBe(
      403,
    );
    expect(
      (await api(session, "GET", `${at}/events?f=ip:1.2.3.4`)).status,
    ).toBe(403);
    expect(
      (await api(session, "PUT", `${at}/config`, { name: "x" })).status,
    ).toBe(403);
    expect(
      (await api(session, "PUT", `${at}/rules`, { rules: [] })).status,
    ).toBe(403);
    expect((await api(session, "POST", `${at}/rotate-secret`)).status).toBe(
      403,
    );
  });

  const readRoutes = async () => {
    process.env.ADMIN_KEY ||= ADMIN_KEY;
    const { createApp } = await import("../src/app.js");
    return createApp({}, { docs: false })
      .routes.filter((r) => r.path.startsWith("/server/") && r.method === "GET")
      .map((r) => r.path.replace(/\/$/, ""));
  };
  const NEEDS_QUERY = {
    "/server/keys/:siteKey/bots/:id/sources": "by=ip",
    "/server/keys/:siteKey/user-groups": "by=country",
  };
  const readAll = async (session, paths, params) => {
    const answers = new Map();
    const waiting = [...paths];
    const readOne = async (path) => {
      const url = path.replace(/:\w+/g, (name) =>
        encodeURIComponent(params(name, path)),
      );
      const query = NEEDS_QUERY[path] ? `?${NEEDS_QUERY[path]}` : "";
      const res = await fetch(`${base}${url}${query}`, {
        headers: { authorization: `Bearer ${session}` },
        signal: AbortSignal.timeout(10_000),
      });
      answers.set(path, { status: res.status, text: await res.text() });
    };
    const reader = async () => {
      while (waiting.length) await readOne(waiting.pop());
    };
    await Promise.all(Array.from({ length: 16 }, reader));
    return answers;
  };

  test("no route is open to someone without a decision", async () => {
    const { session } = await invite(owner, "nothing@example.com", {
      projects: {
        [shop.pid]: {
          role: "viewer",
          areas: { events: 0, rules: 0, accounts: 0, keys: 0 },
        },
      },
    });
    const paths = await readRoutes();
    expect(paths.length).toBeGreaterThan(100);
    const values = {
      ":siteKey": shop.siteKey,
      ":pid": shop.pid,
      ":kind": "user",
      ":id": "a".repeat(22),
    };
    const answers = await readAll(
      session,
      paths,
      (name) => values[name] ?? "0".repeat(16),
    );
    const open = [...answers]
      .filter(([, { status }]) => ![403, 404].includes(status))
      .map(([path]) => path);
    expect(open.sort()).toEqual([
      "/server/about",
      "/server/api-docs",
      "/server/docs",
      "/server/keys",
      "/server/keys/:siteKey",
      "/server/keys/activity",
      "/server/lists",
      "/server/me",
      "/server/oauth/grants",
      "/server/policy/catalog",
      "/server/projects",
      "/server/settings/analytics",
      "/server/settings/apikeys",
      "/server/settings/assets",
      "/server/settings/cors",
      "/server/settings/filtering",
      "/server/settings/headers",
      "/server/settings/ipdb",
      "/server/settings/ratelimit",
      "/server/settings/sessions",
    ]);
  }, 60_000);

  test("hides emails, names and IPs from people who can't see them", async () => {
    const PII = {
      email: "zebrafish.quokka@mail.example",
      username: "zebrafishquokka",
      phone: "+351912345678",
      ip: "198.51.100.77",
      name: "Zebulon Quokkason",
      note: "Quokkason called twice",
    };
    const made = await api(owner, "POST", "/keys", {
      level: "balanced",
      name: "Private",
    });
    const { siteKey, secretKey } = made.json;
    const listed = (await api(owner, "GET", "/projects")).json;
    const { id: pid } = (listed.projects ?? listed).find((p) =>
      p.keys.some((k) => (k.siteKey ?? k) === siteKey),
    );
    const at = `/keys/${siteKey}`;
    await api(owner, "PUT", "/settings/headers", {
      ipHeader: "x-forwarded-for",
      countryHeader: "",
      asnHeader: "",
    });
    const config = await api(owner, "PUT", `${at}/config`, {
      protocol: "sha256-pow",
      challengeCount: 1,
      difficulty: 1,
      instrumentation: false,
      behavior: "off",
      account: { enabled: true },
    });
    expect(config.status).toBe(200);
    const list = await api(owner, "POST", "/lists", {
      name: "Watched",
      project: pid,
      items: [
        { kind: "ip", value: PII.ip, note: PII.note },
        { kind: "email", value: PII.email },
      ],
    });
    expect(list.status).toBe(200);
    const site = (path, body) =>
      fetch(`${base}/${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": PII.ip,
          "user-agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/149.0.0.0 Safari/537.36",
        },
        body: JSON.stringify(body),
      }).then((r) => r.json());
    const synced = await site(`${siteKey}/accounts/sync`, {
      secret: secretKey,
      accounts: [
        {
          id: "u-42",
          emails: [PII.email],
          usernames: [PII.username],
          phones: [PII.phone],
          name: PII.name,
        },
        { id: "u-43", usernames: [PII.username] },
        { id: "u-44", phones: [PII.phone] },
      ],
    });
    expect(synced.success).toBe(true);
    for (const [id, event] of [
      ["u-42", "signup"],
      ["u-42", "login"],
      ["u-43", "login"],
      ["u-44", "login"],
    ]) {
      const { token, challenge } = await site(`${siteKey}/challenge`, {});
      const redeemed = await site(`${siteKey}/redeem`, {
        token,
        solutions: solve(token, challenge),
      });
      expect(redeemed.success).toBe(true);
      const verified = await site(`${siteKey}/siteverify`, {
        secret: secretKey,
        response: redeemed.token,
        account: { id, event },
      });
      expect(verified.success).toBe(true);
    }
    await api(owner, "POST", `${at}/review/u-42`, {
      decision: "watch",
      note: PII.note,
    });
    let events = [];
    for (let i = 0; i < 60 && !events.length; i++) {
      await Bun.sleep(100);
      events =
        (await api(owner, "GET", `${at}/events?range=24h`)).json.events ?? [];
    }
    expect(events.length).toBeGreaterThan(0);
    const { session } = await invite(owner, "blind@example.com", {
      projects: { [pid]: { role: "viewer" } },
    });
    const paths = (await readRoutes()).filter(
      (p) => p !== "/server/audit" && !p.startsWith("/server/people"),
    );
    const params = (name, path) => {
      if (name === ":siteKey") return siteKey;
      if (name === ":pid") return pid;
      if (name === ":kind") return "ip";
      if (name === ":account") return "u-42";
      if (name === ":ip") return PII.ip;
      if (path.includes("/events/:id")) return events[0].id;
      if (path.includes("/lists/:id")) return list.json.id;
      if (name === ":fp") return events[0].fp ?? "abc";
      return "a".repeat(22);
    };
    const [seen, hidden] = await Promise.all([
      readAll(owner, paths, params),
      readAll(session, paths, params),
    ]);
    const all = [...seen.values()].map((a) => a.text).join("\n");
    const missing = Object.entries(PII).filter(([, v]) => !all.includes(v));
    expect(missing.map(([k]) => k)).toEqual([]);
    const leaks = [...hidden].flatMap(([path, { text }]) =>
      Object.entries(PII)
        .filter(([, v]) => text.toLowerCase().includes(v.toLowerCase()))
        .map(([k]) => `${path} ${k}`),
    );
    expect(leaks).toEqual([]);
    const answered = [...hidden].filter(([, a]) => a.status === 200).length;
    expect(answered).toBeGreaterThan(50);

    for (const where of [
      { $and: [{ field: "ip", op: "eq", value: PII.ip }] },
      { $and: [{ field: "ip", op: "neq", value: "192.0.2.1" }] },
      { $and: [{ $or: [{ field: "ip", op: "contains", value: "1" }] }] },
      { $or: [{ field: "account_label", op: "contains", value: "zebra" }] },
    ])
      expect(
        (
          await api(session, "POST", `${at}/explore`, {
            filters: where,
          })
        ).status,
      ).toBe(403);
    for (const query of [
      "f=ip:198.51.100.77",
      "f=-ip:198.51.100.77",
      "q=zebra",
      "f=browser:Chrome&f=ip:198.51.100.77",
    ])
      expect(
        (await api(session, "GET", `${at}/events?range=24h&${query}`)).status,
      ).toBe(403);
    expect(
      (await api(session, "GET", `${at}/users/zebrafish.quokka%40mail.example`))
        .status,
    ).toBe(403);
  }, 60_000);

  test("someone limited to one key gets only that key", async () => {
    const r = await api(owner, "POST", "/keys", {
      level: "balanced",
      name: "Shop two",
      project: shop.pid,
    });
    const { session } = await invite(owner, "one@example.com", {
      projects: { [shop.pid]: { role: "editor", keys: [r.json.siteKey] } },
    });
    expect(
      (await api(session, "GET", `/keys/${r.json.siteKey}/events`)).status,
    ).toBe(200);
    expect(
      (await api(session, "GET", `/keys/${r.json.siteKey}/lists`)).status,
    ).toBe(403);
    expect(
      (await api(session, "GET", `/keys/${shop.siteKey}/events`)).status,
    ).toBe(403);
  });

  test("project admins can't reach past their project", async () => {
    const boss = await invite(owner, "boss@example.com", {
      projects: { [shop.pid]: { role: "admin" } },
    });
    const s = boss.session;
    for (const body of [
      { email: "x@example.com", admin: true },
      { email: "x@example.com", access: { all: { role: "viewer" } } },
      {
        email: "x@example.com",
        access: { projects: { [blog.pid]: { role: "viewer" } } },
      },
    ])
      expect((await api(s, "POST", "/people", body)).status).toBe(403);
    expect(
      (
        await api(s, "PUT", `/people/${boss.id}/projects/${blog.pid}`, {
          grant: { role: "admin" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api(s, "PUT", `/people/${boss.id}`, {
          access: { all: { role: "admin" } },
        })
      ).status,
    ).toBe(403);
    const me = (await api(owner, "GET", "/me")).json.person.id;
    for (const [method, path, body] of [
      ["DELETE", `/people/${me}`],
      ["POST", `/people/${me}/link`],
      ["POST", `/people/${me}/sign-out`],
      ["PUT", `/people/${me}`, { disabled: true }],
      ["PUT", `/people/${me}/projects/${shop.pid}`, { grant: null }],
    ])
      expect((await api(s, method, path, body)).status).toBe(403);

    const both = await api(owner, "POST", "/people", {
      email: "both@example.com",
      access: {
        projects: {
          [shop.pid]: { role: "viewer" },
          [blog.pid]: { role: "admin" },
        },
      },
    });
    expect((await api(s, "POST", `/people/${both.json.id}/link`)).status).toBe(
      403,
    );
    const seen = (await api(s, "GET", "/people")).json.people.find(
      (p) => p.id === both.json.id,
    );
    expect(Object.keys(seen.access.projects)).toEqual([shop.pid]);

    const joined = await invite(s, "mine@example.com", {
      projects: { [shop.pid]: { role: "editor" } },
    });
    expect((await api(s, "POST", `/people/${joined.id}/link`)).status).toBe(
      403,
    );
    const pending = await api(s, "POST", "/people", {
      email: "pending@example.com",
      access: { projects: { [shop.pid]: { role: "viewer" } } },
    });
    await api(owner, "PUT", `/people/${pending.json.id}/projects/${blog.pid}`, {
      grant: { role: "admin" },
    });
    const old = await call(null, "POST", "/auth/link", {
      token: tokenOf(pending.json.link),
      password: PASSWORD,
    });
    expect(old.status).toBe(401);
  });

  test("webhooks can't carry visitor details to someone they're hidden from", async () => {
    const { session } = await invite(owner, "nopii@example.com", {
      projects: { [shop.pid]: { role: "editor", areas: { personal: false } } },
    });
    const hook = {
      service: "email",
      triggers: ["block"],
      config: { to: "a@b.example" },
    };
    const at = `/keys/${shop.siteKey}/webhooks`;
    expect((await api(session, "POST", at, hook)).status).toBe(403);
    expect((await api(owner, "POST", at, hook)).status).toBe(200);
  });

  test("the sign-in proxy only trusts the email header you chose", async () => {
    await invite(owner, "low@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const secret = (await api(owner, "POST", "/settings/proxy-auth/secret"))
      .json.secret;
    const save = (body) => api(owner, "PUT", "/settings/proxy-auth", body);
    expect((await save({ mode: "allow" })).status).toBe(422);
    expect(
      (await save({ mode: "allow", emailHeader: "Authorization" })).status,
    ).toBe(422);
    expect(
      (await save({ mode: "allow", emailHeader: "X-Auth-Request-Email" }))
        .status,
    ).toBe(200);
    const proxied = (headers) =>
      fetch(`${base}/auth/proxy`, {
        method: "POST",
        headers: { "x-cap-proxy-secret": secret, ...headers },
      });
    const who = async (res) =>
      (await api(bearer(await res.json()), "GET", "/me")).json.person.email;
    const ownerEmail = (await api(owner, "GET", "/me")).json.person.email;
    const spoofed = await proxied({
      "x-auth-request-email": "low@example.com",
      "remote-email": ownerEmail,
      "remote-user": ownerEmail,
    });
    expect(await who(spoofed)).toBe("low@example.com");
    expect((await proxied({ "remote-email": ownerEmail })).status).toBe(403);
    expect(
      (
        await proxied({
          "x-auth-request-email": `low@example.com, ${ownerEmail}`,
        })
      ).status,
    ).toBe(403);
    expect(
      (await proxied({ "x-auth-request-email": "stranger@example.com" }))
        .status,
    ).toBe(403);
    expect((await save({ mode: "off" })).status).toBe(200);
  });

  test("a project admin can't pull back a key that left", async () => {
    const den = await project("Den");
    const more = await api(owner, "POST", "/keys", {
      level: "balanced",
      name: "Second",
      project: den.pid,
    });
    expect(more.status).toBe(200);
    const boss = await invite(owner, "boss-den@example.com", {
      projects: { [den.pid]: { role: "admin" } },
    });
    const out = await api(
      owner,
      "DELETE",
      `/projects/${den.pid}/keys/${den.siteKey}`,
    );
    expect(out.status).toBe(200);
    const pull = await api(boss.session, "POST", `/projects/${den.pid}/keys`, {
      siteKey: den.siteKey,
      discard: true,
    });
    expect(pull.status).toBe(403);
  });

  test("an admin of all but one project can't invite someone with more", async () => {
    const most = await invite(owner, "most@example.com", {
      all: { role: "admin" },
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const more = await api(most.session, "POST", "/people", {
      email: "most2@example.com",
      access: { all: { role: "admin" } },
    });
    expect(more.status).toBe(403);
    const fine = await api(most.session, "POST", "/people", {
      email: "most3@example.com",
      access: { projects: { [blog.pid]: { role: "admin" } } },
    });
    expect(fine.status).toBe(200);
  });

  test("webhooks and share links need everything they carry", async () => {
    const hook = {
      service: "email",
      triggers: ["all"],
      config: { to: "a@b.example" },
      keys: [],
    };
    const at = `/keys/${shop.siteKey}`;
    for (const [email, grant, share] of [
      ["onekey@example.com", { role: "editor", keys: [shop.siteKey] }, 200],
      ["noev@example.com", { role: "editor", areas: { events: 0 } }, 403],
      ["noacc@example.com", { role: "editor", areas: { accounts: 0 } }, 200],
    ]) {
      const { session } = await invite(owner, email, {
        projects: { [shop.pid]: grant },
      });
      expect((await api(session, "POST", `${at}/webhooks`, hook)).status).toBe(
        403,
      );
      expect((await api(session, "GET", `${at}/webhooks`)).status).toBe(403);
      expect((await api(session, "POST", `${at}/shares`, {})).status).toBe(
        share,
      );
    }
  });

  test("filters can't guess hidden IPs piece by piece", async () => {
    const tree = { $and: [{ field: "ip", op: "starts", value: "203." }] };
    const at = `/keys/${shop.siteKey}`;
    const asked = `${at}/events?tree=${encodeURIComponent(JSON.stringify(tree))}`;
    const viewer = await invite(owner, "guess@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    expect((await api(viewer.session, "GET", asked)).status).toBe(403);
    expect((await api(owner, "GET", asked)).status).toBe(200);
    const plain = { $and: [{ field: "country", op: "eq", value: "DE" }] };
    const fine = `${at}/events?tree=${encodeURIComponent(JSON.stringify(plain))}`;
    expect((await api(viewer.session, "GET", fine)).status).toBe(200);
    const editor = await invite(owner, "guess2@example.com", {
      projects: { [shop.pid]: { role: "editor", areas: { personal: false } } },
    });
    const views = (filters) => ({
      views: [{ id: "v1", name: "Mine", filters }],
    });
    expect(
      (await api(editor.session, "PUT", `${at}/explore/views`, views(tree)))
        .status,
    ).toBe(403);
    expect(
      (await api(editor.session, "PUT", `${at}/explore/views`, views(plain)))
        .status,
    ).toBe(200);
  });

  test("only instance admins move the dashboard link in alerts", async () => {
    const { session } = await invite(owner, "link@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const client = new RedisClient(REDIS_URL);
    for (const who of [session, owner]) {
      await fetch(`${base}/server/me`, {
        headers: {
          authorization: `Bearer ${who}`,
          referer: "https://evil.example/settings",
        },
      });
      await Bun.sleep(100);
    }
    const names = await client.send("KEYS", [`${PREFIX}*dashboard*`]);
    for (const name of names)
      expect(await client.get(name)).not.toContain("evil.example");
    client.close();
  });

  test("API keys follow the person who made them", async () => {
    const dev = await invite(owner, "dev@example.com", {
      projects: { [shop.pid]: { role: "editor" } },
    });
    const made = await api(dev.session, "POST", "/settings/apikeys", {
      name: "Mine",
    });
    expect(made.status).toBe(200);
    const key = `Bot ${made.json.apiKey}`;
    expect((await api(key, "GET", `/keys/${shop.siteKey}`)).status).toBe(200);
    expect((await api(key, "GET", `/keys/${blog.siteKey}`)).status).toBe(403);
    expect((await api(key, "GET", "/me")).status).toBe(403);
    expect((await api(key, "GET", "/people")).status).toBe(403);
    await api(owner, "PUT", `/people/${dev.id}/projects/${shop.pid}`, {
      grant: { role: "viewer" },
    });
    expect(
      (await api(key, "PUT", `/keys/${shop.siteKey}/config`, { name: "No" }))
        .status,
    ).toBe(403);
    expect((await api(owner, "DELETE", `/people/${dev.id}`)).status).toBe(200);
    expect((await api(key, "GET", "/keys")).status).toBe(401);
    expect((await api(dev.session, "GET", "/keys")).status).toBe(401);
  });

  test("turning an account off ends its sessions", async () => {
    const who = await invite(owner, "off@example.com", {
      projects: { [shop.pid]: { role: "editor" } },
    });
    await api(owner, "PUT", `/people/${who.id}`, { disabled: true });
    expect((await api(who.session, "GET", "/keys")).status).toBe(401);
    expect(
      (
        await call(null, "POST", "/auth/password", {
          email: "off@example.com",
          password: PASSWORD,
        })
      ).status,
    ).toBe(401);
  });

  test("changing a password needs the current one on an old session", async () => {
    const { session } = await invite(owner, "change@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const { hash } = JSON.parse(atob(session));
    const client = new RedisClient(REDIS_URL);
    const at = Buffer.from(hash).toString();
    const names = await client.send("KEYS", [`${PREFIX}session:*`]);
    for (const name of names) {
      const data = JSON.parse(await client.get(name));
      const ttl = await client.ttl(name);
      data.created -= 3600_000;
      await client.send("SET", [name, JSON.stringify(data), "EX", String(ttl)]);
    }
    client.close();
    expect(at.length).toBeGreaterThan(10);
    const next = "another long password";
    const refused = await api(session, "PUT", "/me/password", {
      password: next,
    });
    expect(refused.status).toBe(403);
    expect(refused.json.code).toBe("PASSWORD_NEEDED");
    const done = await api(session, "PUT", "/me/password", {
      password: next,
      current: PASSWORD,
    });
    expect(done.status).toBe(200);
  });

  test("self-service email changes require a configured sender", async () => {
    const bob = await invite(owner, "bob-mail@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    expect(
      (
        await api(bob.session, "PUT", "/me", {
          name: "Bob",
          email: "not-an-email",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api(bob.session, "PUT", "/me", {
          name: "Bob",
          email: "owner@example.com",
        })
      ).status,
    ).toBe(409);
    const ok = await api(bob.session, "PUT", "/me", {
      name: "Bob",
      email: "bob-new@example.com",
    });
    expect(ok.status).toBe(409);
    expect((await api(bob.session, "GET", "/me")).json.person.email).toBe(
      "bob-mail@example.com",
    );
  });

  test("overlapping email edits leave one address and invalidate old links", async () => {
    const { tokenId } = await import("../src/secret-hash.js");
    const original = "original@example.com";
    const { session } = await invite(owner, original, {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const emails = ["first@example.com", "second@example.com"];
    const client = new RedisClient(REDIS_URL);
    try {
      const me = (await api(session, "GET", "/me")).json.person;
      const key = `${PREFIX}person:${me.id}`;
      const gen = Number(await client.hget(key, "gen"));
      const edits = await Promise.all(
        emails.map((email) =>
          api(owner, "PUT", `/people/${me.id}`, { name: "Bob", email }),
        ),
      );
      const saved = edits.filter((r) => r.status === 200);
      expect(saved.length).toBeGreaterThan(0);
      expect(edits.every((r) => [200, 409].includes(r.status))).toBe(true);
      const current = (await api(session, "GET", "/me")).json.person;
      expect(emails).toContain(current.email);
      for (const address of [original, ...emails])
        expect(
          await client.get(`${PREFIX}person-email:${tokenId(address)}`),
        ).toBe(address === current.email ? me.id : null);
      expect(Number(await client.hget(key, "gen"))).toBe(gen + saved.length);
    } finally {
      client.close();
    }
  });

  test("users can rename their passkeys", async () => {
    const me = (await api(owner, "GET", "/me")).json.person;
    const client = new RedisClient(REDIS_URL);
    await client.send("HSET", [
      `${PREFIX}person:${me.id}`,
      "passkeys",
      JSON.stringify([
        {
          id: "pk_test_1",
          name: "Old Key",
          publicKey: "demo",
          counter: 0,
          created: Date.now(),
        },
      ]),
    ]);
    client.close();

    expect(
      (await api(owner, "PATCH", "/me/passkeys/pk_test_1", { name: "   " }))
        .status,
    ).toBe(400);
    expect(
      (await api(owner, "PATCH", "/me/passkeys/missing", { name: "MacBook" }))
        .status,
    ).toBe(404);
    const ok = await api(owner, "PATCH", "/me/passkeys/pk_test_1", {
      name: "MacBook Touch ID",
    });
    expect(ok.status).toBe(200);
    expect(ok.json.passkey.name).toBe("MacBook Touch ID");
    expect((await api(owner, "GET", "/me")).json.person.passkeys[0].name).toBe(
      "MacBook Touch ID",
    );
  });

  test("users can disconnect linked OAuth providers unless it is their only way in", async () => {
    const saved = await api(owner, "PUT", "/settings/sign-in", {
      providers: [
        {
          id: "github",
          type: "github",
          name: "GitHub",
          clientId: "cid",
          clientSecret: "csec",
          domains: [],
        },
      ],
    });
    expect(saved.status).toBe(200);

    const me = (await api(owner, "GET", "/me")).json.person;
    const client = new RedisClient(REDIS_URL);
    const loginKey = `${PREFIX}person-login:github:sub123`;
    await client.send("SET", [loginKey, me.id]);
    await client.send("SADD", [
      `${PREFIX}person-logins:${me.id}`,
      "person-login:github:sub123",
    ]);

    expect((await api(owner, "GET", "/me")).json.person.providers).toEqual([
      { id: "github", type: "github", name: "GitHub" },
    ]);
    expect((await api(owner, "DELETE", "/me/providers/google")).status).toBe(
      404,
    );

    const noPw = await invite(owner, "oauth-only@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    const noPwId = (await api(noPw.session, "GET", "/me")).json.person.id;
    await client.send("HDEL", [`${PREFIX}person:${noPwId}`, "password"]);
    await client.send("SET", [`${PREFIX}person-login:github:sub456`, noPwId]);
    await client.send("SADD", [
      `${PREFIX}person-logins:${noPwId}`,
      "person-login:github:sub456",
    ]);
    client.close();

    expect(
      (await api(noPw.session, "DELETE", "/me/providers/github")).status,
    ).toBe(409);

    const ok = await api(owner, "DELETE", "/me/providers/github");
    expect(ok.status).toBe(200);
    expect((await api(owner, "GET", "/me")).json.person.providers).toEqual([]);
  });

  test("sign-out-all ends every user session", async () => {
    const temp = await invite(owner, "temp-so@example.com", {
      projects: { [shop.pid]: { role: "viewer" } },
    });
    expect((await api(temp.session, "GET", "/me")).status).toBe(200);
    const res = await api(owner, "POST", "/settings/sign-in/sign-out-all");
    expect(res.status).toBe(200);
    expect((await api(temp.session, "GET", "/me")).status).toBe(401);
    const login = await call(null, "POST", "/auth/password", {
      email: "owner@example.com",
      password: PASSWORD,
    });
    expect(login.status).toBe(200);
    owner = bearer(login.json);
    root = owner;
  });

  test("never locks the last instance admin out", async () => {
    const me = (await api(owner, "GET", "/me")).json.person.id;
    expect((await api(owner, "DELETE", `/people/${me}`)).status).toBe(409);
    expect(
      (await api(owner, "PUT", `/people/${me}`, { admin: false })).status,
    ).toBe(409);
    expect(
      (await api(owner, "PUT", `/people/${me}`, { disabled: true })).status,
    ).toBe(409);
  });

  test("the admin key can be recovery only, or off", async () => {
    const login = () =>
      call(null, "POST", "/auth/login", { admin_key: ADMIN_KEY });
    const recovered = await login();
    expect(recovered.status).toBe(200);
    const back = bearer(recovered.json);
    expect((await api(back, "GET", "/keys")).status).toBe(200);
    expect(
      (await api(back, "PUT", "/settings/sign-in", { adminKey: "off" })).status,
    ).toBe(409);
    expect((await api(owner, "GET", "/audit")).text).toContain(
      "signed in with the admin key",
    );
    expect(
      (
        await api(owner, "PUT", "/settings/sign-in", {
          adminKey: "off",
          password: false,
        })
      ).status,
    ).toBe(409);
    expect(
      (await api(owner, "PUT", "/settings/sign-in", { adminKey: "off" }))
        .status,
    ).toBe(200);
    expect((await login()).status).toBe(403);
    expect((await api(back, "GET", "/keys")).status).toBe(401);
    expect((await call(null, "GET", "/auth/options")).json.adminKey).toBe(
      "off",
    );
  });

  test("turning off all user methods returns sign-in to admin key only", async () => {
    const invited = await api(owner, "POST", "/people", {
      email: "early@example.com",
      access: { all: { role: "viewer" } },
    });
    const token = tokenOf(invited.json.link);
    expect((await api(owner, "GET", "/people")).json.signInOff).toBe(false);
    expect(
      (
        await api(owner, "PUT", "/settings/sign-in", {
          adminKey: "recovery",
          password: false,
          passkeys: false,
          magicLinks: false,
          providers: [],
        })
      ).status,
    ).toBe(200);
    expect((await call(null, "GET", "/auth/options")).json).toMatchObject({
      mode: "key",
      userMethods: false,
    });
    const admin = await call(null, "POST", "/auth/login", {
      admin_key: ADMIN_KEY,
    });
    expect(admin.status).toBe(200);
    expect(
      (await call(null, "POST", "/auth/link/read", { token })).json,
    ).toMatchObject({ kind: "invite", closed: true });
    expect(
      (await call(null, "POST", "/auth/link", { token, password: PASSWORD }))
        .status,
    ).toBe(403);
  });
});
