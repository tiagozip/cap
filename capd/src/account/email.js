import { db } from "#db";
import { record } from "../audit.js";
import {
  addItems,
  DISPOSABLE_LIST_ID,
  ensureKeyFraudList,
  keyFraudListId,
} from "../policy/lists.js";

export const FREE_PROVIDERS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.co.jp",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.co.uk",
  "hotmail.fr",
  "live.com",
  "msn.com",
  "aol.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "web.de",
  "mail.com",
  "mail.ru",
  "yandex.ru",
  "yandex.com",
  "qq.com",
  "163.com",
  "126.com",
  "zoho.com",
  "naver.com",
  "orange.fr",
  "free.fr",
  "libero.it",
]);

const ROLES = new Set([
  "abuse",
  "admin",
  "administrator",
  "billing",
  "contact",
  "devnull",
  "donotreply",
  "email",
  "example",
  "help",
  "hostmaster",
  "info",
  "mail",
  "mailerdaemon",
  "marketing",
  "noc",
  "nobody",
  "noreply",
  "null",
  "postmaster",
  "root",
  "sales",
  "security",
  "support",
  "sysadmin",
  "test",
  "user",
  "username",
  "webmaster",
]);

const THROWAWAY =
  /test|temp|fake|spam|junk|trash|throwaway|burner|dummy|asdf|qwerty/;
const RESERVED =
  /(^|\.)(example\.(com|net|org)|example|test|invalid|localhost|local)$/;
const LOCAL_CHARS = /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const WALK = 5;
const WALKS = new Set(
  ["qwertyuiop", "asdfghjkl", "zxcvbnm", "qwertzuiop", "azertyuiop"]
    .flatMap((row) => [row, [...row].reverse().join("")])
    .flatMap((row) =>
      Array.from({ length: row.length - WALK + 1 }, (_, i) =>
        row.slice(i, i + WALK),
      ),
    ),
);

export function emailQuality(local, domain) {
  const base = local.split("+")[0];
  const flat = base.replace(/[._-]/g, "");
  const letters = flat.replace(/[^a-z]/g, "");
  const digits = (flat.match(/[0-9]/g) ?? []).length;
  const vowels = (letters.match(/[aeiouy]/g) ?? []).length;
  const run = Math.max(
    0,
    ...(base.match(/[bcdfghjklmnpqrstvwxz]+/g) ?? []).map((r) => r.length),
  );
  const switches = (flat.match(/[a-z](?=\d)|\d(?=[a-z])/g) ?? []).length;
  const free = FREE_PROVIDERS.has(domain);
  const generated =
    (flat.length >= 16 && /^[0-9a-f]+$/.test(flat) && digits >= 3) ||
    (letters.length >= 8 && vowels / letters.length < 0.2) ||
    run >= 6 ||
    (flat.length >= 8 && switches >= 4) ||
    (flat.length >= 8 && letters.length >= 2 && digits / flat.length > 0.6) ||
    /^[a-z]{2,}\d{5,}$/.test(flat) ||
    Array.from({ length: Math.max(0, letters.length - WALK + 1) }, (_, i) =>
      letters.slice(i, i + WALK),
    ).some((w) => WALKS.has(w));
  const labels = domain.split(".");
  const invalid =
    local.length > 64 ||
    domain.length > 253 ||
    !LOCAL_CHARS.test(local) ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !labels.every((l) => LABEL.test(l)) ||
    /^\d+$/.test(labels.at(-1)) ||
    RESERVED.test(domain);
  return {
    generated: !invalid && generated,
    invalid,
    lowQuality:
      !invalid &&
      (ROLES.has(flat) ||
        local.length > 40 ||
        (free && (base.length < 3 || THROWAWAY.test(flat)))),
  };
}

export const RELAY_DOMAINS = [
  "privaterelay.appleid.com",
  "duck.com",
  "mozmail.com",
  "simplelogin.com",
  "simplelogin.fr",
  "simplelogin.co",
  "aleeas.com",
  "slmail.me",
  "silomails.com",
  "slmails.com",
  "8alias.com",
  "8shield.net",
  "dralias.com",
  "anonaddy.com",
  "anonaddy.me",
  "addy.io",
  "addymail.com",
  "passmail.net",
  "passmail.com",
  "passinbox.com",
  "passfwd.com",
  "33mail.com",
  "opayq.com",
];

const RELAY_MX = [
  "privaterelay.appleid.com",
  "duck.com",
  "simplelogin.co",
  "anonaddy.me",
  "addy.io",
];

export const TEMP_MX = [
  "mailinator.com",
  "mailinator.net",
  "yopmail.com",
  "guerrillamail.com",
  "guerrillamailblock.com",
  "1secmail.com",
  "maildrop.cc",
  "dropmail.me",
  "getnada.com",
  "trashmail.com",
  "mailnesia.com",
  "discard.email",
  "tempmail.net",
  "minuteinbox.com",
  "fakemail.net",
  "spamgourmet.com",
  "add5000.com",
  "harakirimail.com",
  "mailcatch.com",
  "10mail.org",
  "disposablemail.com",
  "moakt.com",
  "fex.plus",
  "etempmail.net",
  "pokemail.net",
  "spam4.me",
  "grr.la",
];

const SHARED_MX = [
  "google.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "cloudflare.net",
  "mailgun.org",
  "improvmx.com",
  "yandex.net",
  "yandex.ru",
  "purelymail.com",
  "hostinger.com",
  "zoho.com",
  "zoho.eu",
  "zohomail.com",
  "protonmail.ch",
  "messagingengine.com",
  "icloud.com",
  "yahoodns.net",
  "mail.ru",
  "amazonaws.com",
  "sendgrid.net",
  "secureserver.net",
  "ovh.net",
  "gandi.net",
  "registrar-servers.com",
  "privateemail.com",
  "ionos.com",
  "kundenserver.de",
  "emailsrvr.com",
  "mimecast.com",
  "pphosted.com",
  "forwardemail.net",
  "migadu.com",
  "mxroute.com",
  "titan.email",
  "mailchannels.net",
  "hostedemail.com",
  "one.com",
  "strato.de",
  "mailbox.org",
  "qq.com",
  "163.com",
  "naver.com",
  "gmx.net",
  "web.de",
  "simplelogin.co",
];

const under = (host, suffixes) =>
  suffixes.some((s) => host === s || host.endsWith(`.${s}`));

export const relayDomain = (domain) => !!domain && under(domain, RELAY_DOMAINS);

const REACH_TTL = 7 * 86_400;
const UNREACHABLE_TTL = 6 * 3_600;
const ERROR_TTL = 600;
const LOOKUP_MS = 1_500;
const MAX_LOOKUPS = 16;
const MAX_HOSTS = 4;
const LEARN_MIN = 3;
const LEARN_CAP = 16;
const LEARN_TTL = 30 * 86_400;
const NO_RECORDS = new Set(["ENOTFOUND", "ENODATA", "NOTFOUND", "NODATA"]);
const lookups = new Set();
let resolver;

const domainSuffixes = (domain) => {
  const parts = domain.split(".");
  return parts.slice(0, -1).map((_, i) => parts.slice(i).join("."));
};

const SECOND_LEVEL = new Set([
  "ac",
  "co",
  "com",
  "edu",
  "go",
  "gob",
  "gov",
  "ltd",
  "mil",
  "ne",
  "net",
  "nic",
  "or",
  "org",
  "plc",
  "sch",
]);

const publicSuffix = (domain) => {
  const parts = domain.split(".");
  return (
    parts.length < 2 ||
    (parts.length === 2 && parts[1].length === 2 && SECOND_LEVEL.has(parts[0]))
  );
};

async function listedEntry(domain) {
  if (!domain) return null;
  const suffixes = domainSuffixes(domain);
  const hits = await db.send("HMGET", [
    `list:${DISPOSABLE_LIST_ID}:items`,
    ...suffixes.map((d) => `email_domain:${d}`),
  ]);
  return suffixes.findLast((_, i) => hits?.[i] != null) ?? null;
}

export const listedDisposable = async (domain) =>
  (await listedEntry(domain)) !== null;

async function learnHosts(domain, hosts) {
  const open = hosts.filter((h) => !under(h, SHARED_MX));
  const entry = open.length ? await listedEntry(domain) : null;
  if (!entry) return;
  await Promise.all(
    open.map(async (h) => {
      const key = `emxd:${h}`;
      if ((Number(await db.send("SCARD", [key])) || 0) >= LEARN_CAP) return;
      await db.send("SADD", [key, entry]);
      await db.send("EXPIRE", [key, String(LEARN_TTL)]);
    }),
  );
}

export async function mxHosts(domain) {
  if (!domain) return [];
  const raw = await db.get(`emxh:${domain}`);
  return raw ? raw.split(",").filter(Boolean) : [];
}

export async function tempMailHost(hosts, domain) {
  if (!hosts.length) return false;
  if (hosts.some((h) => under(h, TEMP_MX))) return true;
  const open = hosts.filter(
    (h) => !under(h, SHARED_MX) && !(domain && under(h, [domain])),
  );
  if (!open.length) return false;
  const sizes = await Promise.all(
    open.map((h) => db.send("SCARD", [`emxd:${h}`])),
  );
  return sizes.some((n) => (Number(n) || 0) >= LEARN_MIN);
}

export async function domainClass(domain) {
  if (!domain || FREE_PROVIDERS.has(domain))
    return { disposable: false, relay: false, mx: false };
  if (relayDomain(domain)) return { disposable: false, relay: true, mx: false };
  const [listed, hosts] = await Promise.all([
    listedDisposable(domain),
    mxHosts(domain),
  ]);
  if (hosts.some((h) => under(h, RELAY_MX)))
    return { disposable: false, relay: true, mx: true };
  if (listed) return { disposable: true, relay: false, mx: false };
  const mx = await tempMailHost(hosts, domain);
  return { disposable: mx, relay: false, mx };
}

export async function domainReachable(domain) {
  if (!domain) return null;
  if (FREE_PROVIDERS.has(domain)) return true;
  const cached = await db.get(`emx:${domain}`);
  if (cached === "1") return true;
  if (cached === "0") return false;
  if (cached || lookups.has(domain) || lookups.size >= MAX_LOOKUPS) return null;
  lookups.add(domain);
  (async () => {
    resolver ??= import("node:dns")
      .then((m) => new m.promises.Resolver({ timeout: LOOKUP_MS, tries: 1 }))
      .catch(() => null);
    const dns = await resolver;
    if (!dns) return;
    const ask = (query) =>
      query.then(
        (rows) => rows,
        (e) => (NO_RECORDS.has(e?.code) ? [] : null),
      );
    const [mx, v4, v6] = await Promise.all([
      ask(dns.resolveMx(domain)),
      ask(dns.resolve4(domain)),
      ask(dns.resolve6(domain)),
    ]);
    const nullMx = mx?.length === 1 && !mx[0].exchange.replace(/\.$/, "");
    const answer = nullMx
      ? "0"
      : mx?.length || v4?.length || v6?.length
        ? "1"
        : mx && v4 && v6
          ? "0"
          : "?";
    const ttl = String(
      answer === "1" ? REACH_TTL : answer === "0" ? UNREACHABLE_TTL : ERROR_TTL,
    );
    const hosts = nullMx
      ? []
      : [
          ...new Set(
            (mx ?? [])
              .toSorted((a, b) => a.priority - b.priority)
              .map((r) => r.exchange.toLowerCase().replace(/\.$/, ""))
              .filter(Boolean),
          ),
        ].slice(0, MAX_HOSTS);
    await Promise.all([
      db.send("SET", [`emx:${domain}`, answer, "EX", ttl]),
      hosts.length &&
        db.send("SET", [`emxh:${domain}`, hosts.join(","), "EX", ttl]),
    ]);
    if (hosts.length) await learnHosts(domain, hosts);
  })()
    .catch(() => {})
    .finally(() => lookups.delete(domain));
  return null;
}

const DAY = 86_400_000;
const REPUTATION_DAYS = 7;
const REPUTATION_MIN = 25;
const REPUTATION_BAD = 0.8;
const FRAUD_TTL = 30 * 86_400;
const BAD_MAILBOXES = 10;
const BAD_RANGES = 5;
const GOOD_MAILBOXES = 3;

const dayKeys = (prefix, day) =>
  Array.from({ length: REPUTATION_DAYS }, (_, i) => `${prefix}:${day - i}`);

export async function fraudulentDomain(sk, domain) {
  if (!domain) return false;
  const suffixes = domainSuffixes(domain).filter((d) => !publicSuffix(d));
  if (!suffixes.length) return false;
  const hits = await db.send("HMGET", [
    `list:${keyFraudListId(sk)}:items`,
    ...suffixes.map((d) => `email_domain:${d}`),
  ]);
  const now = Date.now();
  return (hits ?? []).some((raw) => {
    if (raw == null) return false;
    try {
      const e = Number(JSON.parse(raw).e) || 0;
      return !e || e > now;
    } catch {
      return true;
    }
  });
}

export async function noteDomainOutcome(
  sk,
  domain,
  bad,
  now = Date.now(),
  { mailbox = null, range = null } = {},
) {
  if (!domain || FREE_PROVIDERS.has(domain) || publicSuffix(domain)) return;
  const day = Math.floor(now / DAY);
  const key = `emrep:${sk}:${domain}:${day}`;
  const keep = String((REPUTATION_DAYS + 1) * 86_400);
  const mailboxes = `emrepm:${sk}:${domain}:${bad ? "b" : "g"}:${day}`;
  const ranges = `emrepr:${sk}:${domain}:${day}`;
  await Promise.all([
    db.send("HINCRBY", [key, "n", "1"]),
    bad && db.send("HINCRBY", [key, "b", "1"]),
    db.send("EXPIRE", [key, keep]),
    mailbox && db.send("PFADD", [mailboxes, mailbox]),
    mailbox && db.send("EXPIRE", [mailboxes, keep]),
    bad && range && db.send("PFADD", [ranges, range]),
    bad && range && db.send("EXPIRE", [ranges, keep]),
  ]);
  if (!bad) return;
  const fresh = await db.send("SET", [
    `emrepc:${sk}:${domain}`,
    "1",
    "EX",
    "3600",
    "NX",
  ]);
  if (!fresh) return;
  const rows = await Promise.all(
    Array.from({ length: REPUTATION_DAYS }, (_, i) =>
      db.send("HMGET", [`emrep:${sk}:${domain}:${day - i}`, "n", "b"]),
    ),
  );
  const total = rows.reduce((s, r) => s + (Number(r?.[0]) || 0), 0);
  const worse = rows.reduce((s, r) => s + (Number(r?.[1]) || 0), 0);
  if (total < REPUTATION_MIN || worse / total < REPUTATION_BAD) return;
  const [badBoxes, badRanges, goodBoxes] = await Promise.all([
    db.send("PFCOUNT", dayKeys(`emrepm:${sk}:${domain}:b`, day)),
    db.send("PFCOUNT", dayKeys(`emrepr:${sk}:${domain}`, day)),
    db.send("PFCOUNT", dayKeys(`emrepm:${sk}:${domain}:g`, day)),
  ]);
  if (
    Number(badBoxes) < BAD_MAILBOXES ||
    Number(badRanges) < BAD_RANGES ||
    Number(goodBoxes) >= GOOD_MAILBOXES
  )
    return;
  const listed = await fraudulentDomain(sk, domain);
  const list = await ensureKeyFraudList(sk);
  await addItems(
    list,
    [
      {
        kind: "email_domain",
        value: domain,
        ttl: FRAUD_TTL,
        note: `${worse} of ${total} account events in ${REPUTATION_DAYS} days looked bad`,
      },
    ],
    "cap",
  );
  if (listed) return;
  await record({
    kind: "lists",
    summary: `added ${domain} to the list "Fraudulent email domains"`,
    count: 1,
    detail: { reason: `${worse} of ${total} account events looked bad` },
  }).catch(() => {});
}
