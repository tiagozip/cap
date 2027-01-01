import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { db, incrWithTtl } from "#db";
import { openSecret, sealSecret } from "../secret-box.js";
import { sameHex, tokenId } from "../secret-hash.js";

export const TWO_FACTOR_SCOPE = "@two-factor";
export const ADMIN_KEY_ID = "admin-key";

const PERIOD = 30;
const DIGITS = 6;
const SETUP_TTL = 600;
const TRIES = 10;
const TRIES_TTL = 900;
const MAIL_TTL = 600;
const MAILS_PER_HOUR = 10;
const RECOVERY_CODES = 10;
const RECOVERY_LENGTH = 12;
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const twoFactorKey = (id) => `two-factor:${id}`;
const codesKey = (id) => `two-factor-codes:${id}`;
const emailKey = (id) => `two-factor-email:${id}`;
const mailsKey = (id) => `two-factor-mails:${id}`;
const mailKey = (id, scope) => `two-factor-mail:${id}:${tokenId(scope)}`;
const setupKey = (id) => `two-factor-setup:${id}`;

const toBase32 = (bytes) => {
  const bits = Array.from(bytes, (b) => b.toString(2).padStart(8, "0")).join(
    "",
  );
  return bits
    .match(/.{5}/g)
    .reduce((out, b) => out + BASE32[parseInt(b, 2)], "");
};

const fromBase32 = (text) => {
  const bits = Array.from(text, (c) =>
    BASE32.indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};

export const totp = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** DIGITS).padStart(
    DIGITS,
    "0",
  );
};

export const currentStep = () => Math.floor(Date.now() / 1000 / PERIOD);

const plain = (code) =>
  String(code ?? "")
    .toLowerCase()
    .replace(/[\s-]/g, "");

const codeHash = (id, code) => tokenId(`${id}:${code}`);

async function usesCode(id, secret, code) {
  const now = currentStep();
  const step = [now, now - 1, now + 1].find((s) =>
    timingSafeEqual(Buffer.from(totp(secret, s)), Buffer.from(code)),
  );
  if (step === undefined) return false;
  return (
    (await db.send("SET", [
      `two-factor-used:${id}:${step}`,
      "1",
      "EX",
      String(PERIOD * 4),
      "NX",
    ])) === "OK"
  );
}

const tooManyTries = async (id) =>
  (await incrWithTtl(`two-factor-tries:${id}`, TRIES_TTL)) > TRIES;

export const hasAppCodes = (id) => db.exists(twoFactorKey(id)).then(Boolean);
export const hasEmailCodes = (id) => db.exists(emailKey(id)).then(Boolean);

const BY_MAIL = new Set(["Email link", "Email code"]);

export async function secondSteps(id, method) {
  const [app, email] = await Promise.all([hasAppCodes(id), hasEmailCodes(id)]);
  return [app && "app", email && !BY_MAIL.has(method) && "email"].filter(
    Boolean,
  );
}

export const hasTwoFactor = async (id) => (await secondSteps(id)).length > 0;

export async function twoFactorState(id) {
  const steps = await secondSteps(id);
  if (!steps.length) return { on: false };
  return {
    on: true,
    app: steps.includes("app"),
    email: steps.includes("email"),
    codesLeft: (await db.smembers(codesKey(id))).length,
  };
}

export async function newMailCode(id, scope) {
  if ((await incrWithTtl(mailsKey(id), 3600)) > MAILS_PER_HOUR) return null;
  const code = String(randomInt(10 ** DIGITS)).padStart(DIGITS, "0");
  await db.send("SET", [
    mailKey(id, scope),
    codeHash(id, code),
    "EX",
    String(MAIL_TTL),
  ]);
  return code;
}

const usesMailCode = async (id, scope, code) => {
  const key = mailKey(id, scope);
  const held = await db.get(key);
  return !!held && sameHex(held, codeHash(id, code)) && !!(await db.del(key));
};

export async function finishEmailCodes(id, scope, entered) {
  if (await tooManyTries(id)) return { limited: true };
  if (!(await usesMailCode(id, scope, plain(entered)))) return {};
  const codes = (await hasTwoFactor(id)) ? null : await newRecoveryCodes(id);
  await db.set(emailKey(id), String(Date.now()));
  return { on: true, codes };
}

export async function startTwoFactor(id, label) {
  const secret = toBase32(randomBytes(20));
  await db.send("SET", [
    setupKey(id),
    sealSecret(TWO_FACTOR_SCOPE, secret),
    "EX",
    String(SETUP_TTL),
  ]);
  return {
    secret,
    uri: `otpauth://totp/${encodeURIComponent(`Cap:${label}`)}?secret=${secret}&issuer=Cap`,
  };
}

export async function newRecoveryCodes(id) {
  const codes = Array.from({ length: RECOVERY_CODES }, () =>
    Array.from(
      { length: RECOVERY_LENGTH },
      () => LETTERS[randomInt(LETTERS.length)],
    ).join(""),
  );
  await db.del(codesKey(id));
  await db.sadd(codesKey(id), ...codes.map((code) => codeHash(id, code)));
  return codes.map((code) => code.match(/.{4}/g).join("-"));
}

export async function finishTwoFactor(id, entered) {
  const code = plain(entered);
  if (await tooManyTries(id)) return { limited: true };
  const sealed = await db.get(setupKey(id));
  const secret = sealed && openSecret(TWO_FACTOR_SCOPE, sealed);
  if (!secret) return { expired: true };
  if (!/^\d{6}$/.test(code) || !(await usesCode(id, secret, code))) return {};
  if (!(await db.del(setupKey(id)))) return { expired: true };
  const codes = await newRecoveryCodes(id);
  await db.set(
    twoFactorKey(id),
    JSON.stringify({ sealed, created: Date.now() }),
  );
  return { codes };
}

export async function checkTwoFactor(id, entered, mailScope) {
  const code = plain(entered);
  if (!/^\d{6}$/.test(code))
    return {
      ok:
        code.length === RECOVERY_LENGTH &&
        Number(await db.srem(codesKey(id), codeHash(id, code))) > 0,
    };
  if (await tooManyTries(id)) return { ok: false, limited: true };
  const held = JSON.parse((await db.get(twoFactorKey(id))) ?? "null");
  const secret = held && openSecret(TWO_FACTOR_SCOPE, held.sealed);
  return {
    ok:
      (!!secret && (await usesCode(id, secret, code))) ||
      (!!mailScope && (await usesMailCode(id, mailScope, code))),
  };
}

export const dropTwoFactor = (id) =>
  db.del(twoFactorKey(id), emailKey(id), codesKey(id), setupKey(id));

export async function dropSecondStep(id, step) {
  const left = (await secondSteps(id)).filter((s) => s !== step);
  if (!left.length) return dropTwoFactor(id);
  await db.del(step === "app" ? twoFactorKey(id) : emailKey(id));
}

export const codeError = ({ limited, expired }) =>
  limited
    ? [429, "Too many tries. Wait 15 minutes or use a recovery code."]
    : expired
      ? [410, "This setup expired. Start again."]
      : [403, "That code didn't work. Enter the newest one."];
