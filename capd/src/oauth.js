import { createHash } from "node:crypto";
import { Elysia, t } from "elysia";
import { db, incrWithTtl } from "#db";
import { adminOperation, agentAllowed } from "./agent-access.js";
import { authBeforeHandle } from "./auth.js";
import { noticePage } from "./notice-page.js";
import {
  ACCESS_TTL,
  GRANT_TTL,
  keepJson,
  randomToken,
  readJson,
  sha,
  toolLog,
  writeJson,
} from "./oauth-tokens.js";
import valkeyRateLimit from "./ratelimit.js";

const CLIENT_TTL = 90 * 86_400;
const NEW_CLIENT_TTL = 3600;
const NEW_CLIENTS_PER_HOUR = 2000;
const REUSE_GRACE_MS = 60_000;
const SPENT_TTL = 30 * 86_400;
const REQUEST_TTL = 600;
const CODE_TTL = 120;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:"]);

export const publicOrigin = (request) => {
  const u = new URL(request.url);
  const first = (h) => request.headers.get(h)?.split(",")[0].trim();
  const proto = first("x-forwarded-proto") || u.protocol.slice(0, -1);
  return `${proto}://${first("x-forwarded-host") || u.host}`;
};

const cors = { "access-control-allow-origin": "*" };

const oauthError = (set, error, description, status = 400) => {
  set.status = status;
  Object.assign(set.headers, cors, { "cache-control": "no-store" });
  return { error, error_description: description };
};

const parseUri = (value) => {
  try {
    const u = new URL(value);
    if (u.hash || BLOCKED_SCHEMES.has(u.protocol)) return null;
    if (u.protocol === "http:" && !LOOPBACK.has(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
};

const sameRedirect = (registered, given) => {
  if (registered === given) return true;
  const a = parseUri(registered);
  const b = parseUri(given);
  if (!a || !b || a.protocol !== "http:" || !LOOPBACK.has(a.hostname))
    return false;
  return (
    a.hostname === b.hostname &&
    a.pathname === b.pathname &&
    a.search === b.search
  );
};

const withParams = (uri, params) => {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, v);
  return u.toString();
};

const errorPage = (set, headers, message) => {
  set.status = 400;
  if (headers.accept?.includes("text/html"))
    return noticePage(set, {
      title: "Couldn't connect",
      text: message,
      path: "/oauth/authorize",
    });
  set.headers["content-type"] = "text/plain; charset=utf-8";
  return `capd couldn't start this sign-in. ${message}`;
};

const issueTokens = async (grant, clientId, fresh = false) => {
  const access = `capo_${randomToken()}`;
  const refresh = `capr_${randomToken()}`;
  const kept = await (fresh ? writeJson : keepJson)(
    `oauth:grant:${grant.id}`,
    grant,
    GRANT_TTL,
  );
  if (kept !== "OK") return null;
  await Promise.all([
    writeJson(`oauth:at:${sha(access)}`, { grant: grant.id }, ACCESS_TTL),
    writeJson(
      `oauth:rt:${sha(refresh)}`,
      { grant: grant.id, clientId },
      GRANT_TTL,
    ),
  ]);
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL,
    refresh_token: refresh,
    scope: grant.access === "read" ? "read" : "capd",
  };
};

const take = async (key) => {
  const value = await readJson(key);
  if (!value) return null;
  return (await db.del(key)) ? value : null;
};

const grantAccess = ({ actor, set, route, request, scope }) => {
  if (
    adminOperation(route) &&
    agentAllowed(
      actor,
      scope,
      process.env.MCP_ADMIN_IDS,
      request.method !== "GET",
    )
  )
    return;
  if (actor?.type === "dashboard") return;
  set.status = 403;
  return {
    success: false,
    error: "Use the dashboard to manage app access.",
  };
};

const ownsGrant = ({ actor, person }, grant) =>
  !!grant && (!actor.person || person?.admin || grant.person === actor.person);

const projectParam = (value) => {
  const pid = typeof value === "string" ? value.trim() : "";
  return pid && pid.length <= 64 ? pid : undefined;
};

const resourceProject = (resource) => {
  try {
    return projectParam(new URL(resource).searchParams.get("project"));
  } catch {
    return undefined;
  }
};

const protectedResource = ({ request, query, set }) => {
  Object.assign(set.headers, cors);
  const origin = publicOrigin(request);
  const project = projectParam(query?.project);
  return {
    resource: project
      ? `${origin}/mcp?project=${encodeURIComponent(project)}`
      : `${origin}/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: ["capd", "read"],
  };
};

const mintedKeys = async () =>
  (
    await Promise.all(
      (
        await db.smembers("apikeys")
      ).map(async (id) => {
        const [name, grant] = await db.hmget(`apikey:${id}`, ["name", "grant"]);
        return { id, name, grant };
      }),
    )
  ).filter((k) => k.grant);

export const oauthServer = new Elysia({ detail: { hide: true } })
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .options("/oauth/*", ({ set }) => {
    Object.assign(set.headers, cors, {
      "access-control-allow-methods": "GET, POST",
      "access-control-allow-headers": "content-type, authorization",
      "access-control-max-age": "600",
    });
    set.status = 204;
    return "";
  })
  .options("/.well-known/*", ({ set }) => {
    Object.assign(set.headers, cors, {
      "access-control-allow-methods": "GET",
      "access-control-allow-headers": "content-type, mcp-protocol-version",
    });
    set.status = 204;
    return "";
  })
  .get("/.well-known/oauth-protected-resource", protectedResource)
  .get("/.well-known/oauth-protected-resource/mcp", protectedResource)
  .get("/.well-known/oauth-authorization-server", ({ request, set }) => {
    Object.assign(set.headers, cors);
    const origin = publicOrigin(request);
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["capd", "read"],
    };
  })
  .post("/oauth/register", async ({ body, set }) => {
    const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris : [];
    if (
      !uris.length ||
      uris.length > 10 ||
      !uris.every(
        (u) => typeof u === "string" && u.length <= 500 && parseUri(u),
      )
    )
      return oauthError(
        set,
        "invalid_redirect_uri",
        "Send one to ten redirect URIs that use https, a loopback http address or an app scheme.",
      );
    if (
      (await incrWithTtl(
        `oauth:registered:${Math.floor(Date.now() / 3_600_000)}`,
        3600,
      )) > NEW_CLIENTS_PER_HOUR
    )
      return oauthError(
        set,
        "temporarily_unavailable",
        "Too many apps registered in the last hour. Try again later.",
        429,
      );
    const client = {
      client_id: `capc_${randomToken(16)}`,
      client_name: String(body.client_name ?? "An MCP client")
        .trim()
        .slice(0, 80),
      redirect_uris: uris,
      client_id_issued_at: Math.floor(Date.now() / 1000),
    };
    await writeJson(`oauth:client:${client.client_id}`, client, NEW_CLIENT_TTL);
    set.status = 201;
    Object.assign(set.headers, cors);
    return {
      ...client,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    };
  })
  .get("/oauth/authorize", async ({ query, headers, set }) => {
    const client = await readJson(`oauth:client:${query.client_id ?? ""}`);
    if (!client)
      return errorPage(
        set,
        headers,
        "This server doesn't know the app anymore. Remove Cap from the app, then add it again.",
      );
    const redirectUri = client.redirect_uris.find((u) =>
      sameRedirect(u, query.redirect_uri),
    )
      ? query.redirect_uri
      : client.redirect_uris.length === 1 && !query.redirect_uri
        ? client.redirect_uris[0]
        : null;
    if (!redirectUri)
      return errorPage(
        set,
        headers,
        "The redirect address doesn't match the app.",
      );
    if (query.response_type !== "code")
      return errorPage(
        set,
        headers,
        "The app asked for a sign-in type Cap doesn't support.",
      );
    if (!query.code_challenge || query.code_challenge_method !== "S256")
      return errorPage(
        set,
        headers,
        "The app didn't send a PKCE S256 challenge.",
      );
    if (String(query.state ?? "").length > 4096)
      return errorPage(
        set,
        headers,
        "The app sent a state longer than 4096 characters.",
      );
    const id = randomToken(18);
    await writeJson(
      `oauth:req:${id}`,
      {
        clientId: client.client_id,
        clientName: client.client_name,
        redirectUri,
        challenge: String(query.code_challenge).slice(0, 128),
        state: query.state ? String(query.state) : undefined,
        readOnly: /(^|\s)read(\s|$)/.test(query.scope ?? ""),
        project: resourceProject(query.resource),
      },
      REQUEST_TTL,
    );
    set.status = 302;
    set.headers.location = `/oauth/${id}`;
    return "";
  })
  .post("/oauth/token", async ({ body, set }) => {
    Object.assign(set.headers, cors, { "cache-control": "no-store" });
    const b = body ?? {};
    if (b.grant_type === "authorization_code") {
      const code = await take(`oauth:code:${sha(String(b.code ?? ""))}`);
      if (!code || code.clientId !== b.client_id)
        return oauthError(
          set,
          "invalid_grant",
          "The code expired or was used.",
        );
      if (b.redirect_uri && !sameRedirect(code.redirectUri, b.redirect_uri))
        return oauthError(set, "invalid_grant", "The redirect URI changed.");
      const verifier = String(b.code_verifier ?? "");
      const computed = createHash("sha256")
        .update(verifier)
        .digest("base64url");
      if (verifier.length < 43 || computed !== code.challenge)
        return oauthError(set, "invalid_grant", "The code verifier is wrong.");
      await db.sadd("oauth:grants", code.grant.id);
      return issueTokens(code.grant, code.clientId, true);
    }
    if (b.grant_type === "refresh_token") {
      const spentKey = `oauth:spent:${sha(String(b.refresh_token ?? ""))}`;
      const refresh = await take(
        `oauth:rt:${sha(String(b.refresh_token ?? ""))}`,
      );
      if (!refresh) {
        const spent = await readJson(spentKey);
        if (spent && Date.now() - spent.at > REUSE_GRACE_MS) {
          await db.del(`oauth:grant:${spent.grant}`);
          await db.srem("oauth:grants", spent.grant);
        }
        return oauthError(set, "invalid_grant", "Sign in again.");
      }
      await writeJson(
        spentKey,
        { grant: refresh.grant, at: Date.now() },
        SPENT_TTL,
      );
      if (b.client_id && refresh.clientId !== b.client_id)
        return oauthError(set, "invalid_grant", "Sign in again.");
      const grant = await readJson(`oauth:grant:${refresh.grant}`);
      if (!grant)
        return oauthError(set, "invalid_grant", "Access was revoked.");
      await db.expire(`oauth:client:${refresh.clientId}`, CLIENT_TTL);
      return (
        (await issueTokens(grant, refresh.clientId)) ??
        oauthError(set, "invalid_grant", "Access was revoked.")
      );
    }
    return oauthError(
      set,
      "unsupported_grant_type",
      "Use authorization_code or refresh_token.",
    );
  })
  .group("/server/oauth", (app) =>
    app
      .onBeforeHandle(authBeforeHandle)
      .onBeforeHandle(grantAccess)
      .get("/requests/:id", async ({ params, set }) => {
        const req = await readJson(`oauth:req:${params.id}`);
        if (!req) {
          set.status = 404;
          return {
            success: false,
            error: "This sign-in request expired. Start it again from the app.",
          };
        }
        const u = new URL(req.redirectUri);
        return {
          clientName: req.clientName,
          redirectTo: u.protocol.startsWith("http") ? u.host : u.protocol,
          local: !u.protocol.startsWith("http") || LOOPBACK.has(u.hostname),
          readOnly: req.readOnly,
          project: req.project ?? null,
        };
      })
      .post(
        "/requests/:id",
        async ({ params, body, set, actor }) => {
          const req = await take(`oauth:req:${params.id}`);
          if (!req) {
            set.status = 404;
            return {
              success: false,
              error:
                "This sign-in request expired. Start it again from the app.",
            };
          }
          if (!body.allow)
            return {
              success: true,
              redirect: withParams(req.redirectUri, {
                error: "access_denied",
                state: req.state,
              }),
            };
          const grant = {
            id: randomToken(12),
            clientId: req.clientId,
            clientName: req.clientName,
            access: body.access === "read" ? "read" : "full",
            siteKeys: body.siteKeys?.length
              ? [...new Set(body.siteKeys)]
              : null,
            projects: body.projects?.length
              ? [...new Set(body.projects)]
              : null,
            created: Date.now(),
            lastUsed: null,
            ...(actor.person && { person: actor.person }),
          };
          await db.expire(`oauth:client:${req.clientId}`, CLIENT_TTL);
          const code = randomToken();
          await writeJson(
            `oauth:code:${sha(code)}`,
            {
              grant,
              clientId: req.clientId,
              redirectUri: req.redirectUri,
              challenge: req.challenge,
            },
            CODE_TTL,
          );
          return {
            success: true,
            redirect: withParams(req.redirectUri, { code, state: req.state }),
          };
        },
        {
          body: t.Object({
            allow: t.Boolean(),
            access: t.Optional(t.Union([t.Literal("full"), t.Literal("read")])),
            siteKeys: t.Optional(
              t.Array(t.String({ maxLength: 64 }), { maxItems: 500 }),
            ),
            projects: t.Optional(
              t.Array(t.String({ maxLength: 64 }), { maxItems: 500 }),
            ),
          }),
        },
      )
      .get("/grants", async (ctx) => {
        const ids = await db.smembers("oauth:grants");
        const grants = await Promise.all(
          ids.map((id) => readJson(`oauth:grant:${id}`)),
        );
        const gone = ids.filter((_, i) => !grants[i]);
        if (gone.length) await db.srem("oauth:grants", ...gone);
        const made = await mintedKeys();
        return grants
          .filter((grant) => ownsGrant(ctx, grant))
          .sort((a, b) => b.created - a.created)
          .map(
            ({
              id,
              clientName,
              access,
              siteKeys,
              projects,
              created,
              lastUsed,
            }) => ({
              id,
              clientName,
              access,
              siteKeys: siteKeys ?? null,
              projects: projects ?? null,
              created,
              lastUsed,
              apiKeys: made
                .filter((k) => k.grant === id)
                .map(({ id, name }) => ({ id, name })),
            }),
          );
      })
      .get("/grants/:id/log", async (ctx) => {
        const { params, set } = ctx;
        if (!ownsGrant(ctx, await readJson(`oauth:grant:${params.id}`))) {
          set.status = 404;
          return { success: false, error: "App not found" };
        }
        return { calls: await toolLog(params.id) };
      })
      .delete(
        "/grants/:id",
        async (ctx) => {
          const { params, query, set } = ctx;
          const held = await readJson(`oauth:grant:${params.id}`);
          if (held && !ownsGrant(ctx, held)) {
            set.status = 404;
            return { success: false, error: "App not found" };
          }
          await db.del(`oauth:grant:${params.id}`);
          await db.del(`oauth:log:${params.id}`);
          await db.srem("oauth:grants", params.id);
          const made = (await mintedKeys()).filter(
            (k) => k.grant === params.id,
          );
          if (query.apiKeys === "delete")
            for (const { id } of made) {
              await db.del(`apikey:${id}`);
              await db.srem("apikeys", id);
              await db.hdel("apikeys:used", id);
            }
          return {
            success: true,
            apiKeys: query.apiKeys === "delete" ? 0 : made.length,
          };
        },
        {
          query: t.Object({
            apiKeys: t.Optional(
              t.Union([t.Literal("keep"), t.Literal("delete")]),
            ),
          }),
        },
      ),
  );
