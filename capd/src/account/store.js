import { db, hgetall, incrWithTtl } from "#db";
import { domainClass, domainReachable, fraudulentDomain } from "./email.js";
import { paidNumber } from "./identity.js";
import {
  FACTORS,
  mfaOf,
  QUIET_EVENTS,
  SEND_EVENTS,
  SENSITIVE_EVENTS,
} from "./policy.js";
import { networkStats, networksOf } from "./reputation.js";

const netIp = (ctx) => networksOf(ctx).find(([kind]) => kind === "ip")?.[1];

const HOUR = 3_600_000;
const DAY = 86_400_000;
const MINUTE = 60_000;
const ACCOUNT_TTL = 180 * 86_400;
const SUMMARY_TTL = 730 * 86_400;
const summaryOf = (sk, account) => `acsum:${sk}:${account}`;
const MAX_KNOWN_NETS = 32;
const MAX_DEVICES = 16;
const MAX_HISTORY = 16;
const MAX_TRAITS = 2_000;
const SITE_CACHE_MS = 5_000;

const CAPS = {
  nets: 64,
  ip: 256,
  asn: 5_000,
  success: 64,
  codes: 64,
  device: 64,
};

const SIGN_INS = ["login", "signup"];

const hourOf = (t) => Math.floor(t / HOUR);
const dayOf = (t) => Math.floor(t / DAY);
const minuteOf = (t) => Math.floor(t / MINUTE);

export const networkOf = (ctx) =>
  ctx?.asn || ctx?.country ? `${ctx.asn || 0}:${ctx.country || ""}` : "";

async function addMember(key, member, ttl, cap) {
  if (!member) return 0;
  const [, size] = await Promise.all([
    db.send("HSET", [key, member, "1"]),
    db.send("HLEN", [key]),
    db.send("EXPIRE", [key, String(ttl)]),
  ]);
  const n = Number(size) || 0;
  if (n > cap) {
    await db.send("HDEL", [key, member]);
    return cap;
  }
  return n;
}

const members = async (...keys) => {
  const all = await Promise.all(keys.map((k) => hgetall(k)));
  return new Set(all.flatMap((h) => Object.keys(h)));
};

const sum = (values) => values.reduce((a, v) => a + (Number(v) || 0), 0);

const slide = (cur, prev, now, span) => {
  const elapsed = (now % span) / span;
  return Math.round((Number(cur) || 0) + (Number(prev) || 0) * (1 - elapsed));
};

const SITE_KINDS = ["att", "fail", "unk", "leak", "signup", "ok"];

async function bumpSite(sk, kind, now) {
  await Promise.all([
    incrWithTtl(`acs:${sk}:${kind}:m:${minuteOf(now)}`, 400),
    incrWithTtl(`acs:${sk}:${kind}:h:${hourOf(now)}`, 26 * 3600),
  ]);
}

const BASELINE_DAYS = 30;
const BASELINE_MIN = 10;
const BASELINE_SHARE = 0.01;
const BASELINE_CACHE_MS = 10 * MINUTE;
const baselines = new Map();

export async function learnCallingCode(
  sk,
  callingCode,
  { account, type = null },
  now = Date.now(),
) {
  if (!/^\d{1,3}$/.test(callingCode ?? "") || !account || paidNumber(type))
    return;
  const first = await db.send("SET", [
    `acsbl:${sk}:${callingCode}:${account}`,
    "1",
    "NX",
    "EX",
    String(BASELINE_DAYS * 86_400),
  ]);
  if (first !== "OK") return;
  const key = `acsb:${sk}:${dayOf(now)}`;
  await Promise.all([
    db.send("HINCRBY", [key, callingCode, "1"]),
    db.send("EXPIRE", [key, String((BASELINE_DAYS + 2) * 86_400)]),
  ]);
}

export async function usualCallingCodes(sk, now = Date.now()) {
  const cached = baselines.get(sk);
  if (cached && now - cached.at < BASELINE_CACHE_MS) return cached.codes;
  const today = dayOf(now);
  const days = await Promise.all(
    Array.from({ length: BASELINE_DAYS }, (_, i) =>
      hgetall(`acsb:${sk}:${today - i}`),
    ),
  );
  const counts = new Map();
  for (const day of days)
    for (const [code, n] of Object.entries(day))
      counts.set(code, (counts.get(code) ?? 0) + (Number(n) || 0));
  const total = sum([...counts.values()]);
  const codes = new Set(
    [...counts]
      .filter(([, n]) => n >= BASELINE_MIN && n >= total * BASELINE_SHARE)
      .map(([code]) => code),
  );
  if (baselines.size > 10_000) baselines.clear();
  baselines.set(sk, { at: now, codes });
  return codes;
}

export async function recordSms(sk, ident, ctx, callingCode, now = Date.now()) {
  const hour = hourOf(now);
  const unusual =
    !callingCode || !(await usualCallingCodes(sk, now)).has(callingCode);
  const tasks = [];
  if (netIp(ctx))
    tasks.push(
      addMember(`acpi:${sk}:${netIp(ctx)}:${hour}`, ident, 2 * 3600, CAPS.ip),
      unusual &&
        addMember(
          `acpc:${sk}:${netIp(ctx)}:${hour}`,
          callingCode,
          2 * 3600,
          CAPS.codes,
        ),
    );
  if (ctx?.asn && unusual)
    tasks.push(
      addMember(`acpa:${sk}:${ctx.asn}:${hour}`, ident, 2 * 3600, CAPS.asn),
      addMember(
        `acpk:${sk}:${ctx.asn}:${hour}`,
        callingCode,
        2 * 3600,
        CAPS.codes,
      ),
    );
  await Promise.all(tasks);
}

export const recordPhoneSms = (sk, phone, now = Date.now()) =>
  incrWithTtl(`acph:${sk}:${phone}:${hourOf(now)}`, 2 * 3600);

const blockKey = (sk, block, hour) => `acpx:${sk}:${block}:${hour}`;

export async function recordPhoneBlock(sk, block, phone, now = Date.now()) {
  const key = blockKey(sk, block, hourOf(now));
  await Promise.all([
    db.send("PFADD", [key, phone.slice(0, 16)]),
    db.send("EXPIRE", [key, String(2 * 3600)]),
  ]);
}

export async function smsCounts(sk, ctx, now = Date.now(), block = null) {
  const hour = hourOf(now);
  const len = (key) => db.send("HLEN", [key]).then((n) => Number(n) || 0);
  const count = (key) => db.send("PFCOUNT", [key]).then((n) => Number(n) || 0);
  const [
    ipAccounts,
    ipCountries,
    asnAccounts,
    asnCountries,
    blockNow,
    blockPrev,
  ] = await Promise.all([
    netIp(ctx) ? len(`acpi:${sk}:${netIp(ctx)}:${hour}`) : 0,
    netIp(ctx) ? len(`acpc:${sk}:${netIp(ctx)}:${hour}`) : 0,
    ctx?.asn ? len(`acpa:${sk}:${ctx.asn}:${hour}`) : 0,
    ctx?.asn ? len(`acpk:${sk}:${ctx.asn}:${hour}`) : 0,
    block ? count(blockKey(sk, block, hour)) : 0,
    block ? count(blockKey(sk, block, hour - 1)) : 0,
  ]);
  return {
    ip_sms_accounts_1h: ipAccounts,
    ip_sms_countries_1h: ipCountries,
    asn_sms_accounts_1h: asnAccounts,
    asn_sms_countries_1h: asnCountries,
    phone_block_numbers_1h: slide(blockNow, blockPrev, now, HOUR),
  };
}

const sendNetwork = (ctx) =>
  networksOf(ctx).find(([kind]) => kind === "range")?.[1] ?? networkOf(ctx);

async function recordSend(sk, identity, ctx, method, now) {
  const hour = hourOf(now);
  const tasks = [];
  if (identity.ident)
    tasks.push(
      incrWithTtl(`acr:${sk}:${identity.ident}:${hour}`, 26 * 3600),
      db.send("SET", [
        `acrl:${sk}:${identity.ident}`,
        String(now),
        "EX",
        "3600",
      ]),
    );
  if (identity.ident && sendNetwork(ctx))
    tasks.push(
      incrWithTtl(
        `acrn:${sk}:${identity.ident}:${sendNetwork(ctx)}:${hour}`,
        26 * 3600,
      ),
    );
  if (netIp(ctx))
    tasks.push(
      incrWithTtl(`acri:${sk}:${netIp(ctx)}:${hour}`, 2 * 3600),
      addMember(
        `acrj:${sk}:${netIp(ctx)}:${hour}`,
        identity.ident,
        2 * 3600,
        CAPS.ip,
      ),
    );
  if (method === "sms_otp")
    tasks.push(
      recordSms(sk, identity.ident, ctx, identity.callingCode, now),
      identity.phone && recordPhoneSms(sk, identity.phone, now),
      identity.phone &&
        identity.phoneBlock &&
        recordPhoneBlock(sk, identity.phoneBlock, identity.phone, now),
    );
  await Promise.all(tasks);
}

export async function recordAttempt(
  sk,
  identity,
  ctx,
  { event, method, sent = true },
  now = Date.now(),
) {
  const hour = hourOf(now);
  const day = dayOf(now);
  const net = networkOf(ctx);
  const login =
    !SEND_EVENTS.includes(event) &&
    !SENSITIVE_EVENTS.includes(event) &&
    !QUIET_EVENTS.includes(event);
  const tasks = [];
  const dks = deviceKeys(ctx);
  const counted = [
    ...new Set([identity.account, identity.ident].filter(Boolean)),
  ];
  if (login)
    for (const dk of dks)
      tasks.push(
        incrWithTtl(`acfa:${sk}:${dk}:${hour}`, 2 * 3600),
        addMember(
          `acfp:${sk}:${dk}:${day}`,
          identity.ident,
          2 * 86_400,
          CAPS.device,
        ),
      );
  if (login && !dks.length && ctx?.nb)
    tasks.push(
      addMember(
        `acnb:${sk}:${ctx.nb}:${day}`,
        identity.ident,
        2 * 86_400,
        CAPS.device,
      ),
    );
  if (SEND_EVENTS.includes(event) && sent)
    tasks.push(recordSend(sk, identity, ctx, method, now));
  if (login)
    tasks.push(bumpSite(sk, event === "signup" ? "signup" : "att", now));
  if (login && identity.ident) {
    for (const h of counted)
      tasks.push(
        incrWithTtl(`aca:${sk}:${h}:${hour}`, 26 * 3600),
        addMember(`acn:${sk}:${h}:${hour}`, net, 2 * 3600, CAPS.nets),
      );
    if (netIp(ctx))
      tasks.push(
        addMember(
          `aci:${sk}:${netIp(ctx)}:${hour}`,
          identity.ident,
          2 * 3600,
          CAPS.ip,
        ),
      );
    if (netIp(ctx) && event === "signup")
      tasks.push(
        addMember(
          `acsi:${sk}:${netIp(ctx)}:${hour}`,
          identity.ident,
          2 * 3600,
          CAPS.ip,
        ),
      );
    if (ctx?.asn) {
      tasks.push(
        addMember(
          `acx:${sk}:${ctx.asn}:${hour}`,
          identity.ident,
          2 * 3600,
          CAPS.asn,
        ),
        addMember(
          `acd:${sk}:${ctx.asn}:${day}`,
          identity.ident,
          8 * 86_400,
          CAPS.asn,
        ),
      );
    }
  }
  if (event === "signup" && identity.email?.domain) {
    tasks.push(
      incrWithTtl(`acm:${sk}:${identity.email.domain}:${hour}`, 2 * 3600),
    );
    if (identity.canonical)
      tasks.push(
        incrWithTtl(`acc:${sk}:${identity.canonical}:${day}`, 2 * 86_400),
        noteMailbox(sk, identity, now),
      );
  }
  const account = `acct:${sk}:${identity.account}`;
  tasks.push(
    db
      .send("EXISTS", [account])
      .then(
        (n) => Number(n) && db.send("HSET", [account, "last", String(now)]),
      ),
  );
  await Promise.all(tasks);
}

const keepAccount = (sk, account, now = Date.now()) =>
  Promise.all([
    db.send("HSETNX", [`acct:${sk}:${account}`, "first", String(now)]),
    db.send("HSET", [`acct:${sk}:${account}`, "last", String(now)]),
    db.send("EXPIRE", [`acct:${sk}:${account}`, String(ACCOUNT_TTL)]),
    db.send("SET", [
      `ach:${sk}:${account.slice(0, 16)}`,
      account,
      "EX",
      String(SUMMARY_TTL),
    ]),
  ]);

export async function recordOutcome(
  sk,
  identity,
  ctx,
  { status, reason, leaked, event, seen = false },
  now = Date.now(),
) {
  const hour = hourOf(now);
  const day = dayOf(now);
  const net = networkOf(ctx);
  const site = !QUIET_EVENTS.includes(event);
  const tasks = [];
  if (status === "failed") {
    if (site) tasks.push(bumpSite(sk, "fail", now));
    if (site && reason === "unknown_account")
      tasks.push(bumpSite(sk, "unk", now));
    if (identity.ident && site)
      for (const h of new Set([identity.account, identity.ident]))
        if (h) tasks.push(incrWithTtl(`acf:${sk}:${h}:${hour}`, 26 * 3600));
    if (site && ctx?.device) {
      const key = `acct:${sk}:${identity.account}`;
      tasks.push(
        db
          .send("HEXISTS", [key, `d:${ctx.device}`])
          .then(
            (n) =>
              Number(n) && db.send("HINCRBY", [key, `fd:${ctx.device}`, "1"]),
          ),
      );
    }
  } else if (status === "succeeded") {
    if (site) tasks.push(bumpSite(sk, "ok", now));
  }
  const fresh =
    event !== "signup" ||
    !Object.keys(
      await hgetall(`acct:${sk}:${identity.account}`).catch(() => ({ ok: 1 })),
    ).some((f) => f === "ok" || f.startsWith("d:") || f.startsWith("ds:"));
  if (status === "succeeded" && seen && SIGN_INS.includes(event) && fresh) {
    tasks.push(rememberHistory(sk, identity.account, ctx, now));
    if (ctx)
      tasks.push(
        seeBrowser(
          sk,
          identity.account,
          seenField(ctx),
          deviceFamily(ctx),
          now,
          browserPrint(ctx),
        ),
      );
    if (ctx?.fpr && !ctx.device)
      tasks.push(
        seeBrowser(
          sk,
          identity.account,
          rangeField(ctx),
          deviceFamily(ctx),
          now,
        ),
      );
    if (ctx?.device)
      tasks.push(
        db.send("HDEL", [`acct:${sk}:${identity.account}`, `fd:${ctx.device}`]),
      );
    if (net) {
      tasks.push(
        addMember(
          `acs:${sk}:${identity.account}:${day}`,
          net,
          2 * 86_400,
          CAPS.success,
        ),
      );
    }
    tasks.push(
      db
        .send("HSET", [`acct:${sk}:${identity.account}`, "ok", String(now)])
        .then(() => keepAccount(sk, identity.account)),
      db.send("HSET", [summaryOf(sk, identity.account), "ok", String(now)]),
      db.send("EXPIRE", [summaryOf(sk, identity.account), String(SUMMARY_TTL)]),
    );
  }
  if (leaked) tasks.push(bumpSite(sk, "leak", now));
  await Promise.all(tasks);
}

const HISTORY = [
  ["ho:", (ctx) => ctx?.os],
  ["hl:", (ctx) => ctx?.lang?.toLowerCase()],
  ["hp:", (ctx) => ctx?.platform],
  ["hc:", (ctx) => ctx?.country],
  ["ha:", (ctx) => (ctx?.asn ? String(ctx.asn) : null)],
];

export async function rememberHistory(sk, account, ctx, now = Date.now()) {
  if (!ctx) return;
  const fields = HISTORY.map(([prefix, pick]) => [prefix, pick(ctx)]).filter(
    ([, v]) => v,
  );
  const located = ctx.lat != null && ctx.lon != null;
  if (!fields.length && !located) return;
  const pairs = fields.flatMap(([prefix, v]) => [`${prefix}${v}`, String(now)]);
  const summary = summaryOf(sk, account);
  await Promise.all([
    db.send("HSET", [
      `acct:${sk}:${account}`,
      ...pairs,
      ...(located ? ["ll", `${ctx.lat},${ctx.lon},${now}`] : []),
    ]),
    pairs.length && db.send("HSET", [summary, ...pairs]),
    pairs.length && db.send("EXPIRE", [summary, String(SUMMARY_TTL)]),
  ]);
  await Promise.all(
    [`acct:${sk}:${account}`, summary].map(async (key) => {
      const record = await hgetall(key);
      const stale = HISTORY.flatMap(([prefix]) =>
        Object.entries(record)
          .filter(([f]) => f.startsWith(prefix))
          .sort((a, b) => Number(b[1]) - Number(a[1]))
          .slice(MAX_HISTORY)
          .map(([f]) => f),
      );
      if (stale.length) await db.send("HDEL", [key, ...stale]);
    }),
  );
}

const RADIUS_KM = 6371;
const rad = (d) => (d * Math.PI) / 180;

export function distanceKm(lat1, lon1, lat2, lon2) {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) *
      Math.cos(rad(lat2)) *
      Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function travel(record, ctx, now) {
  const [lat, lon, at] = (record.ll ?? "").split(",").map(Number);
  if (ctx?.lat == null || ctx?.lon == null || !at || !Number.isFinite(lat))
    return { km: null, kmh: null };
  const km = Math.round(distanceKm(lat, lon, ctx.lat, ctx.lon));
  const hours = Math.max((now - at) / HOUR, 1 / 60);
  return { km, kmh: Math.round(km / hours) };
}

const unseen = (record, prefix, value, extra = []) => {
  const seen = [
    ...Object.keys(record)
      .filter((f) => f.startsWith(prefix))
      .map((f) => f.slice(prefix.length)),
    ...extra,
  ];
  return !!value && seen.length > 0 && !seen.includes(value);
};

export const deviceFamily = (ctx) => `${ctx?.os ?? ""}/${ctx?.browser ?? ""}`;

const trustedDevice = (record, ctx) =>
  !!ctx?.device &&
  !!record[`d:${ctx.device}`] &&
  record[`dk:${ctx.device}`] === deviceFamily(ctx);

const sprayKey = (sk, tag, hour) => `acpt:${sk}:${tag}:${hour}`;

export async function noteSpray(sk, tag, ident, now = Date.now()) {
  const k = sprayKey(sk, tag, hourOf(now));
  await Promise.all([
    db.send("PFADD", [k, ident.slice(0, 16)]),
    db.send("EXPIRE", [k, String(3 * 3600)]),
  ]);
}

export async function sprayCount(sk, tag, now = Date.now()) {
  const hour = hourOf(now);
  const [cur, prev] = await Promise.all([
    db.send("PFCOUNT", [sprayKey(sk, tag, hour)]),
    db.send("PFCOUNT", [sprayKey(sk, tag, hour - 1)]),
  ]);
  return slide(cur, prev, now, HOUR);
}

export const deviceKeys = (ctx) =>
  [
    ctx?.device && `d${ctx.device}`,
    ctx?.fpr && `f${ctx.fpr}:${sendNetwork(ctx) ?? ""}`,
  ].filter(Boolean);

const rangeField = (ctx) => {
  const range = networksOf(ctx).find(([kind]) => kind === "range")?.[1];
  return range ? `dn:${range}` : null;
};

export const seenField = (ctx) => {
  if (ctx?.device) return `ds:${ctx.device}`;
  if (ctx?.fpr) return `ds:f${ctx.fpr}`;
  return rangeField(ctx);
};

export const browserPrint = (ctx) =>
  ctx?.fpc && seenField(ctx)?.startsWith("ds:f")
    ? `${ctx.country ?? ""}|${ctx.fpc}`
    : "";

const ANCHOR_TRAITS = [0, 5, 8];
const TRAIT_SLACK = 2;

const nearPrint = (value, ctx) => {
  const [, family, country, print] = value.split("|");
  if (!print || family !== deviceFamily(ctx) || country !== (ctx.country ?? ""))
    return false;
  const traits = (p) => p.match(/.{4}/g) ?? [];
  const mine = traits(ctx.fpc);
  const theirs = traits(print);
  if (mine.length !== theirs.length) return false;
  let misses = 0;
  for (let i = 0; i < mine.length; i++) {
    if (mine[i] === theirs[i]) continue;
    if (ANCHOR_TRAITS.includes(i)) return false;
    misses++;
  }
  return misses <= TRAIT_SLACK;
};

export async function seeBrowser(
  sk,
  account,
  field,
  family,
  now = Date.now(),
  print = "",
) {
  if (!field) return;
  const key = `acct:${sk}:${account}`;
  const prefix = field.slice(0, 3);
  await db.send("HSET", [
    key,
    field,
    `${now}|${family}${print ? `|${print}` : ""}`,
  ]);
  await keepAccount(sk, account, now);
  const seen = Object.entries(await hgetall(key))
    .filter(([f]) => f.startsWith(prefix))
    .sort((a, b) => Number(b[1].split("|")[0]) - Number(a[1].split("|")[0]));
  if (seen.length > MAX_DEVICES)
    await db.send("HDEL", [key, ...seen.slice(MAX_DEVICES).map(([f]) => f)]);
}

export async function trustDevice(
  sk,
  account,
  device,
  family,
  now = Date.now(),
) {
  if (!device) return;
  const key = `acct:${sk}:${account}`;
  await Promise.all([
    db.send("HSET", [key, `d:${device}`, String(now)]),
    db.send("HSETNX", [key, `df:${device}`, String(now)]),
    db.send("HSETNX", [key, `dk:${device}`, family]),
    db.send("HDEL", [key, `fd:${device}`]),
  ]);
  await keepAccount(sk, account);
  const devices = Object.entries(await hgetall(key))
    .filter(([f]) => f.startsWith("d:"))
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  if (devices.length > MAX_DEVICES)
    await db.send("HDEL", [
      key,
      ...devices
        .slice(MAX_DEVICES)
        .flatMap(([f]) => [
          f,
          `df:${f.slice(2)}`,
          `dk:${f.slice(2)}`,
          `fd:${f.slice(2)}`,
        ]),
    ]);
}

export async function provenVisitor(sk, account, ctx) {
  if (!ctx?.device) return false;
  return trustedDevice(await hgetall(`acct:${sk}:${account}`), ctx);
}

const toMs = (value) => {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  const ms = Number.isFinite(n)
    ? n < 1e11
      ? n * 1000
      : n
    : Date.parse(String(value));
  return Number.isFinite(ms) && ms > 0 && ms <= Date.now() + DAY ? ms : null;
};

export function parseFactors(raw) {
  if (raw == null) return null;
  if (!Array.isArray(raw) || raw.some((f) => !FACTORS.includes(f)))
    return false;
  return FACTORS.filter((f) => raw.includes(f));
}

export function parseTraits(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const traits = Object.fromEntries(
    Object.entries(raw)
      .filter(
        ([k, v]) =>
          /^[\w.-]{1,64}$/.test(k) &&
          ["string", "number", "boolean"].includes(typeof v),
      )
      .slice(0, 32)
      .map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 200) : v]),
  );
  const json = JSON.stringify(traits);
  return Object.keys(traits).length && json.length <= MAX_TRAITS ? json : null;
}

export function parseProfile(input) {
  const factors = parseFactors(input?.factors) || null;
  return {
    traits: parseTraits(input?.traits),
    lastActive: toMs(input?.lastActive ?? input?.last_active),
    createdAt: toMs(input?.createdAt ?? input?.created_at),
    factors,
    mfa: factors
      ? mfaOf(factors)
      : typeof input?.mfa === "boolean"
        ? input.mfa
        : null,
  };
}

export function profileFields(profile) {
  const fields = [];
  if (profile.lastActive) fields.push("la", String(profile.lastActive));
  if (profile.createdAt) fields.push("ca", String(profile.createdAt));
  if (profile.factors) fields.push("fa", profile.factors.join(","));
  if (profile.mfa != null) fields.push("mfa", profile.mfa ? "1" : "0");
  if (profile.traits) fields.push("tr", profile.traits);
  return fields;
}

export async function recordProfile(sk, identity, profile) {
  const fields = profileFields(profile);
  if (!fields.length) return;
  await db.send("HSET", [`acct:${sk}:${identity.account}`, ...fields]);
  await keepAccount(sk, identity.account);
}

const factorsOf = (record, profile) =>
  profile?.factors ??
  (record.fa != null ? record.fa.split(",").filter(Boolean) : null);

const inactiveDays = (record, profile, now) => {
  const times = [
    profile?.lastActive,
    Number(record.la) || null,
    Number(record.ok) || null,
  ].filter(Boolean);
  return times.length ? Math.floor((now - Math.max(...times)) / DAY) : null;
};

export async function trustNetwork(sk, account, net, now = Date.now()) {
  if (!net) return;
  const key = `acct:${sk}:${account}`;
  await Promise.all([
    db.send("HSET", [key, `n:${net}`, String(now)]),
    db.send("HSETNX", [key, `nf:${net}`, String(now)]),
  ]);
  const record = await hgetall(key);
  const nets = Object.entries(record)
    .filter(([f]) => f.startsWith("n:"))
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  if (nets.length > MAX_KNOWN_NETS)
    await db.send("HDEL", [
      key,
      ...nets.slice(MAX_KNOWN_NETS).flatMap(([f]) => [f, `nf:${f.slice(2)}`]),
    ]);
  await keepAccount(sk, account);
}

const siteCache = new Map();

export async function siteStats(sk, now = Date.now()) {
  const hit = siteCache.get(sk);
  if (hit && now - hit.ts < SITE_CACHE_MS) return hit.stats;
  const minute = minuteOf(now);
  const hour = hourOf(now);
  const minuteKeys = (kind) =>
    Array.from({ length: 5 }, (_, i) => `acs:${sk}:${kind}:m:${minute - i}`);
  const hourKeys = (kind) =>
    Array.from({ length: 24 }, (_, i) => `acs:${sk}:${kind}:h:${hour - 1 - i}`);
  const kinds = SITE_KINDS;
  const [recent, daily, current] = await Promise.all([
    db.mget(...kinds.flatMap(minuteKeys)),
    db.mget(...kinds.flatMap(hourKeys)),
    db.mget(...kinds.map((k) => `acs:${sk}:${k}:h:${hour}`)),
  ]);
  const pick = (values, i, n) => sum(values.slice(i * n, (i + 1) * n));
  const m = Object.fromEntries(kinds.map((k, i) => [k, pick(recent, i, 5)]));
  const d = Object.fromEntries(kinds.map((k, i) => [k, pick(daily, i, 24)]));
  const ratio = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : 0);
  const h = Object.fromEntries(
    kinds.map((k, i) => [k, slide(current[i], daily[i * 24], now, HOUR)]),
  );
  const stats = {
    attempts_5m: m.att,
    attempts_5m_avg: Math.round((d.att / 288) * 10) / 10,
    failures_1h: h.fail,
    failures_1h_avg: Math.round((d.fail / 24) * 10) / 10,
    unknown_ratio_1h: ratio(h.unk, h.fail + h.ok),
    failures_5m: m.fail,
    failures_5m_avg: Math.round((d.fail / 288) * 10) / 10,
    fail_ratio_5m: ratio(m.fail, m.fail + m.ok),
    unknown_ratio_5m: ratio(m.unk, m.fail + m.ok),
    unknown_ratio_1d: ratio(d.unk, d.fail + d.ok),
    fail_ratio_1d: ratio(d.fail, d.fail + d.ok),
    leaked_5m: m.leak,
    signups_5m: m.signup,
    signups_1h_avg: Math.round(d.signup / 24),
    signups_5m_avg: Math.round((d.signup / 288) * 10) / 10,
    leaked_5m_avg: Math.round((d.leak / 288) * 10) / 10,
  };
  if (siteCache.size > 10_000) siteCache.clear();
  siteCache.set(sk, { stats, ts: now });
  return stats;
}

export function clearSiteCache(sk) {
  if (sk) siteCache.delete(sk);
  else siteCache.clear();
}

export const ringKey = (sk, short) => `acring:${sk}:${short}`;

const median = (values) => {
  const sorted = values.map((v) => Number(v) || 0).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

export async function accountSignals(
  sk,
  identity,
  ctx,
  profile = null,
  now = Date.now(),
) {
  const hour = hourOf(now);
  const day = dayOf(now);
  const net = networkOf(ctx);
  const id = identity.ident;
  const counter = identity.account ?? id;
  const failKeys = Array.from(
    { length: 25 },
    (_, i) => `acf:${sk}:${counter}:${hour - i}`,
  );
  const sendKeys = Array.from(
    { length: 24 },
    (_, i) => `acr:${sk}:${id}:${hour - i}`,
  );
  const sendNet = sendNetwork(ctx);
  const netSendKeys = sendNet
    ? Array.from(
        { length: 24 },
        (_, i) => `acrn:${sk}:${id}:${sendNet}:${hour - i}`,
      )
    : [];
  const dks = deviceKeys(ctx);
  const [
    fails,
    nets,
    record,
    successNets,
    ipSize,
    ipSignups,
    asnSize,
    asnPrev,
    site,
    domain,
    canon,
    sends,
    ipSends,
    ipSendAccounts,
    sms,
    phoneSms,
    attempts,
    deviceAccounts,
    deviceAttempts,
    mailClass,
    reachable,
    fraudulent,
    mailboxes,
    ring,
    reputation,
    netSends,
    lastSend,
    browserAccounts,
  ] = await Promise.all([
    id ? db.mget(...failKeys) : [],
    id
      ? members(
          `acn:${sk}:${counter}:${hour}`,
          `acn:${sk}:${counter}:${hour - 1}`,
        )
      : new Set(),
    Promise.all([
      hgetall(summaryOf(sk, identity.account)),
      hgetall(`acct:${sk}:${identity.account}`),
    ]).then(([summary, live]) => ({ ...summary, ...live })),
    members(
      `acs:${sk}:${identity.account}:${day}`,
      `acs:${sk}:${identity.account}:${day - 1}`,
    ),
    netIp(ctx) ? db.send("HLEN", [`aci:${sk}:${netIp(ctx)}:${hour}`]) : 0,
    netIp(ctx)
      ? Promise.all([
          db.send("HLEN", [`acsi:${sk}:${netIp(ctx)}:${hour}`]),
          db.send("HLEN", [`acsi:${sk}:${netIp(ctx)}:${hour - 1}`]),
        ])
      : [0, 0],
    ctx?.asn ? db.send("HLEN", [`acx:${sk}:${ctx.asn}:${hour}`]) : 0,
    ctx?.asn
      ? Promise.all(
          Array.from({ length: 7 }, (_, i) =>
            db.send("HLEN", [`acd:${sk}:${ctx.asn}:${day - 1 - i}`]),
          ),
        ).then(median)
      : 0,
    siteStats(sk, now),
    identity.email?.domain
      ? db.mget(
          `acm:${sk}:${identity.email.domain}:${hour}`,
          `acm:${sk}:${identity.email.domain}:${hour - 1}`,
        )
      : [0, 0],
    identity.canonical
      ? db.mget(
          `acc:${sk}:${identity.canonical}:${day}`,
          `acc:${sk}:${identity.canonical}:${day - 1}`,
        )
      : [0, 0],
    id ? db.mget(...sendKeys) : [],
    netIp(ctx) ? db.get(`acri:${sk}:${netIp(ctx)}:${hour}`) : 0,
    netIp(ctx) ? db.send("HLEN", [`acrj:${sk}:${netIp(ctx)}:${hour}`]) : 0,
    smsCounts(sk, ctx, now, identity.phoneBlock),
    identity.phone
      ? db.mget(
          `acph:${sk}:${identity.phone}:${hour}`,
          `acph:${sk}:${identity.phone}:${hour - 1}`,
        )
      : [0, 0],
    id
      ? db.mget(
          `aca:${sk}:${counter}:${hour}`,
          `aca:${sk}:${counter}:${hour - 1}`,
        )
      : [0, 0],
    Promise.all(
      dks.map((dk) =>
        members(`acfp:${sk}:${dk}:${day}`, `acfp:${sk}:${dk}:${day - 1}`),
      ),
    ),
    Promise.all(
      dks.map((dk) =>
        db.mget(`acfa:${sk}:${dk}:${hour}`, `acfa:${sk}:${dk}:${hour - 1}`),
      ),
    ),
    domainClass(identity.email?.domain),
    domainReachable(identity.email?.domain),
    fraudulentDomain(sk, identity.email?.domain),
    identity.canonical && identity.email
      ? hgetall(`acca:${sk}:${identity.canonical}`)
      : {},
    db.get(ringKey(sk, identity.account.slice(0, 16))),
    networkStats(sk, ctx, now).catch(() => ({})),
    id && netSendKeys.length ? db.mget(...netSendKeys) : [],
    id ? db.get(`acrl:${sk}:${id}`) : null,
    !dks.length && ctx?.nb
      ? members(
          `acnb:${sk}:${ctx.nb}:${day}`,
          `acnb:${sk}:${ctx.nb}:${day - 1}`,
        )
      : new Set(),
  ]);
  const known = Object.keys(record).filter((f) => f.startsWith("n:"));
  const factors = factorsOf(record, profile);
  const knownDevice = trustedDevice(record, ctx);
  const knownNetwork = !!net && known.includes(`n:${net}`);
  const hasDevices = Object.keys(record).some((f) => f.startsWith("d:"));
  const seenAt = seenField(ctx);
  const exactDevice =
    !!seenAt && record[seenAt]?.split("|")[1] === deviceFamily(ctx);
  const similarDevice =
    !exactDevice &&
    !!seenAt?.startsWith("ds:f") &&
    !!ctx?.fpc &&
    Object.entries(record).some(
      ([f, v]) => f.startsWith("ds:f") && nearPrint(v, ctx),
    );
  const seenDevice = exactDevice || similarDevice;
  const hasSeen = Object.keys(record).some(
    (f) => f.startsWith("ds:") || f.startsWith("dn:"),
  );
  const probeGap =
    seenAt?.startsWith("dn:") &&
    knownNetwork &&
    !hasDevices &&
    !ctx?.login_ip_mismatch &&
    Object.keys(record).some((f) => f.startsWith("ds:"));
  const countries = new Set(known.map((f) => f.split(":")[2]).filter(Boolean));
  const first =
    profile?.createdAt || Number(record.ca) || Number(record.first) || now;
  const asnBaseline = Math.max(5, (Number(asnPrev) || 0) / 24);
  const trips = travel(record, ctx, now);
  const otherAccounts = Math.max(
    0,
    ...deviceAccounts.map((set) => [...set].filter((h) => h !== id).length),
  );
  return {
    account_failures_1h: slide(fails[0], fails[1], now, HOUR),
    account_failures_24h: sum(fails.slice(0, 24)),
    account_networks_1h: nets.size,
    account_seen_days: Math.floor((now - (Number(record.first) || now)) / DAY),
    account_age_days: Math.floor((now - first) / DAY),
    account_known: known.length > 0,
    account_known_network: knownNetwork,
    account_known_device: knownDevice,
    login_ip_mismatch: !!ctx?.login_ip_mismatch,
    account_device_failures: ctx?.device
      ? Number(record[`fd:${ctx.device}`]) || 0
      : 0,
    account_proven: ctx?.device ? knownDevice : knownNetwork && !hasDevices,
    account_new_device:
      !knownDevice &&
      !seenDevice &&
      !probeGap &&
      (hasDevices || hasSeen || !!record.ok),
    account_new_network:
      !!net && known.length > 0 && !known.includes(`n:${net}`),
    account_success_networks_24h: successNets.size,
    account_last_success_days:
      record.ok != null ? Math.floor((now - Number(record.ok)) / DAY) : null,
    account_inactive_days: inactiveDays(record, profile, now),
    account_new_country:
      !!ctx?.country && countries.size > 0 && !countries.has(ctx.country),
    account_unseen_country: unseen(record, "hc:", ctx?.country, [...countries]),
    account_new_isp: unseen(
      record,
      "ha:",
      ctx?.asn ? String(ctx.asn) : null,
      known.map((f) => f.split(":")[1]).filter((a) => a && a !== "0"),
    ),
    account_new_os: unseen(record, "ho:", ctx?.os),
    account_new_language: unseen(record, "hl:", ctx?.lang?.toLowerCase()),
    account_new_device_type: unseen(record, "hp:", ctx?.platform),
    account_travel_km: trips.km,
    account_travel_kmh: trips.kmh,
    account_attempts_1h: slide(attempts[0], attempts[1], now, HOUR),
    device_accounts_24h: otherAccounts + (dks.length ? 1 : 0),
    device_attempts_1h: Math.max(
      0,
      ...deviceAttempts.map(([cur, prev]) => slide(cur, prev, now, HOUR)),
    ),
    network_browser_accounts_24h:
      [...browserAccounts].filter((h) => h !== id).length +
      (!dks.length && ctx?.nb ? 1 : 0),
    account_mfa: profile?.mfa ?? (record.mfa ? record.mfa === "1" : null),
    account_factors: factors,
    account_factor_count: factors?.length ?? 0,
    account_strong_factor_count:
      factors?.filter((f) => f === "passkey" || f === "security_key").length ??
      0,
    account_email_verified: record.evf ? record.evf === "1" : null,
    account_sends_1h: slide(sends[0], sends[1], now, HOUR),
    account_sends_24h: sum(sends),
    account_network_sends_1h: slide(netSends[0], netSends[1], now, HOUR),
    account_network_sends_24h: sum(netSends),
    account_last_send_min: lastSend
      ? Math.floor((now - Number(lastSend)) / MINUTE)
      : null,
    ip_sends_1h: Number(ipSends) || 0,
    ip_send_accounts_1h: Number(ipSendAccounts) || 0,
    ...sms,
    phone_calling_code: identity.callingCode ?? null,
    phone_paid: paidNumber(identity.phoneType),
    phone_sms_1h: slide(phoneSms[0], phoneSms[1], now, HOUR),
    ip_accounts_1h: Number(ipSize) || 0,
    ip_signups_1h: slide(ipSignups[0], ipSignups[1], now, HOUR),
    ip_failures_1h: Math.round(reputation.ip?.failures ?? 0),
    ip_unknown_accounts_1h: Math.round(reputation.ip?.unknown ?? 0),
    range_unknown_accounts_1h: Math.round(reputation.range?.unknown ?? 0),
    range_fail_ratio_1h: reputation.range?.attempts
      ? Math.round(
          (reputation.range.failures / reputation.range.attempts) * 100,
        ) / 100
      : 0,
    ip_fail_ratio_1h: reputation.ip?.attempts
      ? Math.round((reputation.ip.failures / reputation.ip.attempts) * 100) /
        100
      : 0,
    asn_accounts_1h: Number(asnSize) || 0,
    asn_accounts_ratio:
      Math.round(((Number(asnSize) || 0) / asnBaseline) * 100) / 100,
    site_fail_ratio_5m: site.fail_ratio_5m,
    site_fail_ratio_1d: site.fail_ratio_1d,
    site_unknown_ratio_5m: site.unknown_ratio_5m,
    site_unknown_ratio_1d: site.unknown_ratio_1d,
    site_attempts_5m: site.attempts_5m,
    site_attempts_5m_avg: site.attempts_5m_avg,
    site_failures_5m: site.failures_5m,
    site_failures_5m_avg: site.failures_5m_avg,
    site_failures_1h: site.failures_1h,
    site_failures_1h_avg: site.failures_1h_avg,
    site_unknown_ratio_1h: site.unknown_ratio_1h,
    site_leaked_5m: site.leaked_5m,
    site_leaked_5m_avg: site.leaked_5m_avg,
    site_signups_5m: site.signups_5m,
    site_signups_5m_avg: site.signups_5m_avg,
    email_domain: identity.email?.domain ?? null,
    email_domain_signups_1h: slide(domain[0], domain[1], now, HOUR),
    email_canonical_signups_24h: sum(canon),
    ...aliasCounts(mailboxes, identity.ident, now),
    email_plus_tag: identity.email?.plusTag ?? false,
    email_subaddress: !!identity.email?.subaddress,
    email_relay: !!identity.email?.relay || mailClass.relay,
    email_disposable: mailClass.disposable,
    email_disposable_mx: mailClass.mx && mailClass.disposable,
    email_generated: !!identity.email?.generated,
    email_invalid: !!identity.email?.invalid,
    email_low_quality: !!identity.email?.lowQuality,
    email_unreachable: reachable === false,
    email_fraudulent: fraudulent,
    account_ring: !!ring,
  };
}

const MAILBOX_TTL = 31 * 86_400;
const MAILBOX_CAP = 32;

async function noteMailbox(sk, identity, now) {
  const key = `acca:${sk}:${identity.canonical}`;
  const member = identity.ident.slice(0, 16);
  const [had, size] = await Promise.all([
    db.send("HEXISTS", [key, member]),
    db.send("HLEN", [key]),
  ]);
  if (!Number(had) && (Number(size) || 0) >= MAILBOX_CAP) return;
  await Promise.all([
    db.send("HSET", [key, member, String(now)]),
    db.send("EXPIRE", [key, String(MAILBOX_TTL)]),
  ]);
}

const ALIAS_WINDOWS = { "24h": DAY, "7d": 7 * DAY, "30d": 30 * DAY };

const aliasCounts = (seen, ident, now) => {
  const own = ident?.slice(0, 16);
  const others = Object.entries(seen)
    .filter(([m]) => m !== own)
    .map(([, t]) => now - (Number(t) || 0));
  return Object.fromEntries(
    Object.entries(ALIAS_WINDOWS).map(([w, span]) => [
      `email_alias_accounts_${w}`,
      others.filter((age) => age <= span).length,
    ]),
  );
};

export async function forgetAccount(sk, identity) {
  const now = Date.now();
  const hour = hourOf(now);
  const day = dayOf(now);
  const keys = [
    `acct:${sk}:${identity.account}`,
    summaryOf(sk, identity.account),
    `ach:${sk}:${identity.account.slice(0, 16)}`,
  ];
  for (const h of [identity.ident, identity.account, identity.canonical]) {
    if (!h) continue;
    for (let i = 0; i < 26; i++) {
      keys.push(
        `acf:${sk}:${h}:${hour - i}`,
        `aca:${sk}:${h}:${hour - i}`,
        `acr:${sk}:${h}:${hour - i}`,
      );
    }
    keys.push(
      `acrl:${sk}:${h}`,
      `acn:${sk}:${h}:${hour}`,
      `acn:${sk}:${h}:${hour - 1}`,
      `acs:${sk}:${h}:${day}`,
      `acs:${sk}:${h}:${day - 1}`,
      `acc:${sk}:${h}:${day}`,
      `acc:${sk}:${h}:${day - 1}`,
      `acca:${sk}:${h}`,
    );
  }
  await db.send("DEL", keys);
}

export async function pressureSignals(sk, ident, now = Date.now()) {
  const hour = hourOf(now);
  const [fails, nets] = await Promise.all([
    db.mget(
      ...Array.from({ length: 24 }, (_, i) => `acf:${sk}:${ident}:${hour - i}`),
    ),
    members(`acn:${sk}:${ident}:${hour}`, `acn:${sk}:${ident}:${hour - 1}`),
  ]);
  return {
    account_failures_24h: sum(fails),
    account_networks_1h: nets.size,
  };
}

const INTEGRATION_TTL = 8 * 86_400;

export async function noteIntegration(sk, fields, now = Date.now()) {
  const list = fields.filter(Boolean);
  if (!list.length) return;
  const key = `acig:${sk}:${dayOf(now)}`;
  await Promise.all([
    ...list.map((f) => db.send("HINCRBY", [key, f, "1"])),
    db.send("EXPIRE", [key, String(INTEGRATION_TTL)]),
  ]);
}

export async function integrationCounts(sk, days = 7, now = Date.now()) {
  const today = dayOf(now);
  const all = await Promise.all(
    Array.from({ length: days }, (_, i) => hgetall(`acig:${sk}:${today - i}`)),
  );
  const out = {};
  for (const h of all)
    for (const [k, v] of Object.entries(h)) out[k] = (out[k] ?? 0) + Number(v);
  return out;
}

export async function accountDetail(sk, short, now = Date.now()) {
  if (!/^[0-9a-f]{16}$/.test(short)) return null;
  const account = await db.get(`ach:${sk}:${short}`);
  if (!account) return null;
  const record = await hgetall(`acct:${sk}:${account}`);
  const time = (v) => (Number(v) ? Number(v) : null);
  const nets = (prefix) =>
    Object.entries(record)
      .filter(([f]) => f.startsWith(prefix))
      .map(([f, v]) => {
        const [, asn, country] = f.split(":");
        return {
          asn: Number(asn) || 0,
          country: country || "",
          at: time(v),
          first: time(record[`nf:${f.slice(2)}`]),
        };
      })
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const signals = await accountSignals(
    sk,
    { account, ident: account, canonical: null, email: null },
    null,
    null,
    now,
  );
  const idents = Object.keys(record)
    .filter((f) => f.startsWith("al:"))
    .map((f) => f.slice(3))
    .filter((h) => h !== account);
  if (idents.length) {
    const more = await Promise.all(
      idents.map((h) => pressureSignals(sk, h, now)),
    );
    for (const m of more) {
      signals.account_failures_24h += m.account_failures_24h;
      signals.account_networks_1h = Math.max(
        signals.account_networks_1h,
        m.account_networks_1h,
      );
    }
  }
  return {
    account: short,
    label: record.lb ?? null,
    firstSeen: time(record.first),
    lastSeen: time(record.last),
    lastSuccess: time(record.ok),
    lastActive: time(record.la),
    createdAt: time(record.ca),
    mfa: record.mfa ? record.mfa === "1" : null,
    factors: factorsOf(record, null),
    emailVerified: record.evf ? record.evf === "1" : null,
    aliases: Object.keys(record).filter((f) => f.startsWith("al:")).length,
    trusted: nets("n:"),
    devices: Object.keys(record).filter((f) => f.startsWith("d:")).length,
    signals,
  };
}
