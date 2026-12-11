import { createHash, createHmac, randomBytes } from "node:crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { db } from "#db";
import { emailQuality, relayDomain } from "./email.js";

const PEPPER_KEY = "account:pepper";
const GMAIL = new Set(["gmail.com", "googlemail.com"]);
const FOLD = {
  "googlemail.com": "gmail.com",
  "protonmail.com": "proton.me",
  "protonmail.ch": "proton.me",
  "pm.me": "proton.me",
  "me.com": "icloud.com",
  "mac.com": "icloud.com",
};
const NO_PLUS = /(^|\.)(yahoo|ymail|rocketmail|aol)\./;
const FASTMAIL = /^([a-z0-9][a-z0-9_-]*)\.(fastmail\.(?:com|fm))$/;
const MAX_IDENTIFIER = 320;
const PAID_TYPES = new Set(["PREMIUM_RATE", "SHARED_COST", "PERSONAL_NUMBER"]);
const TWO_DIGIT_CODES = new Set(
  "20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98".split(
    " ",
  ),
);

let pepper = null;

export async function getPepper() {
  if (pepper) return pepper;
  await db.send("SET", [PEPPER_KEY, randomBytes(32).toString("hex"), "NX"]);
  pepper = await db.get(PEPPER_KEY);
  return pepper;
}

export function resetPepperCache() {
  pepper = null;
}

export function normalizeIdentifier(raw) {
  if (typeof raw !== "string") return null;
  const value = raw.normalize("NFKC").trim().toLowerCase();
  if (!value || value.length > MAX_IDENTIFIER) return null;
  return value;
}

export function phoneOf(value) {
  if (typeof value !== "string") return null;
  const raw = value.normalize("NFKC").trim();
  if (!/^(\+|00)[\d\s().-]+$/.test(raw)) return null;
  const all = raw.replace(/\D/g, "");
  const digits = raw.startsWith("+") ? all : all.slice(2);
  if (!/^[1-9]\d{6,14}$/.test(digits)) return null;
  const callingCode = "17".includes(digits[0])
    ? digits[0]
    : TWO_DIGIT_CODES.has(digits.slice(0, 2))
      ? digits.slice(0, 2)
      : digits.slice(0, 3);
  const parsed = parsePhoneNumberFromString(`+${digits}`);
  return {
    e164: parsed?.number ?? `+${digits}`,
    callingCode,
    type: parsed?.getType() ?? null,
  };
}

export const paidNumber = (type) => PAID_TYPES.has(type);

export const identifierKey = (normalized) =>
  phoneOf(normalized)?.e164 ?? normalized;

export const bindingOf = (normalized) =>
  createHash("sha256").update(normalized).digest("hex");

function splitEmail(value) {
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return null;
  const domain = value.slice(at + 1);
  if (!/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(domain)) return null;
  return { local: value.slice(0, at), domain };
}

function mailbox(parts) {
  let { local, domain } = parts;
  const sub = domain.match(FASTMAIL);
  const fastmail = !!sub;
  if (sub) {
    local = sub[1];
    domain = sub[2];
  }
  const plus = !NO_PLUS.test(domain) && local.includes("+");
  if (plus) local = local.split("+")[0];
  const dotted = GMAIL.has(domain) && local.includes(".");
  if (dotted) local = local.replaceAll(".", "");
  return {
    local,
    domain: FOLD[domain] ?? domain,
    subaddress: fastmail || dotted || (plus && !!local),
  };
}

export function canonicalEmail(value) {
  const parts = splitEmail(value);
  if (!parts) return null;
  const { local, domain } = mailbox(parts);
  if (!local) return null;
  return `${local}@${domain}`;
}

export function emailFeatures(value) {
  const parts = splitEmail(value);
  if (!parts)
    return value.includes("@") && !phoneOf(value)
      ? { domain: null, invalid: true }
      : null;
  const { local, domain } = parts;
  const relay = relayDomain(domain);
  const quality = emailQuality(local, domain);
  return {
    domain,
    localLength: local.length,
    localDigits: (local.match(/[0-9]/g) ?? []).length,
    plusTag: local.includes("+"),
    dotted: GMAIL.has(domain) && local.includes("."),
    subaddress: mailbox(parts).subaddress,
    relay,
    ...quality,
    generated: quality.generated && !relay,
  };
}

export async function accountHash(siteKey, binding) {
  return createHmac("sha256", await getPepper())
    .update(`${siteKey}|${binding}`)
    .digest("hex")
    .slice(0, 32);
}

export const phoneHash = (siteKey, e164) => accountHash(siteKey, `tel:${e164}`);

export const siteFingerprint = async (siteKey, fingerprint, country) =>
  (await accountHash(siteKey, `sfp:${fingerprint}|${country ?? ""}`)).slice(
    0,
    16,
  );

export const siteDevice = async (siteKey, device) =>
  (await accountHash(siteKey, `sdev:${device}`)).slice(0, 16);

export async function resolveIdentity(siteKey, { identifier, id, phone }) {
  const normalized = normalizeIdentifier(identifier);
  const userId =
    typeof id === "string" && id && id.length <= MAX_IDENTIFIER ? id : null;
  if (!normalized && !userId) return null;
  const typedPhone = phoneOf(normalized);
  const key = typedPhone?.e164 ?? normalized;
  const binding = key ? bindingOf(key) : null;
  const canonical =
    normalized && !typedPhone ? canonicalEmail(normalized) : null;
  const tel = phone?.e164 ?? typedPhone?.e164;
  const [ident, user, canon, typed, phoneId, block] = await Promise.all([
    key ? accountHash(siteKey, bindingOf(key)) : null,
    userId ? accountHash(siteKey, `uid:${bindingOf(userId)}`) : null,
    canonical && canonical !== normalized
      ? accountHash(siteKey, bindingOf(canonical))
      : null,
    key && key !== normalized
      ? accountHash(siteKey, bindingOf(normalized))
      : null,
    tel ? phoneHash(siteKey, tel) : null,
    tel ? accountHash(siteKey, `blk:${tel.slice(0, -4)}`) : null,
  ]);
  const mapped = ident ? await db.get(`acmap:${siteKey}:${ident}`) : null;
  return {
    binding,
    ident: mapped ?? ident ?? user,
    account: user ?? mapped ?? ident,
    mapped: !!mapped,
    canonical: canon ?? ident,
    email: normalized && !typedPhone ? emailFeatures(normalized) : null,
    callingCode: phone?.callingCode ?? typedPhone?.callingCode ?? null,
    phoneType: phone?.type ?? typedPhone?.type ?? null,
    typed,
    phone: phoneId,
    phoneBlock: block?.slice(0, 16) ?? null,
  };
}
