import { randomBytes, randomInt } from "node:crypto";
import { changeEmail, db, incrWithTtl } from "#db";
import { sameHex, tokenId } from "../secret-hash.js";
import { accessOf, allows, cleanAccess, grantFor } from "./access.js";
import { dropTwoFactor } from "./two-factor.js";

const HOUR = 3600;
export const LINK_TTL = {
  invite: 7 * 24 * HOUR,
  reset: HOUR,
  magic: 900,
  once: 60,
};

const FIELDS = [
  "name",
  "email",
  "created",
  "password",
  "admin",
  "access",
  "disabled",
  "passkeys",
  "gen",
  "invitedBy",
  "joined",
  "alerts",
  "codeAlways",
];

export const cleanEmail = (value) => {
  const email = String(value ?? "")
    .trim()
    .toLowerCase();
  return email.length <= 254 &&
    /^[^\s@<>"',;:\\]+@[^\s@<>"',;:\\]+\.[^\s@<>"',;:\\]+$/.test(email)
    ? email
    : null;
};

const emailKey = (email) => `person-email:${tokenId(email)}`;
const parse = (raw, fallback) => (raw ? JSON.parse(raw) : fallback);

export async function getPerson(id) {
  if (!/^[0-9a-f]{20}$/.test(id ?? "")) return null;
  const row = await db.hmget(`person:${id}`, FIELDS);
  const f = Object.fromEntries(FIELDS.map((name, i) => [name, row[i]]));
  if (!f.email) return null;
  return {
    id,
    name: f.name || "",
    email: f.email,
    created: Number(f.created),
    password: f.password || null,
    admin: f.admin === "true",
    access: cleanAccess(parse(f.access, {})),
    disabled: f.disabled === "true",
    passkeys: parse(f.passkeys, []),
    gen: Number(f.gen) || 0,
    invitedBy: f.invitedBy || null,
    joined: Number(f.joined) || null,
    alerts: f.alerts === "true",
    codeAlways: f.codeAlways === "true",
  };
}

export async function personByEmail(email) {
  const person = await getPerson(await db.get(emailKey(email)));
  return person?.email === email ? person : null;
}

export async function listPeople() {
  const people = await Promise.all(
    (await db.smembers("people")).map(getPerson),
  );
  return people
    .filter(Boolean)
    .sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
}

const claimEmail = async (email, id) =>
  (await db.send("SET", [emailKey(email), id, "NX"])) === "OK";

export async function createPerson({
  email,
  name = "",
  admin = false,
  access = {},
  password,
  invitedBy,
  joined,
}) {
  const id = randomBytes(10).toString("hex");
  if (!(await claimEmail(email, id))) return null;
  await db.hmset(`person:${id}`, [
    "email",
    email,
    "name",
    name,
    "created",
    String(Date.now()),
    "admin",
    String(admin),
    "access",
    JSON.stringify(cleanAccess(access)),
    ...(password ? ["password", password] : []),
    ...(invitedBy ? ["invitedBy", invitedBy] : []),
    ...(joined ? ["joined", String(Date.now())] : []),
  ]);
  await db.sadd("people", id);
  return getPerson(id);
}

export async function updatePerson(person, patch) {
  if (patch.email && patch.email !== person.email) {
    if (
      !(await changeEmail(
        person.id,
        person.email,
        patch.email,
        emailKey(person.email),
        emailKey(patch.email),
      ))
    )
      return null;
  }
  const values = Object.entries({
    ...patch,
    ...(patch.access && { access: JSON.stringify(cleanAccess(patch.access)) }),
    ...(patch.passkeys && { passkeys: JSON.stringify(patch.passkeys) }),
  }).filter(([k, v]) => k !== "email" && v !== undefined);
  if (values.length)
    await db.hmset(
      `person:${person.id}`,
      values.flatMap(([k, v]) => [k, String(v)]),
    );
  return getPerson(person.id);
}

export const cancelLinks = (person) =>
  db.send("HINCRBY", [`person:${person.id}`, "gen", "1"]);

export async function makeLink(person, kind, extra) {
  const token = randomBytes(32).toString("base64url");
  const { gen } = person;
  await db.send("SET", [
    `sign-link:${tokenId(token)}`,
    JSON.stringify({ ...extra, person: person.id, kind, gen }),
    "EX",
    String(LINK_TTL[kind]),
  ]);
  return token;
}

const LINK = /^[\w-]{43}$/;

export async function readLink(token) {
  if (!LINK.test(token ?? "")) return null;
  const link = parse(await db.get(`sign-link:${tokenId(token)}`), null);
  const person = link && (await getPerson(link.person));
  if (!person || person.disabled || person.gen !== link.gen) return null;
  return { ...link, person };
}

export async function useLink(token) {
  const link = await readLink(token);
  if (!link || !(await db.del(`sign-link:${tokenId(token)}`))) return null;
  if (link.ticket) await db.del(link.ticket);
  return link;
}

const MAIL_TRIES = 5;
const mailCodeKey = (ticket) => `sign-mail:${tokenId(ticket)}`;
const mailCodeHash = (ticket, code) => tokenId(`${ticket}:${code}`);

export async function makeMailCode(person, ticket) {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const token = await makeLink(person, "magic", {
    ticket: mailCodeKey(ticket),
  });
  await db.send("SET", [
    mailCodeKey(ticket),
    JSON.stringify({ token: tokenId(token), code: mailCodeHash(ticket, code) }),
    "EX",
    String(LINK_TTL.magic),
  ]);
  return { token, code };
}

export async function useMailCode(ticket, entered) {
  if (!LINK.test(ticket)) return {};
  const tries = await incrWithTtl(
    `sign-mail-tries:${tokenId(ticket)}`,
    LINK_TTL.magic,
  );
  if (tries > MAIL_TRIES) return { limited: true };
  const held = parse(await db.get(mailCodeKey(ticket)), null);
  const code = entered.replace(/\s/g, "");
  if (!held || !sameHex(held.code, mailCodeHash(ticket, code))) return {};
  const link = parse(await db.get(`sign-link:${held.token}`), null);
  const person = link && (await getPerson(link.person));
  if (!person || person.disabled || person.gen !== link.gen) return {};
  if (!(await db.del(`sign-link:${held.token}`))) return {};
  await db.del(mailCodeKey(ticket));
  return { person };
}

export async function endSessions(id, keep) {
  const hashes = await db.smembers(`person-sessions:${id}`);
  await Promise.all(
    hashes
      .filter((hash) => hash !== keep)
      .flatMap((hash) => [
        db.del(`session:${hash}`, `session-seen:${hash}`),
        db.srem("sessions", hash),
        db.srem(`person-sessions:${id}`, hash),
      ]),
  );
}

export const apiKeysOf = async (id) => {
  const ids = await db.smembers("apikeys");
  const owners = await Promise.all(
    ids.map((key) => db.hget(`apikey:${key}`, "person")),
  );
  return ids.filter((_, i) => owners[i] === id);
};

export const noteSeen = (id, at) => db.hset("people:seen", id, String(at));

export async function seenTimes(ids) {
  const times = ids.length ? await db.hmget("people:seen", ids) : [];
  return new Map(ids.map((id, i) => [id, Number(times[i]) || null]));
}

export const appsOf = async (id) => {
  const ids = await db.smembers("oauth:grants");
  const grants = await Promise.all(
    ids.map((grant) => db.get(`oauth:grant:${grant}`)),
  );
  return ids.filter((_, i) => parse(grants[i], null)?.person === id);
};

export async function deletePerson(person) {
  const [keys, apps, logins] = await Promise.all([
    apiKeysOf(person.id),
    appsOf(person.id),
    db.smembers(`person-logins:${person.id}`),
  ]);
  await db.del(`person:${person.id}`);
  await db.srem("people", person.id);
  await db.hdel("people:seen", person.id);
  await db.del(emailKey(person.email));
  await endSessions(person.id);
  for (const { id } of person.passkeys) await db.del(`passkey:${tokenId(id)}`);
  for (const login of logins) await db.del(login);
  await db.del(
    `person-logins:${person.id}`,
    `person-sessions:${person.id}`,
    `person-browsers:${person.id}`,
  );
  await dropTwoFactor(person.id);
  for (const id of keys) {
    await db.del(`apikey:${id}`);
    await db.srem("apikeys", id);
    await db.hdel("apikeys:used", id);
  }
  for (const id of apps) {
    await db.del(`oauth:grant:${id}`, `oauth:log:${id}`);
    await db.srem("oauth:grants", id);
  }
}

export const canSignIn = (person) =>
  !person.disabled &&
  (!!person.password || !!person.passkeys.length || !!person.joined);

export async function otherAdmins(id) {
  return (await listPeople()).filter(
    (p) => p.id !== id && p.admin && canSignIn(p),
  );
}

export const managesProject = (manager, pid) =>
  !manager || allows(accessOf(grantFor(manager.access, pid)), { manage: true });

export const managesAny = (manager) =>
  !manager ||
  !!accessOf(manager.access.all).manage ||
  Object.keys(manager.access.projects).some((pid) =>
    managesProject(manager, pid),
  );

export const managesEverything = (manager) =>
  !manager ||
  (!!accessOf(manager.access.all).manage &&
    Object.keys(manager.access.projects).every((pid) =>
      managesProject(manager, pid),
    ));

export function managesAllOf(manager, person) {
  if (!manager) return true;
  if (person.admin) return false;
  if (person.access.all && !managesEverything(manager)) return false;
  return Object.keys(person.access.projects).every((pid) =>
    managesProject(manager, pid),
  );
}

export async function moveAccess(from, to) {
  for (const person of await listPeople()) {
    const { [from]: grant, ...projects } = person.access.projects;
    if (!grant) continue;
    if (to) projects[to] = grant;
    await updatePerson(person, { access: { ...person.access, projects } });
  }
}
