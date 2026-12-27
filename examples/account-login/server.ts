import { randomUUID } from "node:crypto";
import * as OTPAuth from "otpauth";
import index from "./index.html";

const {
  CAP_ENDPOINT = "http://localhost:3000",
  CAP_SITE_KEY,
  CAP_SECRET,
  PORT = "3001",
} = process.env;

if (!CAP_SITE_KEY || !CAP_SECRET) {
  console.error("Set CAP_SITE_KEY and CAP_SECRET, see README.md");
  process.exit(1);
}

type Stepup = {
  method: "email_code" | "sms_code";
  channel: "email" | "sms";
  id: string;
  code: string;
  link?: string;
  expires: number;
};

type Verdict = {
  verdict: "allow" | "challenge" | "deny";
  suggest?: string;
  methods?: string[];
  stepup?: Stepup;
  stepupError?: string;
};

type CapAnswer = {
  success: boolean;
  error?: string;
  account?: Verdict;
  stepup?: Stepup;
  retryAfter?: number;
  attemptsLeft?: number;
  synced?: number;
};

type User = {
  id: string;
  email: string;
  hash: string;
  phone?: string;
  factors: string[];
  totp?: OTPAuth.TOTP;
  createdAt: string;
  lastActive: string;
  verified: boolean;
};

type Pending = {
  user: User;
  token: string;
  then: "login" | { password: string };
  stepupId?: string;
};

const cap = (path: string, body: object): Promise<CapAnswer> =>
  fetch(`${CAP_ENDPOINT}/${CAP_SITE_KEY}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: CAP_SECRET, ...body }),
  }).then((r) => r.json());

const users = new Map<string, User>();
const sessions = new Map<string, string>();
const pending = new Map<string, Pending>();
const stepupLinks = new Map<string, string>();
const mailLinks = new Map<string, User>();

const now = new Date().toISOString();
for (const [email, factors, phone] of [
  ["alice@example.com", ["totp", "email", "sms"], "+351912345678"],
  ["bob@example.com", ["email"]],
] as [string, string[], string?][]) {
  users.set(email, {
    id: randomUUID(),
    email,
    hash: await Bun.password.hash("password123"),
    phone,
    factors,
    totp: factors.includes("totp")
      ? new OTPAuth.TOTP({ issuer: "Cap example", label: email })
      : undefined,
    createdAt: "2025-01-15T00:00:00Z",
    lastActive: now,
    verified: true,
  });
}

const profileOf = (user?: User) =>
  user && {
    id: user.id,
    lastActive: user.lastActive,
    createdAt: user.createdAt,
    factors: user.factors,
    ...(user.phone && { phone: user.phone }),
  };

const sync = (list: User[]) =>
  cap("accounts/sync", {
    accounts: list.map((u) => ({
      id: u.id,
      emails: [u.email],
      phones: u.phone ? [u.phone] : [],
      label: u.email,
      createdAt: u.createdAt,
      lastActive: u.lastActive,
      factors: u.factors,
      emailVerified: u.verified,
    })),
  });

const json = (body: object, status = 200) => Response.json(body, { status });
const captchaFailed = () =>
  json({ error: "The captcha failed, try again" }, 400);

const sessionUser = (req: Bun.BunRequest) =>
  users.get(sessions.get(req.cookies.get("sid") ?? "") ?? "");

const signIn = (req: Bun.BunRequest, user: User) => {
  const sid = randomUUID();
  sessions.set(sid, user.email);
  req.cookies.set("sid", sid, { httpOnly: true, sameSite: "lax", path: "/" });
  user.lastActive = new Date().toISOString();
};

const finish = (req: Bun.BunRequest, p: Pending) => {
  if (p.then === "login") return signIn(req, p.user);
  p.user.hash = p.then.password;
};

const deliver = (id: string, stepup: Stepup) => {
  const p = pending.get(id);
  if (!p) return;
  p.stepupId = stepup.id;
  if (stepup.channel === "sms")
    return console.log(
      `\n[sms to ${p.user.phone}] Your code is ${stepup.code}\n`,
    );
  if (stepup.link) stepupLinks.set(stepup.link, id);
  console.log(
    `\n[email to ${p.user.email}] Your code is ${stepup.code}, or open ${server.url}verify?t=${stepup.link}\n`,
  );
};

const challenge = (
  user: User,
  token: string,
  account: Verdict,
  then: Pending["then"],
) => {
  const id = randomUUID();
  pending.set(id, { user, token, then });
  if (account.stepup) deliver(id, account.stepup);
  return json({
    challenge: {
      id,
      methods: account.methods ?? [],
      sent: account.stepup?.channel,
    },
  });
};

const sendErrors: Record<string, string> = {
  sms_toll_fraud: "We can't text this number right now. Pick another method.",
  too_many_codes: "We sent too many codes. Use the last one or try later.",
};

const server = Bun.serve({
  port: Number(PORT),
  routes: {
    "/": index,
    "/api/config": () => json({ endpoint: `${CAP_ENDPOINT}/${CAP_SITE_KEY}/` }),
    "/api/me": (req) => json({ email: sessionUser(req)?.email ?? null }),
    "/api/logout": {
      POST: (req) => {
        sessions.delete(req.cookies.get("sid") ?? "");
        req.cookies.delete("sid");
        return json({ ok: true });
      },
    },
    "/api/login": {
      POST: async (req) => {
        const { email, password, token } = await req.json();
        const user = users.get(email.trim().toLowerCase());
        const sv = await cap("siteverify", {
          response: token,
          account: {
            identifier: email,
            event: "login",
            method: "password",
            ...profileOf(user),
          },
        });
        if (!sv.success) return captchaFailed();
        const ok = !!user && (await Bun.password.verify(password, user.hash));
        const report = await cap("report", {
          response: token,
          status: ok ? "succeeded" : "failed",
          ...(!ok && { reason: user ? "bad_password" : "unknown_account" }),
        });
        if (!user || !ok || report.account?.verdict === "deny")
          return json({ error: "Wrong email or password" }, 401);
        if (!user.verified)
          return json({ error: "Confirm your email first" }, 403);
        if (report.account?.verdict === "challenge")
          return challenge(user, token, report.account, "login");
        signIn(req, user);
        return json({ email: user.email });
      },
    },
    "/api/stepup/send": {
      POST: async (req) => {
        const { id, method } = await req.json();
        const p = pending.get(id);
        if (!p)
          return json({ error: "This sign-in expired, start again" }, 404);
        const sms = method === "sms_code";
        const res = await cap("stepup", {
          response: p.token,
          channel: sms ? "sms" : "email",
          ...(sms && { phone: p.user.phone }),
        });
        if (!res.success || !res.stepup)
          return json(
            { error: sendErrors[res.error ?? ""] ?? "We couldn't send a code" },
            429,
          );
        deliver(id, res.stepup);
        return json({ sent: res.stepup.channel });
      },
    },
    "/api/stepup/verify": {
      POST: async (req) => {
        const { id, method, code } = await req.json();
        const p = pending.get(id);
        if (!p)
          return json({ error: "This sign-in expired, start again" }, 404);
        if (method === "totp") {
          if (p.user.totp?.validate({ token: code, window: 1 }) == null) {
            await cap("report", {
              response: p.token,
              status: "failed",
              reason: "mfa_failed",
            });
            return json({ error: "Wrong code" }, 401);
          }
          await cap("trust", { response: p.token, factor: "totp" });
        } else {
          const res = await cap("stepup/verify", { id: p.stepupId, code });
          if (!res.success)
            return json(
              {
                error:
                  res.error === "wrong_code"
                    ? `Wrong code, ${res.attemptsLeft} tries left`
                    : "That code expired, ask for a new one",
              },
              401,
            );
        }
        pending.delete(id);
        finish(req, p);
        return json({
          email: p.user.email,
          done: p.then === "login" ? "login" : "password",
        });
      },
    },
    "/verify": async (req) => {
      const link = new URL(req.url).searchParams.get("t") ?? "";
      const id = stepupLinks.get(link) ?? "";
      const p = pending.get(id);
      const res = await cap("stepup/verify", { link, id: p?.stepupId });
      if (!p || !res.success)
        return new Response("This link expired", { status: 410 });
      stepupLinks.delete(link);
      pending.delete(id);
      finish(req, p);
      return new Response(null, { status: 303, headers: { location: "/" } });
    },
    "/api/signup": {
      POST: async (req) => {
        const { email, password, token } = await req.json();
        const key = email.trim().toLowerCase();
        const sv = await cap("siteverify", {
          response: token,
          account: { identifier: email, event: "signup" },
        });
        if (!sv.success) return captchaFailed();
        if (users.has(key)) {
          await cap("report", {
            response: token,
            status: "failed",
            reason: "other",
          });
          return json({ error: "That email already has an account" }, 409);
        }
        const created = new Date().toISOString();
        const user: User = {
          id: randomUUID(),
          email: key,
          hash: await Bun.password.hash(password),
          factors: ["email"],
          createdAt: created,
          lastActive: created,
          verified: false,
        };
        users.set(key, user);
        const report = await cap("report", {
          response: token,
          status: "succeeded",
          account: { id: user.id, createdAt: created, factors: user.factors },
        });
        await sync([user]);
        if ((report.account ?? sv.account)?.verdict !== "challenge") {
          user.verified = true;
          signIn(req, user);
          return json({ email: key });
        }
        const link = randomUUID();
        mailLinks.set(link, user);
        console.log(
          `\n[email to ${key}] Confirm your account: ${server.url}link?t=${link}\n`,
        );
        return json({ confirm: true });
      },
    },
    "/api/magic": {
      POST: async (req) => {
        const { email, token } = await req.json();
        const user = users.get(email.trim().toLowerCase());
        const sv = await cap("siteverify", {
          response: token,
          account: {
            identifier: email,
            event: "magic_link_request",
            method: "magic_link",
            ...profileOf(user),
          },
        });
        if (!sv.success) return captchaFailed();
        if (sv.account?.verdict === "challenge")
          return json({ held: true, methods: sv.account.methods ?? [] });
        if (user?.verified) {
          const link = randomUUID();
          mailLinks.set(link, user);
          console.log(
            `\n[email to ${user.email}] Sign in: ${server.url}link?t=${link}\n`,
          );
        }
        return json({ sent: true });
      },
    },
    "/link": async (req) => {
      const link = new URL(req.url).searchParams.get("t") ?? "";
      const user = mailLinks.get(link);
      if (!user) return new Response("This link expired", { status: 410 });
      mailLinks.delete(link);
      if (!user.verified) {
        user.verified = true;
        await sync([user]);
      }
      signIn(req, user);
      return new Response(null, { status: 303, headers: { location: "/" } });
    },
    "/api/password": {
      POST: async (req) => {
        const user = sessionUser(req);
        if (!user) return json({ error: "Sign in first" }, 401);
        const { current, next, token } = await req.json();
        const sv = await cap("siteverify", {
          response: token,
          account: {
            identifier: user.email,
            event: "password_change",
            ...profileOf(user),
          },
        });
        if (!sv.success) return captchaFailed();
        if (!(await Bun.password.verify(current, user.hash)))
          return json({ error: "Your current password is wrong" }, 401);
        if (sv.account?.verdict === "deny")
          return json(
            { error: "You can't change your password right now" },
            403,
          );
        const password = await Bun.password.hash(next);
        if (sv.account?.verdict === "challenge")
          return challenge(user, token, sv.account, { password });
        user.hash = password;
        return json({ changed: true });
      },
    },
  },
  development: process.env.NODE_ENV !== "production",
});

await sync([...users.values()])
  .then((r) =>
    console.log(
      r.success
        ? `[cap] synced ${r.synced} profiles`
        : `[cap] profile sync failed: ${r.error}`,
    ),
  )
  .catch((e) => console.warn(`[cap] profile sync failed: ${e.message}`));

const alice = users.get("alice@example.com");
console.log(`Listening on ${server.url}`);
console.log(
  "Accounts: alice@example.com and bob@example.com, password password123",
);
console.log(`Add alice's authenticator: ${alice?.totp?.toString()}`);
