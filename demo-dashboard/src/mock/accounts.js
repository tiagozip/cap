import { SIGNAL_CATALOG, SIGNAL_CATEGORIES } from "virtual:cap-demo-server";
import {
  BOT_WEIGHTS,
  REASON_SIGNALS,
  riskScores,
  SCORE_WEIGHTS,
  SIGNAL_NAMES,
  weakerIpTypes,
} from "../../../capd/src/account/risk.js";
import {
  EVENT_LABELS,
  REASONS,
  SIGNAL_LABELS,
} from "../../../capd/src/policy/reasons.js";
import { CITIES } from "./cities.js";
import { DAY, HOUR, MIN, prng } from "./model.js";

export const ACCOUNT_KEY = "c4f1a9e27b";
export const THRESHOLD = 70;

const HOMES = [
  [
    "US",
    30,
    "en-US",
    [
      [7922, "Comcast Cable", "73.15"],
      [7018, "AT&T Services", "99.110"],
    ],
  ],
  [
    "GB",
    10,
    "en-GB",
    [
      [2856, "British Telecommunications", "86.140"],
      [5089, "Virgin Media", "82.24"],
    ],
  ],
  [
    "DE",
    9,
    "de-DE",
    [
      [3320, "Deutsche Telekom", "79.200"],
      [3209, "Vodafone GmbH", "88.64"],
    ],
  ],
  [
    "FR",
    6,
    "fr-FR",
    [
      [3215, "Orange", "90.12"],
      [12322, "Free SAS", "82.64"],
    ],
  ],
  [
    "BR",
    6,
    "pt-BR",
    [
      [26599, "Telefonica Brasil", "177.20"],
      [28573, "Claro NXT", "187.10"],
    ],
  ],
  [
    "IN",
    6,
    "en-IN",
    [
      [55836, "Reliance Jio", "49.36"],
      [24560, "Bharti Airtel", "122.161"],
    ],
  ],
  [
    "PT",
    4,
    "pt-PT",
    [
      [3243, "MEO", "85.243"],
      [2860, "NOS Comunicacoes", "2.80"],
    ],
  ],
  [
    "NL",
    4,
    "nl-NL",
    [
      [1136, "KPN", "77.160"],
      [33915, "Vodafone Ziggo", "84.84"],
    ],
  ],
  ["ES", 4, "es-ES", [[3352, "Telefonica de Espana", "83.32"]]],
  ["CA", 4, "en-CA", [[812, "Rogers Communications", "99.230"]]],
  ["AU", 3, "en-AU", [[1221, "Telstra", "101.160"]]],
  ["JP", 3, "ja-JP", [[2516, "KDDI", "106.128"]]],
  ["PL", 3, "pl-PL", [[5617, "Orange Polska", "83.24"]]],
  ["IT", 3, "it-IT", [[3269, "Telecom Italia", "79.10"]]],
];

const DEVICES = [
  [
    "Chrome",
    "macOS",
    "Desktop",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
    18,
  ],
  [
    "Safari",
    "macOS",
    "Desktop",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15",
    9,
  ],
  [
    "Chrome",
    "Windows",
    "Desktop",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
    20,
  ],
  [
    "Edge",
    "Windows",
    "Desktop",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0",
    6,
  ],
  [
    "Firefox",
    "Windows",
    "Desktop",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0",
    5,
  ],
  [
    "Firefox",
    "Linux",
    "Desktop",
    "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0",
    2,
  ],
  [
    "Safari",
    "iOS",
    "Phone",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
    22,
  ],
  [
    "Chrome",
    "Android",
    "Phone",
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36",
    18,
  ],
];

const FIRST = [
  "ana",
  "joão",
  "maria",
  "luís",
  "inês",
  "rita",
  "pedro",
  "sofia",
  "emma",
  "liam",
  "olivia",
  "noah",
  "mia",
  "lucas",
  "hannah",
  "jonas",
  "léa",
  "hugo",
  "chloé",
  "aarav",
  "priya",
  "rohan",
  "ananya",
  "yuki",
  "haruto",
  "sakura",
  "jack",
  "amelia",
  "oliver",
  "isla",
  "mateo",
  "valentina",
  "carlos",
  "lucía",
  "marco",
  "giulia",
  "kasia",
  "piotr",
  "fatima",
  "omar",
  "nina",
  "tom",
  "sara",
  "david",
  "elena",
  "max",
  "zoe",
  "ben",
];
const LAST = [
  "silva",
  "santos",
  "ferreira",
  "smith",
  "jones",
  "brown",
  "müller",
  "schmidt",
  "martin",
  "bernard",
  "sharma",
  "patel",
  "tanaka",
  "sato",
  "garcia",
  "lopez",
  "rossi",
  "bianchi",
  "nowak",
  "kowalski",
  "wilson",
  "taylor",
  "costa",
  "dubois",
  "fischer",
  "kim",
  "nguyen",
];
const DOMAINS = [
  ["gmail.com", 45],
  ["outlook.com", 14],
  ["icloud.com", 12],
  ["yahoo.com", 7],
  ["proton.me", 5],
  ["hotmail.com", 6],
  ["gmx.de", 3],
  ["acme.co", 4],
  ["hey.com", 2],
  ["duck.com", 2],
  ["privaterelay.appleid.com", 2],
];
const EMAIL_CLASS = {
  disposable_email_domain: "disposable",
  relay_email: "relay",
  subaddressed_email: "subaddress",
  multiple_aliases_per_email: "alias",
  generated_email: "generated",
  invalid_email: "invalid",
  unreachable_email: "unreachable",
  fraudulent_email_domain: "fraudulent",
  low_quality_email: "lowQuality",
};
const RELAY = /(^|\.)(duck\.com|privaterelay\.appleid\.com|mozmail\.com)$/;
const emailClasses = (label, names) => {
  const [local = "", domain = ""] = String(label ?? "").split("@");
  return [
    ...new Set([
      ...names.map((n) => EMAIL_CLASS[n]).filter(Boolean),
      ...(RELAY.test(domain) ? ["relay"] : []),
      ...(local.includes("+") || (domain === "gmail.com" && local.includes("."))
        ? ["subaddress"]
        : []),
    ]),
  ];
};
const METHODS = [
  ["password", 66],
  ["passkey", 16],
  ["oauth", 12],
  ["magic_link", 6],
];

export const ACCOUNT_RULES = [
  {
    id: "challenge-takeover-risk-over-60",
    name: "Challenge takeover risk over 60",
    enabled: true,
    match: "all",
    conditions: [{ field: "risk_ato", op: "gte", value: 60 }],
    action: "challenge",
  },
  {
    id: "challenge-shared-devices",
    name: "Challenge shared devices",
    enabled: true,
    match: "all",
    conditions: [{ field: "device_accounts_24h", op: "gte", value: 3 }],
    action: "challenge",
  },
  {
    id: "challenge-disposable-signups",
    name: "Challenge disposable signups",
    enabled: true,
    match: "all",
    conditions: [
      { field: "account_signal", op: "has", value: "disposable_email_domain" },
    ],
    action: "challenge",
  },
  {
    id: "blocklist-account",
    name: "Block users and devices on the block list",
    enabled: true,
    match: "all",
    conditions: [
      { field: "account_list", op: "in_list", value: `blk_${ACCOUNT_KEY}` },
    ],
    action: "block",
  },
];
const RULE_NAMES = Object.fromEntries(ACCOUNT_RULES.map((r) => [r.id, r]));

const weighted = (r, list, w = (x) => x[1]) => {
  let n = r() * list.reduce((s, x) => s + w(x), 0);
  for (const x of list) {
    n -= w(x);
    if (n < 0) return x;
  }
  return list[0];
};
const one = (r, list) => list[Math.floor(r() * list.length)];
const unaccented = (s) => s.normalize("NFD").replace(/\p{M}/gu, "");
const hex = (r, n) =>
  Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join("");
const flagOf = (n) =>
  SIGNAL_NAMES.includes(n) ? `signal:${n}` : `account:${n}`;
const signalId = (flag) => (flag.startsWith("signal:") ? flag.slice(7) : flag);
const eventOf = (action) => String(action).split(":")[0];
const stepOf = (action) => String(action).split(":")[1] ?? null;

const uuid = (ts, r) => {
  const t = ts.toString(16).padStart(12, "0");
  return `${t.slice(0, 8)}-${t.slice(8, 12)}-7${hex(r, 3)}-${(8 + Math.floor(r() * 4)).toString(16)}${hex(r, 3)}-${hex(r, 12)}`;
};

function generate() {
  const r = prng(0xacc0_0de5);
  const now = Date.now();
  const start = now - 45 * DAY;
  const events = [];
  const accounts = new Map();
  const devices = new Map();
  const ipInfo = new Map();
  const trust = new Map();

  const newDevice = (d) => {
    const fp = hex(r, 16);
    devices.set(fp, { browser: d[0], os: d[1], platform: d[2], ua: d[3] });
    return fp;
  };
  const place = (country, seed) => {
    const list = CITIES[country] ?? [];
    if (!list.length) return { city: null, lat: null, lon: null };
    const [city, lat, lon] = weighted(
      () => seed,
      list,
      (c) => c[3] ?? 1,
    );
    return { city, lat, lon };
  };
  const ipFor = (prefix, asn, org, country, where, kinds = []) => {
    const ip =
      `${prefix}.${1 + Math.floor(r() * 254)}.${1 + Math.floor(r() * 254)}`
        .split(".")
        .slice(0, 4)
        .join(".");
    ipInfo.set(ip, { asn, org, country, ...where, kinds });
    return ip;
  };
  const account = (id, label, extra = {}) => {
    const a = {
      id,
      label,
      events: 0,
      devices: new Set(),
      countries: new Set(),
      isps: new Set(),
      oses: new Set(),
      ...extra,
    };
    accounts.set(id, a);
    return a;
  };
  const scoreOf = (names, proof, human) => {
    const { ato, abuse } = riskScores(names, { proof });
    let keep = 1 - human;
    const less = weakerIpTypes(names, (n) => BOT_WEIGHTS[n] ?? 0);
    for (const n of names) if (!less.has(n)) keep *= 1 - (BOT_WEIGHTS[n] ?? 0);
    return { ato, abuse, bot: Math.round((1 - keep) * 100) };
  };
  const ruleFor = (e) => {
    if (e.listed) return ["block", "blocklist-account"];
    if (e.names.includes("disposable_email_domain") && e.event === "signup")
      return ["challenge", "challenge-disposable-signups"];
    if (e.names.includes("multiple_accounts_per_device"))
      return ["challenge", "challenge-shared-devices"];
    if (e.risk_ato >= 60)
      return ["challenge", "challenge-takeover-risk-over-60"];
    return ["pass", ""];
  };
  const push = (a, ts, action, ctx, names = [], extra = {}) => {
    const info = ipInfo.get(ctx.ip) ?? {};
    const dev = devices.get(ctx.fp) ?? {};
    const all = [...new Set(names)];
    const s = scoreOf(all, !!extra.proof, ctx.human ?? 0.08);
    const e = {
      id: uuid(ts, r),
      ts,
      account: a.id,
      action,
      event: eventOf(action),
      reason: extra.reason ?? null,
      ip: ctx.ip,
      asn: info.asn ?? null,
      asn_org: info.org ?? null,
      country: info.country ?? null,
      city: info.city ?? null,
      lat: info.lat ?? null,
      lon: info.lon ?? null,
      fp: ctx.fp,
      browser: dev.browser ?? null,
      os: dev.os ?? null,
      platform: dev.platform ?? null,
      ua: dev.ua ?? null,
      lang: ctx.lang ?? "en-US",
      names: all,
      method: extra.method ?? null,
      proof: !!extra.proof,
      stepup: extra.stepup ?? null,
      listed: !!ctx.listed,
      risk_ato: s.ato,
      risk_abuse: s.abuse,
      bot: s.bot,
      score: s.bot / 100,
    };
    const [outcome, rule] = extra.outcome
      ? [extra.outcome, extra.rule ?? ""]
      : ruleFor(e);
    e.outcome = outcome;
    e.rule = rule;
    e.flags = [
      ...(e.method ? [`method:${e.method}`] : []),
      ...all.map(flagOf),
      ...(action === "signup:attempt"
        ? emailClasses(a.label, all).map((c) => `email:${c}`)
        : []),
    ];
    if (action.startsWith("login:failed:"))
      events.push({
        ...e,
        id: uuid(ts - 1200, prng(e.ts)),
        ts: ts - 1200,
        action: "login:attempt",
        reason: null,
      });
    if (outcome === "pass" && action.includes(":failed")) e.outcome = "fail";
    events.push(e);
    a.events++;
    return e;
  };
  const history = (a, ctx) => {
    const dev = devices.get(ctx.fp);
    const info = ipInfo.get(ctx.ip) ?? {};
    const names = [];
    if (a.events > 0) {
      if (!a.devices.has(ctx.fp)) names.push("new_device");
      if (info.country && !a.countries.has(info.country))
        names.push("new_country");
      if (info.asn && !a.isps.has(info.asn)) names.push("new_isp");
      if (dev && !a.oses.has(dev.os)) names.push("new_os");
    }
    a.devices.add(ctx.fp);
    if (info.country) a.countries.add(info.country);
    if (info.asn) a.isps.add(info.asn);
    if (dev) a.oses.add(dev.os);
    return names;
  };
  const trustOf = (id) => {
    if (!trust.has(id)) trust.set(id, { networks: [], browsers: [] });
    return trust.get(id);
  };
  const login = (
    a,
    ts,
    ctx,
    { method = "password", fail = 0, extra = [] } = {},
  ) => {
    const names = [...history(a, ctx), ...extra];
    for (let i = 0; i < fail; i++)
      push(
        a,
        ts - (fail - i) * 40_000,
        "login:failed:bad_password",
        ctx,
        names,
        { reason: "bad_password", method },
      );
    const attempt = push(a, ts, "login:attempt", ctx, names, { method });
    if (attempt.outcome === "block") return attempt;
    const stepup = attempt.outcome === "challenge" && !ctx.attacker;
    if (attempt.outcome === "challenge" && ctx.attacker) return attempt;
    const ok = push(
      a,
      ts + 1500 + Math.floor(r() * 4000),
      "login:succeeded",
      ctx,
      names,
      {
        method,
        proof: stepup,
        stepup: stepup ? "ok" : null,
        reason: stepup ? "stepup_passed" : null,
        outcome: attempt.outcome === "challenge" ? "pass" : attempt.outcome,
        rule: attempt.rule,
      },
    );
    if (stepup) {
      const t = trustOf(a.id);
      if (!t.browsers.some((b) => b.fp === ctx.fp))
        t.browsers.push({
          fp: ctx.fp,
          browser: ok.browser,
          os: ok.os,
          at: ok.ts,
          factor: "email",
        });
      const info = ipInfo.get(ctx.ip);
      if (info?.asn && !t.networks.some((n) => n.asn === info.asn))
        t.networks.push({
          asn: info.asn,
          org: info.org,
          country: info.country,
          at: ok.ts,
        });
    }
    return ok;
  };

  const people = [];
  for (let i = 0; i < 330; i++) {
    const home = weighted(r, HOMES);
    const [country, , lang, isps] = home;
    const isp = one(r, isps);
    const where = place(country, r());
    const first = one(r, FIRST);
    const last = one(r, LAST);
    const domain = weighted(r, DOMAINS)[0];
    const label = `${unaccented(`${first}.${last}`)}${r() < 0.4 ? Math.floor(r() * 99) : ""}@${domain}`;
    const fresh = r() < 0.24;
    const registered = fresh
      ? start + r() * 44 * DAY
      : now - (60 + r() * 900) * DAY;
    const id = hex(r, 16);
    const a = account(id, label, {
      registered,
      name: `${first[0].toUpperCase()}${first.slice(1)} ${last[0].toUpperCase()}${last.slice(1)}`,
      avatar:
        Number.parseInt(id[0], 16) < 13
          ? `https://avatars.tiago.zip/random.png?seed=${id}`
          : null,
      mfa: r() < 0.35 ? "totp" : null,
      verified: r() < 0.9,
    });
    const devs = [newDevice(weighted(r, DEVICES, (d) => d[4]))];
    if (r() < 0.45) devs.push(newDevice(weighted(r, DEVICES, (d) => d[4])));
    const homeIp = ipFor(isp[2], isp[0], isp[1], country, where);
    const second =
      r() < 0.4 ? ipFor(isp[2], isp[0], isp[1], country, where) : homeIp;
    const human = 0.03 + r() * 0.12;
    const ctx0 = { lang, human };
    people.push({ a, devs, homeIp, second, ctx0, country });
    const t = Math.max(start, registered);
    if (fresh) {
      const ctx = { ...ctx0, fp: devs[0], ip: homeIp };
      history(a, ctx);
      push(a, t, "signup:attempt", ctx, [], {});
      push(a, t + 2000, "signup:succeeded", ctx, [], { method: "password" });
    } else {
      a.devices.add(devs[0]);
      a.countries.add(country);
      a.isps.add(isp[0]);
      a.oses.add(devices.get(devs[0]).os);
      a.events = 1;
    }
    const n = Math.max(1, Math.round(Math.exp(r() * 3.2)));
    const times = Array.from({ length: n }, () => t + r() * (now - t)).sort(
      (x, y) => x - y,
    );
    for (const ts of times) {
      const fp = r() < 0.8 ? devs[0] : one(r, devs);
      const ip = r() < 0.75 ? homeIp : second;
      const method = weighted(r, METHODS)[0];
      const e = login(
        a,
        Math.round(ts),
        { ...ctx0, fp, ip },
        { method, fail: r() < 0.05 ? 1 + Math.floor(r() * 2) : 0 },
      );
      if (e?.action === "login:succeeded" && r() < 0.35)
        push(
          a,
          e.ts + 60_000 + Math.floor(r() * 20 * MIN),
          "transaction",
          { ...ctx0, fp, ip },
          [],
          {},
        );
      if (r() < 0.02)
        push(
          a,
          Math.round(ts) + 3 * MIN,
          "password_reset_request",
          { ...ctx0, fp, ip },
          [],
          { method: "magic_link" },
        );
    }
  }

  for (const p of people.filter(() => r() < 0.05)) {
    const trip = one(
      r,
      HOMES.filter((h) => h[0] !== p.country),
    );
    const isp = trip[3][0];
    const ts = now - (2 + r() * 30) * DAY;
    const phone = newDevice(DEVICES[6]);
    login(
      p.a,
      Math.round(ts),
      {
        ...p.ctx0,
        fp: phone,
        ip: ipFor(isp[2], isp[0], isp[1], trip[0], place(trip[0], r())),
      },
      { method: "password" },
    );
  }

  const traveller = people[7];
  {
    const ts = now - 26 * HOUR;
    const ctx = {
      ...traveller.ctx0,
      fp: traveller.devs[0],
      ip: traveller.homeIp,
    };
    login(traveller.a, ts, ctx, { method: "password" });
    const far = HOMES.find(
      (h) => h[0] === (traveller.country === "JP" ? "US" : "JP"),
    );
    login(
      traveller.a,
      ts + 50 * MIN,
      {
        ...traveller.ctx0,
        fp: newDevice(DEVICES[2]),
        ip: ipFor(
          far[3][0][2],
          far[3][0][0],
          far[3][0][1],
          far[0],
          place(far[0], 0.3),
        ),
      },
      { method: "password", extra: ["impossible_travel", "unfamiliar_login"] },
    );
  }

  const m247 = {
    country: "RO",
    ...place("RO", 0.1),
    kinds: ["datacenter", "vpn"],
  };
  const stuffIps = Array.from({ length: 5 }, () =>
    ipFor("45.89", 9009, "M247 Europe", "RO", m247, m247.kinds),
  );
  const stuffer = newDevice(DEVICES[4]);
  const stuffStart = now - 3 * DAY - 5 * HOUR;
  const known = people.filter(() => r() < 0.08).slice(0, 24);
  const stuffNames = [
    "datacenter_ip",
    "vpn_access",
    "high_activity_device",
    "high_activity_ip",
    "credential_stuffing",
  ];
  known.forEach((p, i) => {
    const tries = 10 + Math.floor(r() * 7);
    for (let k = 0; k < tries; k++) {
      const ts =
        stuffStart + i * 4 * MIN + k * 9 * MIN + Math.floor(r() * 60_000);
      const ctx = {
        fp: stuffer,
        listed: ts > stuffStart + 100 * MIN,
        ip: one(r, stuffIps),
        lang: "en-US",
        human: 0.62,
        attacker: true,
      };
      const names = [
        ...history(p.a, ctx),
        ...stuffNames,
        ...(k > 2
          ? ["multiple_accounts_per_device", "account_many_failures"]
          : []),
      ];
      if (k === tries - 1 && i % 9 === 0) {
        push(
          p.a,
          ts,
          "login:attempt",
          ctx,
          [...names, "new_network_after_failures"],
          { method: "password" },
        );
      } else
        push(p.a, ts, "login:failed:bad_password", ctx, names, {
          reason: "bad_password",
          method: "password",
        });
    }
  });
  for (let i = 0; i < 40; i++) {
    const gid = hex(r, 16);
    const pick = (list, at) =>
      unaccented(
        list[Number.parseInt(gid.slice(at, at + 4), 16) % list.length],
      );
    const ghost = account(
      gid,
      `${pick(FIRST, 0)}${pick(LAST, 4)}${Number.parseInt(gid.slice(8, 11), 16)}@${pick(["yahoo.com", "hotmail.com", "aol.com", "gmail.com", "mail.ru"], 12)}`,
      { ghost: true },
    );
    const ctx = {
      fp: stuffer,
      ip: one(r, stuffIps),
      lang: "en-US",
      human: 0.62,
      attacker: true,
    };
    push(
      ghost,
      stuffStart + i * 3 * MIN + Math.floor(r() * 90_000),
      "login:failed:unknown_account",
      ctx,
      [...stuffNames, "multiple_accounts_per_device"],
      { reason: "unknown_account", method: "password" },
    );
  }

  const ringDevice = newDevice(DEVICES[2]);
  const proxies = HOMES.filter((h) =>
    ["NL", "DE", "GB"].includes(h[0]),
  ).flatMap((h) =>
    h[3].map((isp) => ipFor(isp[2], isp[0], isp[1], h[0], place(h[0], r()))),
  );
  const ringStart = now - 6 * DAY - 7 * HOUR;
  const ring = [];
  for (let i = 0; i < 24; i++) {
    const first = one(r, FIRST);
    const a = account(
      hex(r, 16),
      `${unaccented(first)}.${one(r, "abcdefghijklmnoprst".split(""))}${1990 + Math.floor(r() * 12)}${Math.floor(r() * 20)}@gmail.com`,
      { registered: ringStart + i * 6 * MIN, fresh: true },
    );
    ring.push(a);
    const ctx = {
      fp: ringDevice,
      ip: one(r, proxies),
      lang: "en-GB",
      human: 0.4,
      attacker: true,
    };
    const names = [
      "generated_email",
      "multiple_aliases_per_email",
      ...(i > 2
        ? ["multiple_accounts_per_device", "ip_many_signups", "account_ring"]
        : []),
    ];
    history(a, ctx);
    const ts = ringStart + i * 6 * MIN + Math.floor(r() * 90_000);
    push(a, ts, "signup:attempt", ctx, names, {
      reason: i > 2 ? "ip_many_signups" : null,
    });
    push(a, ts + 2500, "signup:succeeded", ctx, names, {
      reason: i > 2 ? "email_alias_reuse" : null,
      method: "password",
    });
    for (let k = 0; k < 4 + Math.floor(r() * 5); k++)
      push(
        a,
        ts + (k + 1) * 35 * MIN,
        "transaction",
        { ...ctx, ip: one(r, proxies) },
        ["multiple_accounts_per_device", "high_activity_device"],
        {},
      );
  }

  const burner = newDevice(DEVICES[7]);
  const ruIp = ipFor(
    "91.200",
    48693,
    "Rices Privately owned enterprise",
    "RU",
    place("RU", 0.5),
    ["proxy"],
  );
  const burnStart = now - 12 * DAY;
  const disposable = [
    "10minutemail.com",
    "guerrillamail.com",
    "sharklasers.com",
    "yopmail.com",
    "mailinator.com",
  ];
  for (let i = 0; i < 15; i++) {
    const a = account(
      hex(r, 16),
      `${one(r, ["deal", "promo", "free", "xx", "bonus"])}${10000 + Math.floor(r() * 89999)}@${one(r, disposable)}`,
      { registered: burnStart + i * 4 * MIN, fresh: true },
    );
    const ctx = {
      fp: burner,
      ip: ruIp,
      lang: "ru-RU",
      human: 0.3,
      attacker: true,
    };
    const names = [
      "disposable_email_domain",
      "generated_email",
      "proxy_ip",
      ...(i > 2 ? ["multiple_accounts_per_device", "ip_many_signups"] : []),
    ];
    history(a, ctx);
    const ts = burnStart + i * 4 * MIN + Math.floor(r() * 60_000);
    push(a, ts, "signup:attempt", ctx, names, {});
    push(a, ts + 3000, "signup:succeeded", ctx, names, { method: "password" });
  }

  const hijacked = people[21];
  {
    const ts = now - 2 * DAY - 3 * HOUR;
    const ctx = {
      fp: newDevice(DEVICES[1]),
      ip: ipFor("177.54", 28573, "Claro NXT", "BR", place("BR", 0.4), [
        "proxy",
      ]),
      lang: "pt-BR",
      human: 0.2,
      attacker: true,
    };
    const names = [
      ...history(hijacked.a, ctx),
      "residential_proxy",
      "unfamiliar_login",
      "impossible_travel",
    ];
    push(hijacked.a, ts, "login:failed:bad_password", ctx, names, {
      reason: "bad_password",
      method: "password",
    });
    push(hijacked.a, ts + 3 * MIN, "login:succeeded", ctx, names, {
      method: "password",
      outcome: "pass",
    });
    push(hijacked.a, ts + 7 * MIN, "profile_update:succeeded", ctx, names, {
      outcome: "pass",
    });
    push(hijacked.a, ts + 11 * MIN, "transaction", ctx, names, {
      outcome: "pass",
    });
  }

  events.sort((x, y) => x.ts - y.ts);
  return {
    events,
    accounts,
    devices,
    ipInfo,
    trust,
    ring: ring.map((a) => a.id),
    ringDevice,
    stuffer,
    stuffIps,
    generated: now,
  };
}

let data;
export const accountData = () => {
  data ??= generate();
  return data;
};

export const CUSTOM_PREFIX = "custom_";

export const signalInfo = (flag, customs = []) => {
  const kind = flag.startsWith("signal:") ? "signal" : "account";
  const id = flag.slice(kind.length + 1);
  const own = kind === "signal" && id.startsWith(CUSTOM_PREFIX);
  const def = own
    ? (customs.find((s) => s.id === id.slice(CUSTOM_PREFIX.length)) ?? null)
    : null;
  const [category = "behavior", description = null] = own
    ? ["custom", def?.description ?? null]
    : (SIGNAL_CATALOG[id] ?? []);
  const [takeover = 0, abuse = 0] = def
    ? [def.weights?.takeover, def.weights?.abuse]
    : (SCORE_WEIGHTS[id] ?? []);
  return {
    flag,
    id,
    kind,
    category,
    ...(own && { custom: def }),
    name:
      def?.name ??
      (kind === "signal" ? SIGNAL_LABELS[id] : REASONS[id]) ??
      id
        .slice(own ? CUSTOM_PREFIX.length : 0)
        .replaceAll("_", " ")
        .replace(/^./, (c) => c.toUpperCase()),
    description,
    weights: { takeover, abuse, bot: Math.round((BOT_WEIGHTS[id] ?? 0) * 100) },
    adds: kind === "account" ? (REASON_SIGNALS[id] ?? null) : null,
  };
};

export {
  EVENT_LABELS,
  eventOf,
  RULE_NAMES,
  SIGNAL_CATEGORIES,
  signalId,
  stepOf,
};
