import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import index from "./index.html";

const {
  CAP_ENDPOINT = "http://localhost:3000",
  CAP_SITE_KEY,
  CAP_SECRET,
  FEED_SECRET,
  PORT = "3002",
} = process.env;

if (!CAP_SITE_KEY || !CAP_SECRET || !FEED_SECRET) {
  console.error("Set CAP_SITE_KEY, CAP_SECRET and FEED_SECRET, see README.md");
  process.exit(1);
}

const FEED_URL = process.env.FEED_URL ?? `http://localhost:${PORT}/feed.txt`;
const MAX_SKEW = 300;

type Todo = { id: string; text: string; done: boolean };
type User = {
  id: string;
  email: string;
  hash: string;
  banned: boolean;
  todos: Todo[];
};
type Fetch = { at: number; result: string; from: string };

type CapAnswer = {
  success: boolean;
  error?: string;
  account?: { verdict: "allow" | "challenge" | "deny"; suggest?: string };
};

const cap = (path: string, body: object): Promise<CapAnswer> =>
  fetch(`${CAP_ENDPOINT}/${CAP_SITE_KEY}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: CAP_SECRET, ...body }),
  }).then((r) => r.json());

const users = new Map<string, User>();
const sessions = new Map<string, string>();
const fetches: Fetch[] = [];

for (const email of ["alice@example.com", "bob@example.com"])
  users.set(email, {
    id: randomUUID(),
    email,
    hash: await Bun.password.hash("password123"),
    banned: false,
    todos: [{ id: randomUUID(), text: "Try the feed", done: false }],
  });

const json = (body: object, status = 200) => Response.json(body, { status });

const sessionUser = (req: Bun.BunRequest) =>
  users.get(sessions.get(req.cookies.get("sid") ?? "") ?? "");

const checkSignature = (header: string | null) => {
  if (!header) return "No signature";
  const parts = Object.fromEntries(
    header
      .split(",")
      .map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]),
  );
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(parts.v1 ?? ""))
    return "Malformed signature";
  if (Math.abs(Date.now() / 1000 - t) > MAX_SKEW) return "Signature too old";
  const expected = createHmac("sha256", FEED_SECRET)
    .update(`${t}.GET ${FEED_URL}`)
    .digest();
  return timingSafeEqual(expected, Buffer.from(parts.v1, "hex"))
    ? "ok"
    : "Wrong signature";
};

const record = (result: string, from: string) => {
  fetches.unshift({ at: Date.now(), result, from });
  fetches.length = Math.min(fetches.length, 20);
};

const signIn = async (
  req: Bun.BunRequest,
  event: "login" | "signup",
  ip?: string,
) => {
  const { email: raw, password, token } = await req.json();
  const email = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!email || String(password ?? "").length < 8)
    return json(
      { error: "Enter an email and a password of 8 or more characters" },
      400,
    );
  let user = users.get(email);
  if (event === "signup" && user)
    return json({ error: "That email already has an account" }, 409);
  if (event === "signup") {
    user = {
      id: randomUUID(),
      email,
      hash: await Bun.password.hash(password),
      banned: false,
      todos: [],
    };
  }
  const sv = await cap("siteverify", {
    response: token,
    remoteip: ip,
    account: {
      identifier: email,
      event,
      method: "password",
      ...(user && { id: user.id }),
    },
  });
  if (!sv.success) return json({ error: "The captcha failed, try again" }, 400);
  const ok = !!user && (await Bun.password.verify(password, user.hash));
  await cap("report", {
    response: token,
    status: ok ? "succeeded" : "failed",
    ...(!ok && { reason: user ? "bad_password" : "unknown_account" }),
  });
  const verdict = sv.account?.verdict ?? "allow";
  if (verdict === "deny")
    return json({ error: "Cap blocked this account", verdict }, 403);
  if (!user || !ok) return json({ error: "Wrong email or password" }, 401);
  users.set(email, user);
  const sid = randomUUID();
  sessions.set(sid, email);
  req.cookies.set("sid", sid, { httpOnly: true, sameSite: "lax", path: "/" });
  return json({ email, verdict });
};

const authed =
  (
    handler: (req: Bun.BunRequest, user: User) => Response | Promise<Response>,
  ) =>
  (req: Bun.BunRequest) => {
    const user = sessionUser(req);
    return user ? handler(req, user) : json({ error: "Sign in first" }, 401);
  };

const state = (user?: User) => ({
  email: user?.email ?? null,
  todos: user?.todos ?? [],
  users: [...users.values()].map(({ email, id, banned }) => ({
    email,
    id,
    banned,
  })),
  fetches,
  feedUrl: FEED_URL,
});

const server = Bun.serve({
  port: Number(PORT),
  routes: {
    "/": index,
    "/api/config": () => json({ endpoint: `${CAP_ENDPOINT}/${CAP_SITE_KEY}/` }),
    "/api/state": (req) => json(state(sessionUser(req))),
    "/api/login": {
      POST: (req, srv) => signIn(req, "login", srv.requestIP(req)?.address),
    },
    "/api/signup": {
      POST: (req, srv) => signIn(req, "signup", srv.requestIP(req)?.address),
    },
    "/api/logout": {
      POST: (req) => {
        sessions.delete(req.cookies.get("sid") ?? "");
        req.cookies.delete("sid");
        return json({ ok: true });
      },
    },
    "/api/todos": {
      POST: authed(async (req, user) => {
        const text = String((await req.json()).text ?? "")
          .trim()
          .slice(0, 200);
        if (!text) return json({ error: "Write something first" }, 400);
        user.todos.push({ id: randomUUID(), text, done: false });
        return json(state(user));
      }),
    },
    "/api/todos/:id": {
      PATCH: authed((req, user) => {
        const todo = user.todos.find((t) => t.id === req.params.id);
        if (todo) todo.done = !todo.done;
        return json(state(user));
      }),
      DELETE: authed((req, user) => {
        user.todos = user.todos.filter((t) => t.id !== req.params.id);
        return json(state(user));
      }),
    },
    "/api/ban": {
      POST: authed(async (req, user) => {
        const { email, banned } = await req.json();
        const target = users.get(email);
        if (target) target.banned = !!banned;
        return json(state(user));
      }),
    },
    "/api/probe": {
      POST: authed(async (req, user) => {
        const { kind } = await req.json();
        const t = Math.floor(Date.now() / 1000);
        const headers: Record<string, string> =
          kind === "forged"
            ? { "cap-signature": `t=${t},v1=${"0".repeat(64)}` }
            : kind === "replayed"
              ? {
                  "cap-signature": `t=${t - 3600},v1=${createHmac(
                    "sha256",
                    FEED_SECRET,
                  )
                    .update(`${t - 3600}.GET ${FEED_URL}`)
                    .digest("hex")}`,
                }
              : {};
        await fetch(FEED_URL, { headers: { ...headers, "x-probe": kind } });
        return json(state(user));
      }),
    },
    "/feed.txt": (req) => {
      const result = checkSignature(req.headers.get("cap-signature"));
      const from = req.headers.get("x-probe")
        ? "This page"
        : (req.headers.get("user-agent") ?? "Unknown");
      record(result, from);
      if (result !== "ok") return new Response(`${result}\n`, { status: 401 });
      return new Response(
        [...users.values()]
          .filter((u) => u.banned)
          .map((u) => `${u.id}\n`)
          .join(""),
        { headers: { "content-type": "text/plain" } },
      );
    },
  },
});

console.log(`Todo example on ${server.url}, feed at ${FEED_URL}`);
console.log(
  "Accounts: alice@example.com and bob@example.com, password password123",
);
