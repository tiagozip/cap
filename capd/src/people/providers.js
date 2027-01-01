import { createHash, randomBytes } from "node:crypto";
import { createLocalJWKSet, jwtVerify } from "jose";
import { db } from "#db";
import { tokenId } from "../secret-hash.js";
import { providerSecret } from "./sign-in-settings.js";
import {
  cleanEmail,
  createPerson,
  getPerson,
  listPeople,
  personByEmail,
} from "./store.js";

const STATE_TTL = 600;
const TIMEOUT_MS = 10_000;
const GOOGLE = "https://accounts.google.com";

const ask = async (url, init = {}) => {
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...init,
    headers: {
      accept: "application/json",
      "user-agent": "Cap",
      ...init.headers,
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(`answered ${res.status}`);
  return body;
};

export const issuerOf = (provider) =>
  provider.type === "google"
    ? GOOGLE
    : String(provider.issuer ?? "").replace(/\/+$/, "");

export async function discover(provider) {
  const issuer = issuerOf(provider);
  const found = await ask(`${issuer}/.well-known/openid-configuration`);
  if (String(found.issuer).replace(/\/+$/, "") !== issuer)
    throw new Error("named a different issuer");
  if (!found.authorization_endpoint || !found.token_endpoint)
    throw new Error("has no sign-in address");
  const local = new URL(issuer).protocol === "http:";
  for (const endpoint of [
    found.authorization_endpoint,
    found.token_endpoint,
    found.jwks_uri,
  ]) {
    const url = new URL(endpoint);
    if (
      url.protocol !== "https:" &&
      !(local && url.origin === new URL(issuer).origin)
    )
      throw new Error("needs secure sign-in and signing key addresses");
  }
  return found;
}

const callbackOf = (origin, provider) =>
  `${origin}/auth/provider/${provider.id}/callback`;

export async function startProvider(provider, origin, link) {
  const state = randomBytes(32).toString("base64url");
  const nonce = randomBytes(16).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const github = provider.type === "github";
  const endpoint = github
    ? "https://github.com/login/oauth/authorize"
    : (await discover(provider)).authorization_endpoint;
  const url = new URL(endpoint);
  const params = {
    client_id: provider.clientId,
    redirect_uri: callbackOf(origin, provider),
    response_type: "code",
    scope: github ? "read:user user:email" : "openid email profile",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    ...(!github && { nonce }),
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  await db.send("SET", [
    `sign-in-state:${tokenId(state)}`,
    JSON.stringify({ provider: provider.id, nonce, verifier, origin, link }),
    "EX",
    String(STATE_TTL),
  ]);
  return { url: url.href, state };
}

export async function takeState(state) {
  if (!/^[\w-]{43}$/.test(state ?? "")) return null;
  const raw = await db.getdel(`sign-in-state:${tokenId(state)}`);
  return raw ? JSON.parse(raw) : null;
}

async function whoFromGitHub(token) {
  const headers = { authorization: `Bearer ${token.access_token}` };
  const [user, emails] = await Promise.all([
    ask("https://api.github.com/user", { headers }),
    ask("https://api.github.com/user/emails", { headers }),
  ]);
  const email = emails.find((e) => e.primary && e.verified)?.email;
  return { subject: String(user.id), email, name: user.name || user.login };
}

async function whoFromOidc(provider, token, nonce, metadata) {
  const keys = createLocalJWKSet(await ask(metadata.jwks_uri));
  const { payload: claims } = await jwtVerify(token.id_token, keys, {
    algorithms: [
      "RS256",
      "RS384",
      "RS512",
      "PS256",
      "PS384",
      "PS512",
      "ES256",
      "ES384",
      "ES512",
      "EdDSA",
      "Ed25519",
    ],
    issuer: metadata.issuer,
    audience: provider.clientId,
    requiredClaims: ["sub", "exp", "iat", "nonce"],
    clockTolerance: 60,
  });
  const audience = [claims.aud].flat();
  if (
    ((audience.length > 1 || claims.azp !== undefined) &&
      claims.azp !== provider.clientId) ||
    claims.nonce !== nonce ||
    typeof claims.sub !== "string" ||
    !claims.sub
  )
    throw new Error("sent a sign-in Cap can't trust");
  return {
    subject: String(claims.sub),
    email:
      claims.email_verified === true ||
      (claims.email_verified === undefined && provider.trustEmails)
        ? claims.email
        : null,
    name: claims.name || claims.preferred_username || "",
    hosted: claims.hd,
  };
}

export async function finishProvider(provider, code, held) {
  const github = provider.type === "github";
  const metadata = github ? null : await discover(provider);
  const endpoint = github
    ? "https://github.com/login/oauth/access_token"
    : metadata.token_endpoint;
  const token = await ask(endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackOf(held.origin, provider),
      client_id: provider.clientId,
      client_secret: providerSecret(provider) ?? "",
      code_verifier: held.verifier,
    }).toString(),
  });
  return github
    ? whoFromGitHub(token)
    : whoFromOidc(provider, token, held.nonce, metadata);
}

const domainAccess = (provider, email, hosted) => {
  const domain = email.split("@")[1];
  const rule = provider.domains?.find((d) => d.domain === domain);
  if (!rule) return null;
  return provider.type === "google" && hosted !== domain ? null : rule.access;
};

export async function linkedProviders(personId, providers) {
  const logins = await db.smembers(`person-logins:${personId}`);
  const ids = new Set(logins.map((k) => k.split(":")[1]).filter(Boolean));
  return providers
    .filter((p) => ids.has(p.id))
    .map(({ id, type, name }) => ({ id, type, name }));
}

export async function unlinkPersonProvider(personId, providerId) {
  const mine = `person-logins:${personId}`;
  let removed = false;
  for (const login of await db.smembers(mine)) {
    if (login.startsWith(`person-login:${providerId}:`)) {
      await db.del(login);
      await db.srem(mine, login);
      removed = true;
    }
  }
  return removed;
}

export async function unlinkProvider(id) {
  for (const { id: person } of await listPeople())
    await unlinkPersonProvider(person, id);
}

const loginOf = (provider, who) =>
  `person-login:${provider.id}:${tokenId(JSON.stringify([provider.issuer ?? provider.type, who.subject]))}`;

const hasLogin = async (personId, provider) =>
  (await db.smembers(`person-logins:${personId}`)).some((key) =>
    key.startsWith(`person-login:${provider.id}:`),
  );

export async function connectProvider(provider, who, person) {
  const login = loginOf(provider, who);
  const owner = await getPerson(await db.get(login));
  if (owner && owner.id !== person.id) return "taken";
  if (owner) return null;
  if (await hasLogin(person.id, provider)) return "another";
  await db.set(login, person.id);
  await db.sadd(`person-logins:${person.id}`, login);
  return null;
}

export async function personFor(provider, who) {
  const login = loginOf(provider, who);
  const linked = await getPerson(await db.get(login));
  if (linked) return linked;
  const email = cleanEmail(who.email);
  if (!email) return null;
  const known = await personByEmail(email);
  const access = known ? null : domainAccess(provider, email, who.hosted);
  if (!known && !access) return null;
  const person =
    known ??
    (await createPerson({
      email,
      name: String(who.name ?? "").slice(0, 80),
      access,
    })) ??
    (await personByEmail(email));
  if (await hasLogin(person.id, provider)) return null;
  await db.set(login, person.id);
  await db.sadd(`person-logins:${person.id}`, login);
  return person;
}
