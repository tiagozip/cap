import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Elysia } from "elysia";
import { db, incrWithTtl } from "#db";
import { resolveAccess } from "./account/scope.js";
import { record } from "./audit.js";
import { getClientIp, requestContext } from "./events/context.js";
import { OLD_API_KEY_ERROR } from "./hash-migration.js";
import { verifyAccessToken } from "./oauth-tokens.js";
import { narrowScope, personScope } from "./people/access.js";
import { hasUserMethods, signInSettings } from "./people/sign-in-settings.js";
import { cleanEmail, getPerson, personByEmail } from "./people/store.js";
import { notifyInstance } from "./policy/webhooks.js";
import { proxyAuthPasses, proxyAuthSettings } from "./proxy-auth.js";
import valkeyRateLimit, { rateLimitBucket } from "./ratelimit.js";
import {
  isCurrentHash,
  sameHex,
  tokenId,
  verifySecret,
} from "./secret-hash.js";

const { ADMIN_KEY } = process.env;

if (!ADMIN_KEY) throw new Error("auth: Admin key missing. Please add one");
if (ADMIN_KEY.length < 12)
  throw new Error(
    "auth: Admin key too short. Please use one that's at least 12 characters",
  );
if (ADMIN_KEY.length < 32)
  console.warn(
    "[cap] ADMIN_KEY is shorter than 32 characters. Anyone who reaches the login page can guess at it, so use a longer one, for example from: openssl rand -hex 24",
  );

const LOGIN_WINDOW_MS = 10 * 60_000;
export const CLIENT_FAILURES = 10;
const TOTAL_FAILURES = 100;
const STRANGER_HOLD_MS = 10_000;
const KNOWN_CLIENT_TTL = 30 * 86_400;
const SEEN_EVERY_MS = 60_000;
const seenSlots = new Map();
const keyUses = new Map();

const noteKeyUse = async (id) => {
  const now = Date.now();
  if (now - (keyUses.get(id) ?? 0) < SEEN_EVERY_MS) return;
  keyUses.set(id, now);
  await db.hset("apikeys:used", id, String(now)).catch(() => {});
};

const windowId = () => Math.floor(Date.now() / LOGIN_WINDOW_MS);

export const throttled = async (scope, limit, slot = scope, holdMs = 1000) => {
  const failures =
    Number(await db.get(`auth:failures:${scope}:${windowId()}`)) || 0;
  if (failures < limit) {
    const live = await incrWithTtl(
      `auth:attempts:${scope}:${Math.floor(Date.now() / 1000)}`,
      2,
    );
    if (failures + live <= limit) return false;
  }
  const won = await db.send("SET", [
    `auth:login-slot:${slot}`,
    "1",
    "PX",
    String(holdMs),
    "NX",
  ]);
  return won !== "OK";
};

export async function recordLoginFailure(client, person) {
  const ttl = Math.ceil(LOGIN_WINDOW_MS / 1000) + 1;
  await Promise.all([
    client && incrWithTtl(`auth:failures:ip:${client}:${windowId()}`, ttl),
    incrWithTtl(`auth:failures:all:${windowId()}`, ttl),
    person && incrWithTtl(`auth:failures:person:${person}:${windowId()}`, ttl),
  ]);
}

export const clientOf = (request, srv) => {
  const ip = getClientIp(request, srv);
  return { ip, client: ip ? rateLimitBucket(ip) : null };
};

const tooMany = (set, seconds) => {
  set.status = 429;
  set.headers["retry-after"] = String(seconds);
  return {
    success: false,
    error: "Too many failed logins. Try again in a few seconds.",
  };
};

export async function holdSignIn(set, client, person) {
  if (client && (await throttled(`ip:${client}`, CLIENT_FAILURES)))
    return tooMany(set, 1);
  if (client && (await db.exists(`auth:known:${client}`))) return;
  if (person && (await throttled(`person:${person}`, CLIENT_FAILURES)))
    return tooMany(set, 1);
  if (
    await throttled(
      "all",
      TOTAL_FAILURES,
      client ? `all:${client}` : "all",
      client ? STRANGER_HOLD_MS : 1000,
    )
  )
    return tooMany(set, client ? 10 : 1);
}

export async function signInPassed(request, client, person) {
  const second = Math.floor(Date.now() / 1000);
  await Promise.all([
    db.del(
      `auth:attempts:ip:${client}:${second}`,
      `auth:attempts:all:${second}`,
      `auth:attempts:person:${person}:${second}`,
    ),
    db.sadd(
      "auth:hosts",
      (request.headers.get("host") || new URL(request.url).host).toLowerCase(),
    ),
    client &&
      db.send("SET", [
        `auth:known:${client}`,
        "1",
        "EX",
        String(KNOWN_CLIENT_TTL),
      ]),
  ]);
}

export async function signInFailed(request, srv, person) {
  const { ip, client } = clientOf(request, srv);
  await recordLoginFailure(client, person);
  const from = await signedInFrom(request, srv);
  notifyInstance({
    trigger: "login_failed",
    summary: "A dashboard sign-in failed",
    ip,
    ua: [from.browser, from.os].filter(Boolean).join(" on "),
    country: from.country,
  }).catch(() => {});
}

export async function proxyOnly(set) {
  if ((await proxyAuthSettings()).mode !== "require") return;
  set.status = 403;
  return {
    success: false,
    error:
      "This server only lets people in through its sign-in proxy. Open the dashboard through it.",
  };
}

const PROXY_EMAILS = [
  "remote-email",
  "x-forwarded-email",
  "x-auth-request-email",
  "cf-access-authenticated-user-email",
];
const PROXY_USERS = [
  "remote-user",
  "x-forwarded-preferred-username",
  "x-forwarded-user",
  "x-auth-request-preferred-username",
  "x-auth-request-user",
];

export const auth = new Elysia({
  prefix: "/auth",
})
  .use(
    valkeyRateLimit({
      duration: 20_000,
      max: 200,
    }),
  )
  .post("/login", async ({ body, set, cookie, request, server: srv }) => {
    const admin_key = body?.admin_key;
    const { client } = clientOf(request, srv);

    if ((await proxyAuthSettings()).mode === "require") {
      set.status = 403;
      return {
        success: false,
        error:
          "Signing in with the admin key is turned off. Open the dashboard through your sign-in proxy.",
      };
    }

    const settings = await signInSettings();
    if (settings.adminKey === "off") {
      set.status = 403;
      return {
        success: false,
        error: "Signing in with the admin key is turned off.",
      };
    }

    const held = await holdSignIn(set, client);
    if (held) return held;

    const hash = (v) => createHash("sha256").update(v).digest();

    if (
      typeof admin_key !== "string" ||
      !ADMIN_KEY ||
      !timingSafeEqual(hash(admin_key), hash(ADMIN_KEY))
    ) {
      await signInFailed(request, srv);
      set.status = 401;
      return { success: false };
    }

    await signInPassed(request, client);
    const session = await createSession(cookie, request, srv, {
      method: "Admin key",
    });
    if (hasUserMethods(settings)) {
      await record({
        kind: "access",
        summary: "signed in with the admin key",
        actor: { type: "dashboard", name: "Admin key" },
      });
    }
    return session;
  })
  .post("/proxy", async ({ set, cookie, request, server: srv }) => {
    const { mode, emailHeader } = await proxyAuthSettings();
    if (mode === "off") {
      set.status = 404;
      return { success: false, mode };
    }
    const { client } = clientOf(request, srv);
    if (client && (await throttled(`ip:${client}`, CLIENT_FAILURES))) {
      set.status = 429;
      set.headers["retry-after"] = "1";
      return { success: false, mode };
    }
    if (!(await proxyAuthPasses(request))) {
      if (client && request.headers.has((await proxyAuthSettings()).header))
        await recordLoginFailure(client);
      set.status = 401;
      return { success: false, mode };
    }
    const user = [...PROXY_USERS, ...PROXY_EMAILS]
      .map((h) => request.headers.get(h)?.trim())
      .find(Boolean);
    if (hasUserMethods(await signInSettings())) {
      if (!emailHeader) {
        set.status = 403;
        return {
          success: false,
          mode,
          error:
            "Your sign-in proxy let you through, but Cap doesn't know which header has your email. An admin can set it under Instance settings > Users and sign-in.",
        };
      }
      const email = cleanEmail(request.headers.get(emailHeader));
      const person = email && (await personByEmail(email));
      if (!person || person.disabled) {
        set.status = 403;
        return {
          success: false,
          mode,
          error:
            "Your sign-in proxy let you through, but nobody has invited you to this dashboard.",
        };
      }
      return createSession(cookie, request, srv, {
        method: "Sign-in proxy",
        person,
      });
    }
    return createSession(cookie, request, srv, {
      method: "Sign-in proxy",
      user,
    });
  });

async function signedInFrom(request, srv) {
  if (!request) return {};
  try {
    const ctx = await requestContext(request, srv);
    return {
      ua: ctx.ua.slice(0, 300) || null,
      browser: ctx.browser || null,
      os: ctx.os || null,
      country: ctx.country || null,
    };
  } catch {
    return {};
  }
}

const keepSession = (cookie, request, token, expires) =>
  cookie.cap_session.set({
    value: token,
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure:
      request.headers.get("x-forwarded-proto") === "https" ||
      request.url.startsWith("https:"),
    expires: new Date(expires),
  });

export async function createSession(
  cookie,
  request,
  srv,
  { method, user, person },
) {
  const session_token = randomBytes(30).toString("hex");
  const created = Date.now();
  const expires = created + 30 * 24 * 60 * 60 * 1000;
  const hashedToken = tokenId(session_token);
  const ttlSeconds = Math.ceil((expires - Date.now()) / 1000);
  const from = await signedInFrom(request, srv);
  const recovery = !person && hasUserMethods(await signInSettings());

  await Promise.all([
    db.send("SET", [
      `session:${hashedToken}`,
      JSON.stringify({
        created,
        expires,
        ...from,
        method,
        ...(user && { user: user.slice(0, 120) }),
        ...(person && { person: person.id }),
      }),
      "EX",
      String(ttlSeconds),
    ]),
    db.sadd("sessions", hashedToken),
    person && db.sadd(`person-sessions:${person.id}`, hashedToken),
    person &&
      !person.joined &&
      db.hset(`person:${person.id}`, "joined", String(created)),
  ]);
  notifyInstance({
    trigger: "login",
    summary: recovery
      ? "Someone signed in with the admin key"
      : "Someone signed in to the dashboard",
    actor: {
      type: "dashboard",
      name: person ? person.name || person.email : method,
    },
    ip: request && srv ? getClientIp(request, srv) : "",
    ua: [from.browser, from.os].filter(Boolean).join(" on "),
    country: from.country,
  }).catch(() => {});

  cookie.cap_authed.set({
    value: "yes",
    expires: new Date(expires),
  });
  keepSession(cookie, request, session_token, expires);

  return { success: true, session_token, hashed_token: hashedToken, expires };
}

const signedOut = (set, error) => {
  set.status = 401;
  return { success: false, error };
};

const GONE =
  "Unauthorized. The person who made this no longer has access to this server.";

const ownerScope = async (id, limits) => {
  if (!id) return limits;
  const person = await getPerson(id);
  if (!person || person.disabled) return null;
  return narrowScope(await personScope(person), limits);
};

export const authBeforeHandle = async (ctx) => {
  const { set, headers } = ctx;
  const { authorization } = headers;

  set.headers["X-Content-Type-Options"] = "nosniff";
  set.headers["X-Frame-Options"] = "DENY";
  set.headers["X-XSS-Protection"] = "1; mode=block";

  if (authorization?.startsWith("Bearer capo_")) {
    const scope = await verifyAccessToken(authorization.slice(7).trim());
    if (!scope) {
      set.status = 401;
      return {
        success: false,
        error: "Unauthorized. This sign-in expired or was revoked.",
      };
    }
    const owned = await ownerScope(
      scope.person,
      await resolveAccess(scope, headers["x-capd-project"]),
    );
    if (!owned) return signedOut(set, GONE);
    ctx.scope = owned;
    ctx.actor = {
      type: "mcp",
      grant: scope.grant,
      ...(scope.person && { person: scope.person }),
    };
    return;
  }

  if (authorization?.startsWith("Bot ")) {
    const botToken = authorization.replace("Bot ", "").trim();
    const [id, token] = botToken.split("_");

    if (!id || !token) {
      set.status = 401;
      return { success: false, error: "Unauthorized. Invalid bot token." };
    }

    const fields = await db.hmget(`apikey:${id}`, [
      "tokenHash",
      "siteKeys",
      "readonly",
      "projects",
      "grant",
      "app",
      "person",
    ]);
    const tokenHash = fields?.[0];

    if (!tokenHash) {
      set.status = 401;
      return {
        success: false,
        error: "Unauthorized. Deleted or non-existent bot token.",
      };
    }

    if (!isCurrentHash(tokenHash)) {
      set.status = 401;
      return { success: false, error: OLD_API_KEY_ERROR };
    }

    if (!verifySecret(token, tokenHash)) {
      set.status = 401;
      return { success: false, error: "Unauthorized. Invalid bot token." };
    }

    const owned = await ownerScope(
      fields[6],
      await resolveAccess(
        {
          siteKeys: fields[1] ? JSON.parse(fields[1]) : null,
          projects: fields[3] ? JSON.parse(fields[3]) : null,
          readonly: fields[2] === "true",
        },
        headers["x-capd-project"],
      ),
    );
    if (!owned) return signedOut(set, GONE);
    await noteKeyUse(id);
    ctx.scope = owned;
    ctx.actor = {
      type: "api",
      id,
      ...(fields[6] && { person: fields[6] }),
      ...(fields[4] && { grant: fields[4], app: fields[5] ?? "" }),
    };
    return;
  }

  if (!authorization?.startsWith("Bearer ")) {
    set.status = 401;
    return {
      success: false,
      error:
        "Unauthorized. An API key or session token is required to use this endpoint.",
    };
  }

  let token, hash;
  try {
    ({ token, hash } = JSON.parse(
      atob(authorization.replace("Bearer ", "").trim()),
    ));
  } catch {
    set.status = 401;
    return { success: false, error: "Unauthorized. Malformed session token." };
  }

  if (typeof token !== "string" || !sameHex(tokenId(token), hash)) {
    set.status = 401;
    return {
      success: false,
      error: "Unauthorized. An invalid session token was used.",
    };
  }

  const sessionData = await db.get(`session:${hash}`);

  if (!sessionData) {
    set.status = 401;
    return {
      success: false,
      error: "Unauthorized. An invalid session token was used.",
    };
  }

  const session = JSON.parse(sessionData);

  if (session.expires <= Date.now()) {
    await db.del(`session:${hash}`);
    await db.srem("sessions", hash);
    set.status = 401;
    return {
      success: false,
      error: "Unauthorized. An invalid session token was used.",
    };
  }

  if (
    (await proxyAuthSettings()).mode === "require" &&
    !(await proxyAuthPasses(ctx.request))
  ) {
    set.status = 401;
    return {
      success: false,
      error:
        "Unauthorized. This server only accepts dashboard sessions that come through its sign-in proxy.",
    };
  }

  const { adminKey } = await signInSettings();
  if (session.person) {
    const person = await getPerson(session.person);
    if (!person || person.disabled)
      return signedOut(set, "Unauthorized. You no longer have access here.");
    ctx.person = person;
    ctx.scope = await personScope(person);
  } else if (adminKey === "off" && session.method === "Admin key")
    return signedOut(set, "Unauthorized. Sign in with your own account.");

  ctx.actor = {
    type: "dashboard",
    session: hash,
    ...(ctx.person && { person: ctx.person.id }),
  };
  if (ctx.path === "/server/keys" && ctx.cookie?.cap_authed?.value === "yes")
    if (ctx.cookie.cap_session?.value !== token)
      keepSession(ctx.cookie, ctx.request, token, session.expires);
  const now = Date.now();
  const slot = Math.floor(now / SEEN_EVERY_MS);
  if (seenSlots.get(hash) !== slot) {
    seenSlots.set(hash, slot);
    if (seenSlots.size > 1000) seenSlots.delete(seenSlots.keys().next().value);
    try {
      await db.send("SET", [
        `session-seen:${hash}`,
        String(now),
        "PX",
        String(Math.max(1000, session.expires - now)),
      ]);
    } catch {}
  }
};
