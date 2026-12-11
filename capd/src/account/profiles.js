import { db, hgetall } from "#db";
import {
  accountHash,
  bindingOf,
  identifierKey,
  normalizeIdentifier,
  phoneOf,
  resolveIdentity,
} from "./identity.js";
import {
  forgetAccount,
  parseFactors,
  parseProfile,
  profileFields,
} from "./store.js";

const PROFILE_TTL = 180 * 86_400;
const UNKNOWN_LABEL_TTL = 2 * 86_400;
const MAX_ALIASES = 16;
const MAX_LABEL = 120;
const MAX_AVATAR = 512;
const SHORT = /^[0-9a-f]{16}$/;

export const labelOf = (value) =>
  typeof value === "string" && value.trim()
    ? value.trim().slice(0, MAX_LABEL)
    : null;

export function avatarOf(value) {
  if (typeof value !== "string" || value.trim().length > MAX_AVATAR)
    return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" &&
      url.hostname &&
      !url.username &&
      !url.password &&
      url.href.length <= MAX_AVATAR
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const aliasesOf = (input) =>
  [
    ...new Set(
      [
        input.emails,
        input.usernames,
        input.phones,
        input.aliases,
        input.email,
        input.username,
        input.phone,
      ]
        .flat()
        .map(normalizeIdentifier)
        .filter(Boolean)
        .map(identifierKey),
    ),
  ].slice(0, MAX_ALIASES);

export async function saveLabel(sk, account, label, { name, avatar } = {}) {
  const key = `acct:${sk}:${account}`;
  const fields = [
    ...(label ? ["lb", label] : []),
    ...(name ? ["nm", name] : []),
    ...(avatar ? ["av", avatar] : []),
  ];
  const cleared = [name === "" && "nm", avatar === "" && "av"].filter(Boolean);
  if (!fields.length && !cleared.length) return;
  await Promise.all([
    Promise.all([
      fields.length && db.send("HSET", [key, ...fields]),
      cleared.length && db.send("HDEL", [key, ...cleared]),
    ]).then(() => db.send("EXPIRE", [key, String(PROFILE_TTL)])),
    label &&
      db.send("SET", [
        `acl:${sk}:${account.slice(0, 16)}`,
        label,
        "EX",
        String(PROFILE_TTL),
      ]),
  ]);
}

export function maskLabel(value) {
  if (typeof value !== "string" || !value) return null;
  const at = value.lastIndexOf("@");
  if (at > 0) return `${value[0]}•••${value.slice(at)}`;
  const phone = phoneOf(value);
  if (phone) return `+${phone.callingCode}•••${phone.e164.slice(-2)}`;
  return `${[...value][0]}•••`;
}

export async function saveFallbackLabel(sk, account, label, exists) {
  if (!label) return;
  const key = `acct:${sk}:${account}`;
  if (exists) {
    if (Number(await db.send("HSETNX", [key, "lb", label])) !== 1) return;
    await db.send("EXPIRE", [key, String(PROFILE_TTL)]);
  }
  await db.send("SET", [
    `acl:${sk}:${account.slice(0, 16)}`,
    exists ? label : maskLabel(label),
    ...(exists ? [] : ["NX"]),
    "EX",
    String(exists ? PROFILE_TTL : UNKNOWN_LABEL_TTL),
  ]);
}

export async function syncProfile(sk, input, { merge = false } = {}) {
  const id =
    typeof input?.id === "string" || typeof input?.id === "number"
      ? String(input.id)
      : null;
  if (!id) return { error: "missing_id" };
  const identity = await resolveIdentity(sk, { id });
  const key = `acct:${sk}:${identity.account}`;
  if (input.deleted === true) {
    await forgetProfile(sk, identity.account);
    await forgetAccount(sk, identity);
    return { deleted: true };
  }
  if (parseFactors(input.factors) === false) return { error: "unknown_factor" };
  const clears = (v) => v === null || (typeof v === "string" && !v.trim());
  const avatar = clears(input.avatar)
    ? ""
    : input.avatar === undefined
      ? undefined
      : avatarOf(input.avatar);
  if (avatar === null) return { error: "invalid_avatar" };
  const name = clears(input.name)
    ? ""
    : input.name === undefined
      ? undefined
      : typeof input.name === "string" && input.name.trim().length <= MAX_LABEL
        ? input.name.trim()
        : null;
  if (name === null) return { error: "invalid_name" };
  const aliases = aliasesOf(input);
  const hashes = await Promise.all(
    aliases.map((a) => accountHash(sk, bindingOf(a))),
  );
  const fields = profileFields(parseProfile(input));
  if (typeof input.emailVerified === "boolean")
    fields.push("evf", input.emailVerified ? "1" : "0");
  const record = await hgetall(key);
  const verified = input.emailVerified ?? record.evf === "1";
  const owners = hashes.length
    ? await db.mget(...hashes.map((h) => `acmap:${sk}:${h}`))
    : [];
  const taken = await Promise.all(
    hashes.map(
      async (h, i) =>
        !verified &&
        aliases[i].includes("@") &&
        !!owners[i] &&
        owners[i] !== identity.account &&
        Number(
          await db.send("HEXISTS", [`acct:${sk}:${owners[i]}`, `al:${h}`]),
        ) > 0,
    ),
  );
  const idents = hashes.filter((_, i) => !taken[i]);
  const listed = [
    "emails",
    "usernames",
    "phones",
    "aliases",
    "email",
    "username",
    "phone",
  ].some((k) => input[k] !== undefined);
  const stale = Object.keys(record)
    .filter((f) => f.startsWith("al:"))
    .map((f) => f.slice(3))
    .filter((h) => listed && !merge && !hashes.includes(h));
  const ttl = String(PROFILE_TTL);
  await Promise.all([
    fields.length && db.send("HSET", [key, ...fields]),
    idents.length &&
      db.send("HSET", [key, ...idents.flatMap((h) => [`al:${h}`, "1"])]),
    stale.length && db.send("HDEL", [key, ...stale.map((h) => `al:${h}`)]),
    stale.length &&
      db.send(
        "DEL",
        stale.map((h) => `acmap:${sk}:${h}`),
      ),
    ...idents.map((h) =>
      db.send("SET", [`acmap:${sk}:${h}`, identity.account, "EX", ttl]),
    ),
    saveLabel(sk, identity.account, labelOf(input.label), { name, avatar }),
    !labelOf(input.label) &&
      saveFallbackLabel(
        sk,
        identity.account,
        aliases.find((_, i) => !taken[i]),
        true,
      ),
    db.send("SET", [
      `ach:${sk}:${identity.account.slice(0, 16)}`,
      identity.account,
      "EX",
      ttl,
    ]),
    db.send("HSETNX", [key, "first", String(Date.now())]),
    db.send("EXPIRE", [key, ttl]),
  ]);
  return { aliases: idents.length };
}

export async function forgetProfile(sk, account) {
  const record = await hgetall(`acct:${sk}:${account}`);
  const keys = Object.keys(record)
    .filter((f) => f.startsWith("al:"))
    .map((f) => `acmap:${sk}:${f.slice(3)}`);
  keys.push(`acl:${sk}:${account.slice(0, 16)}`);
  await db.send("DEL", keys);
}

export async function labels(sk, hashes) {
  const list = [...new Set(hashes)].filter((h) => SHORT.test(h));
  if (!list.length) return {};
  const values = await db.mget(...list.map((h) => `acl:${sk}:${h}`));
  return Object.fromEntries(
    list.map((h, i) => [h, values[i]]).filter(([, v]) => v),
  );
}

export async function people(sk, hashes) {
  const list = [...new Set(hashes)].filter((h) => SHORT.test(h));
  if (!list.length) return {};
  const [names, fulls] = await Promise.all([
    db.mget(...list.map((h) => `acl:${sk}:${h}`)),
    db.mget(...list.map((h) => `ach:${sk}:${h}`)),
  ]);
  const extra = await Promise.all(
    fulls.map((full) =>
      full ? db.send("HMGET", [`acct:${sk}:${full}`, "lb", "nm", "av"]) : null,
    ),
  );
  return Object.fromEntries(
    list
      .map((h, i) => {
        const [lb, nm, av] = extra[i] ?? [];
        return [
          h,
          {
            label: names[i] || lb || null,
            name: nm || null,
            avatar: av || null,
          },
        ];
      })
      .filter(([, p]) => p.label || p.name || p.avatar),
  );
}
