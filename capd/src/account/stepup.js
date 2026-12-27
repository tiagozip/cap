import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { db, hgetall, incrWithTtl } from "#db";
import { accountHash, getPepper, paidNumber, phoneHash } from "./identity.js";
import { accountConfig, refusedNumber } from "./policy.js";
import { networksOf } from "./reputation.js";
import {
  browserPrint,
  deviceFamily,
  learnCallingCode,
  networkOf,
  provenVisitor,
  recordPhoneBlock,
  recordPhoneSms,
  recordSms,
  seeBrowser,
  seenField,
  smsCounts,
  trustDevice,
  trustNetwork,
} from "./store.js";

const TTL_SECONDS = 600;
const MAX_TRIES = 5;
const GUESS_LIMIT = 20;
const GUESS_TTL = 2 * 86_400;
const MAX_PER_HOUR = 5;
const MAX_PER_DAY = 10;
const MAX_UNPROVEN_PER_DAY = 30;
const MAX_STRANGER_CEILING = 10;
const UNUSED_TTL = 86_400;
const BUMP_TRIES =
  "if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end return redis.call('HINCRBY', KEYS[1], 't', 1)";

export const CHANNELS = ["email", "sms"];

const digest = async (code) =>
  createHmac("sha256", await getPepper())
    .update(code)
    .digest();

const guessKey = (sk, account, now) =>
  `acqg:${sk}:${account}:${Math.floor(now / 86_400_000)}`;

export async function issueStepup(
  sk,
  identity,
  {
    ctx,
    event,
    channel = "email",
    callingCode,
    number = null,
    tokenId,
    config = accountConfig(),
  },
) {
  const now = Date.now();
  const hour = Math.floor(now / 3_600_000);
  const day = Math.floor(now / 86_400_000);
  const sms = channel === "sms";
  if (sms && !ctx?.ip) return { error: "sms_needs_visitor" };
  const [phone, block] = number
    ? await Promise.all([
        phoneHash(sk, number.e164),
        accountHash(sk, `blk:${number.e164.slice(0, -4)}`).then((h) =>
          h.slice(0, 16),
        ),
      ])
    : [identity.phone, identity.phoneBlock ?? null];
  const phoneType = number ? number.type : identity.phoneType;
  const code = number?.callingCode ?? callingCode ?? identity.callingCode;
  if (
    sms &&
    refusedNumber(
      {
        ...(await smsCounts(sk, ctx, now, block)),
        phone_paid: paidNumber(phoneType),
      },
      config,
    )
  )
    return { error: "sms_toll_fraud" };
  const net = networkOf(ctx);
  const [proven, known] = await Promise.all([
    !!ctx && provenVisitor(sk, identity.account, ctx),
    ctx &&
      db.send("HMGET", [
        `acct:${sk}:${identity.account}`,
        `n:${net}`,
        `ha:${ctx.asn}`,
      ]),
  ]);
  const stranger = !proven && !(net && known[0]) && !(ctx?.asn && known[1]);
  const range = networksOf(ctx).find(([kind]) => kind === "range")?.[1];
  const budget = proven
    ? identity.account
    : !ctx
      ? `${identity.account}:direct`
      : stranger
        ? `${identity.account}:${range ?? net}`
        : `${identity.account}:${range ?? net}:${ctx.device ?? ""}`;
  const unusedKey = `acqu:${sk}:${budget}`;
  const [unusedRaw, lastRaw] = await Promise.all([
    db.get(unusedKey),
    db.get(`acql:${sk}:${budget}`),
  ]);
  const unused = Number(unusedRaw) || 0;
  if (unused >= 2) {
    const wait = Math.min(3600, 60 * 2 ** (unused - 2));
    const left = Math.ceil((Number(lastRaw) + wait * 1000 - now) / 1000);
    if (left > 0) return { error: "too_many_codes", retryAfter: left };
  }
  const [issued, daily, strangers] = await Promise.all([
    incrWithTtl(`acq:${sk}:${budget}:${hour}`, 2 * 3600),
    incrWithTtl(`acqd:${sk}:${budget}:${day}`, 2 * 86_400),
    stranger &&
      incrWithTtl(`acqx:${sk}:${identity.account}:${day}`, 2 * 86_400),
  ]);
  const slots = [
    (issued > MAX_PER_HOUR ||
      daily > MAX_PER_DAY ||
      strangers > MAX_UNPROVEN_PER_DAY) &&
      `acqy:${sk}:${budget}`,
    stranger &&
      strangers > MAX_STRANGER_CEILING &&
      `acqy:${sk}:${identity.account}:x`,
  ].filter(Boolean);
  const ttls = await Promise.all(
    slots.map((slot) => db.send("TTL", [slot]).then(Number)),
  );
  const held = Math.max(-2, ...ttls);
  if (held > -2)
    return { error: "too_many_codes", retryAfter: Math.max(1, held) };
  for (const slot of slots) {
    const free = await db.send("SET", [
      slot,
      "1",
      "NX",
      "EX",
      slot.endsWith(":x") ? "3600" : "900",
    ]);
    if (free !== "OK")
      return {
        error: "too_many_codes",
        retryAfter: Math.max(1, Number(await db.send("TTL", [slot])) || 900),
      };
  }
  if (sms) {
    const [perAccount, perIp, perPhone] = await Promise.all([
      incrWithTtl(
        `acqs:${sk}:${identity.account}${stranger ? ":x" : ""}:${hour}`,
        2 * 3600,
      ),
      incrWithTtl(`acqp:${sk}:${ctx.ip}:${hour}`, 2 * 3600),
      phone && recordPhoneSms(sk, phone, now),
    ]);
    if (
      perAccount > config.smsPerHour ||
      perIp > config.smsPerIpHour ||
      (stranger && perPhone > config.smsPerPhoneHour)
    )
      return {
        error: "too_many_codes",
        retryAfter: Math.ceil((3_600_000 - (now % 3_600_000)) / 1000),
      };
  }
  await Promise.all([
    sms && block && phone && recordPhoneBlock(sk, block, phone, now),
    sms && recordSms(sk, identity.ident ?? identity.account, ctx, code, now),
    incrWithTtl(unusedKey, UNUSED_TTL),
    db.send("SET", [
      `acql:${sk}:${budget}`,
      String(now),
      "EX",
      String(UNUSED_TTL),
    ]),
  ]);
  const pressed =
    stranger &&
    (Number(await db.get(guessKey(sk, identity.account, now))) || 0) >=
      GUESS_LIMIT;
  const digits = pressed ? 8 : 6;
  const id = randomBytes(12).toString("hex");
  const secret = String(randomInt(0, 10 ** digits)).padStart(digits, "0");
  const link = sms ? null : randomBytes(24).toString("base64url");
  const expires = Date.now() + TTL_SECONDS * 1000;
  const key = `acst:${sk}:${id}`;
  const hashed = (await digest(secret)).toString("hex");
  const linkKey = link && `acsl:${sk}:${(await digest(link)).toString("hex")}`;
  const fields = [
    "a",
    identity.account,
    "b",
    budget,
    "i",
    identity.ident ?? "",
    "h",
    hashed,
    "n",
    net,
    "e",
    event ?? "login",
    "d",
    ctx?.device ?? "",
    "f",
    deviceFamily(ctx),
    "r",
    seenField(ctx) ?? "",
    "x",
    browserPrint(ctx),
    "c",
    channel,
    "q",
    (sms && code) || "",
    "p",
    sms && paidNumber(phoneType) ? "1" : "",
    "s",
    stranger ? "1" : "",
    "k",
    tokenId ?? "",
    "t",
    "0",
  ];
  await Promise.all([
    db.send("HSET", [key, ...fields]),
    db.send("EXPIRE", [key, String(TTL_SECONDS)]),
    link && db.send("SET", [linkKey, id, "EX", String(TTL_SECONDS)]),
  ]);
  const from = ctx
    ? {
        country: ctx.country || null,
        city: ctx.city || null,
        browser: ctx.browser ?? null,
        os: ctx.os ?? null,
      }
    : null;
  return sms
    ? { method: "sms_code", channel, id, code: secret, expires, from }
    : { method: "email_code", channel, id, code: secret, link, expires, from };
}

async function passed(sk, id, record) {
  const key = `acst:${sk}:${id}`;
  if (!Number(await db.del(key)))
    return { success: false, reason: "not_found" };
  await Promise.all([
    db.del(`acqu:${sk}:${record.b || record.a}`),
    record.c === "sms" &&
      record.q &&
      !record.p &&
      learnCallingCode(sk, record.q, { account: record.a }),
  ]);
  const owners = [...new Set([record.a, record.i].filter(Boolean))];
  const seen = record.r?.startsWith("dn:") || record.r?.startsWith("ds:");
  await Promise.all(
    owners.flatMap((owner) => [
      record.n && trustNetwork(sk, owner, record.n),
      record.d
        ? trustDevice(sk, owner, record.d, record.f ?? "")
        : seen &&
          seeBrowser(
            sk,
            owner,
            record.r,
            record.f ?? "",
            Date.now(),
            record.x ?? "",
          ),
    ]),
  );
  return {
    success: true,
    id,
    account: record.a,
    event: record.e,
    network: record.n || null,
    channel: record.c || "email",
    tokenId: record.k || null,
  };
}

const owns = (record, expected) =>
  !expected || expected.includes(record.a) || expected.includes(record.i);

export async function verifyStepupLink(sk, link, expected, asked) {
  if (typeof link !== "string" || !/^[\w-]{32}$/.test(link))
    return { success: false, reason: "not_found" };
  const linkKey = `acsl:${sk}:${(await digest(link)).toString("hex")}`;
  const id = await db.get(linkKey);
  if (!id) return { success: false, reason: "not_found" };
  const key = `acst:${sk}:${id}`;
  const record = await hgetall(key);
  if (!record?.h) return { success: false, reason: "not_found" };
  if (!owns(record, expected))
    return { success: false, reason: "wrong_account" };
  if (asked !== id) return { success: false, reason: "other_browser" };
  if (!Number(await db.del(linkKey)))
    return { success: false, reason: "not_found" };
  return passed(sk, id, record);
}

export async function verifyStepup(sk, id, code, expected) {
  if (typeof id !== "string" || !/^[0-9a-f]{24}$/.test(id))
    return { success: false, reason: "not_found" };
  const key = `acst:${sk}:${id}`;
  const record = await hgetall(key);
  if (!record?.h) return { success: false, reason: "not_found" };
  const guesses = guessKey(sk, record.a, Date.now());
  const [bumped, guessed] = await Promise.all([
    db.send("EVAL", [BUMP_TRIES, "1", key]),
    db.get(guesses),
  ]);
  const tries = Number(bumped);
  if (tries < 0) return { success: false, reason: "not_found" };
  const allowed =
    record.s === "1" && (Number(guessed) || 0) >= GUESS_LIMIT ? 1 : MAX_TRIES;
  if (tries > allowed) {
    await db.del(key);
    return {
      success: false,
      reason: "too_many_attempts",
      account: record.a,
      event: record.e,
      network: record.n || null,
      channel: record.c || "email",
      tokenId: record.k || null,
    };
  }
  const given = typeof code === "string" ? code.replace(/\s/g, "") : "";
  const ok =
    /^\d{6}(\d\d)?$/.test(given) &&
    timingSafeEqual(await digest(given), Buffer.from(record.h, "hex"));
  if (!ok) {
    await incrWithTtl(guesses, GUESS_TTL);
    return {
      success: false,
      reason: "wrong_code",
      attemptsLeft: Math.max(0, allowed - tries),
    };
  }
  if (!owns(record, expected))
    return { success: false, reason: "wrong_account" };
  return passed(sk, id, record);
}
