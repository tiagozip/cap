import { createHash } from "node:crypto";
import { db, hgetall } from "#db";
import { isLocalHostname } from "../policy/address.js";
import { allowPrivate, pinnedFetch, sign } from "../policy/webhooks.js";
import { openSecret, sealSecret } from "../secret-box.js";
import { CONNECTORS, HOOK_PREFIX } from "./connector-catalog.js";
import { ACCOUNT_EVENTS } from "./policy.js";

const CACHE_TTL = 5_000;
const MAX_TIMEOUT = 1_000;
const MAX_BODY_BYTES = 256 * 1024;
const IP_TTL = 6 * 3600;
const EMAIL_TTL = 7 * 86400;
const HOOK_ID = /^[a-z0-9_]{1,32}$/;
const MAX_HOOK_SIGNALS = 16;
const STATUS_FIELDS = [
  "day",
  "ok",
  "failed",
  "lastOk",
  "lastError",
  "lastErrorAt",
];
const configs = new Map();

const storeKey = (scope) => `conn:${scope}`;
const statusKey = (scope) => `connst:${scope}`;
const hash = (v) => createHash("sha256").update(v).digest("hex").slice(0, 32);
const lower = (label) =>
  /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;
const on = (v) => v === true || v === "true" || v === 1;
const clamp = (v, lo, hi, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

export async function listConnectors(scope) {
  const raw = await hgetall(storeKey(scope));
  const out = {};
  for (const [id, v] of Object.entries(raw ?? {}))
    try {
      out[id] = JSON.parse(v);
    } catch {}
  return out;
}

async function enabledConnectors(scope) {
  const hit = configs.get(scope);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.list;
  const all = await listConnectors(scope);
  const list = Object.entries(all)
    .filter(([id, c]) => c.enabled && CONNECTORS[id])
    .map(([id, c]) => ({ id, ...c }));
  if (configs.size > 5_000) configs.clear();
  configs.set(scope, { list, ts: Date.now() });
  return list;
}

const mask = (secret) => (secret ? "set" : null);

export function publicConnector(id, saved = {}) {
  const def = CONNECTORS[id];
  const options = { ...saved.options };
  return {
    id,
    enabled: !!saved.enabled,
    configured: !!saved.secret || (id === "webhook" && !!options.url),
    secret: mask(saved.secret),
    options,
    events: saved.events ?? def.events,
  };
}

function checkHookUrl(raw) {
  let url;
  try {
    url = new URL(String(raw ?? ""));
  } catch {
    return { error: "Enter a valid URL" };
  }
  if (url.protocol !== "https:" && !allowPrivate())
    return { error: "The URL must use https" };
  if (url.username || url.password)
    return { error: "Put credentials in the signing secret, not the URL" };
  if (!allowPrivate() && isLocalHostname(url.hostname))
    return { error: "The URL can't point at a private or local address" };
  return { url: url.toString() };
}

export function validateConnector(scope, id, input, current = {}) {
  const def = CONNECTORS[id];
  if (!def) return { error: "Connector not found" };
  const next = {
    enabled: input.enabled ?? current.enabled ?? false,
    secret: current.secret ?? null,
    options: { ...current.options },
    events: current.events ?? def.events,
  };
  if (typeof input.secret === "string") {
    const secret = input.secret.trim();
    if (secret.length > 512) return { error: "That key is too long" };
    if (secret) {
      const sealed = sealSecret(scope, secret);
      if (!sealed)
        return { error: "Set ADMIN_KEY on the server to store connector keys" };
      next.secret = sealed;
    } else next.secret = null;
  }
  const options = input.options ?? {};
  for (const field of def.fields) {
    if (field.id === "secret" || !(field.id in options)) continue;
    const v = options[field.id];
    if (field.options) {
      if (!field.options.some(([k]) => k === v))
        return { error: `Pick a ${lower(field.label)}` };
      next.options[field.id] = v;
    } else if (field.type === "bool") next.options[field.id] = on(v);
    else if (field.id === "url") {
      if (!v) {
        delete next.options.url;
        continue;
      }
      const { url, error } = checkHookUrl(v);
      if (error) return { error };
      next.options.url = url;
    } else if (field.type === "text") {
      const text = String(v ?? "").trim();
      if (text && !/^[A-Za-z0-9_.@-]{1,64}$/.test(text))
        return { error: `Check the ${lower(field.label)}` };
      if (text) next.options[field.id] = text;
      else delete next.options[field.id];
    }
  }
  if (def.threshold && "threshold" in options)
    next.options.threshold = clamp(
      options.threshold,
      1,
      100,
      def.threshold.default,
    );
  if ("timeout" in options)
    next.options.timeout = clamp(
      options.timeout,
      200,
      MAX_TIMEOUT,
      MAX_TIMEOUT,
    );
  if (input.events !== undefined) {
    if (input.events === "all") next.events = "all";
    else if (
      Array.isArray(input.events) &&
      input.events.length &&
      input.events.every((e) => ACCOUNT_EVENTS.includes(e))
    )
      next.events = [...new Set(input.events)];
    else return { error: "Pick at least one event" };
  }
  const needs = def.fields.find((f) => f.secret && !f.optional);
  if (next.enabled && needs && !next.secret)
    return { error: `Add the ${lower(needs.label)} first` };
  if (next.enabled && id === "webhook" && !next.options.url)
    return { error: "Add the URL first" };
  const text = def.fields.find(
    (f) => f.type === "text" && !f.optional && !next.options[f.id],
  );
  if (next.enabled && text)
    return { error: `Add the ${lower(text.label)} first` };
  return { connector: next };
}

export async function saveConnector(scope, id, connector) {
  if (connector)
    await db.send("HSET", [storeKey(scope), id, JSON.stringify(connector)]);
  else
    await Promise.all([
      db.send("HDEL", [storeKey(scope), id]),
      db.send("HDEL", [
        statusKey(scope),
        ...STATUS_FIELDS.map((f) => `${id}.${f}`),
      ]),
    ]);
  configs.delete(scope);
}

const today = (now = Date.now()) => Math.floor(now / 86_400_000);

export async function connectorStatus(scope) {
  const raw = await hgetall(statusKey(scope)).catch(() => ({}));
  const out = {};
  for (const [field, v] of Object.entries(raw ?? {})) {
    const at = field.lastIndexOf(".");
    const name = field.slice(at + 1);
    if (at < 1 || !STATUS_FIELDS.includes(name)) continue;
    const id = field.slice(0, at);
    out[id] ??= {
      ok: 0,
      failed: 0,
      lastOk: null,
      lastError: null,
      lastErrorAt: null,
    };
    out[id][name] = name === "lastError" ? v : Number(v);
  }
  for (const s of Object.values(out)) {
    if (s.day === today()) continue;
    s.ok = 0;
    s.failed = 0;
  }
  return out;
}

async function noteStatus(scope, id, ok, error) {
  const now = Date.now();
  const key = statusKey(scope);
  const day = String(today(now));
  try {
    if ((await db.hget(key, `${id}.day`)) !== day)
      await db.send("HSET", [
        key,
        `${id}.day`,
        day,
        `${id}.ok`,
        "0",
        `${id}.failed`,
        "0",
      ]);
    await Promise.all([
      db.send("HINCRBY", [key, `${id}${ok ? ".ok" : ".failed"}`, "1"]),
      db.send("HSET", [
        key,
        ...(ok
          ? [`${id}.lastOk`, String(now)]
          : [
              `${id}.lastError`,
              String(error ?? "").slice(0, 300),
              `${id}.lastErrorAt`,
              String(now),
            ]),
      ]),
    ]);
  } catch {}
}

class ConnectorError extends Error {}

async function getJson(url, init, timeout) {
  const { missing, ...rest } = init ?? {};
  let res;
  try {
    res = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
      ...rest,
      headers: {
        "user-agent": "Cap/1",
        accept: "application/json",
        ...rest.headers,
      },
    });
  } catch (e) {
    throw new ConnectorError(
      e?.name === "TimeoutError"
        ? `Timed out after ${timeout} ms`
        : "Couldn't reach the service",
    );
  }
  if (res.status === 404 || res.status === missing) {
    await res.body?.cancel();
    return null;
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel();
    throw new ConnectorError("The service rejected the key");
  }
  if (res.status === 429) {
    await res.body?.cancel();
    throw new ConnectorError("The service is rate limiting this key");
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new ConnectorError(`The service answered with HTTP ${res.status}`);
  }
  return readJson(res, "The service");
}

async function readJson(res, who) {
  const tooLarge = `${who} answered with more than 256 KB`;
  if (Number(res.headers.get("content-length")) > MAX_BODY_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw new ConnectorError(tooLarge);
  }
  const reader = res.body?.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true };
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      throw new ConnectorError(tooLarge);
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(await new Blob(chunks).text());
  } catch {
    throw new ConnectorError(`${who} didn't answer with JSON`);
  }
}

const pick = (pairs) => pairs.filter(([, hit]) => hit).map(([s]) => s);

const DEVICE_IDS = ["fingerprint", "stytch", "seon", "verisoul"];

export function deviceTokensOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const id of DEVICE_IDS) {
    const v = raw[id];
    if (typeof v === "string" && v.trim() && v.length <= 32_768)
      out[id] = v.trim();
  }
  return Object.keys(out).length ? out : null;
}

const postJson = (url, headers, body, opts, missing) =>
  getJson(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      missing,
    },
    opts.timeout,
  );

const PROVIDERS = {
  fingerprint: {
    lookup: (input) => input.deviceTokens?.fingerprint,
    async call(requestId, secret, opts) {
      const host =
        opts.region === "eu"
          ? "eu.api.fpjs.io"
          : opts.region === "ap"
            ? "ap.api.fpjs.io"
            : "api.fpjs.io";
      return getJson(
        `https://${host}/events/${encodeURIComponent(requestId)}`,
        { headers: { "Auth-API-Key": secret } },
        opts.timeout,
      );
    },
    parse(json, input) {
      if (!json) return { signals: ["fingerprint_mismatch"], values: {} };
      const p = json.products ?? {};
      const r = (name) => p[name]?.data?.result;
      const id = p.identification?.data;
      const age = id?.timestamp ? Date.now() - Number(id.timestamp) : 0;
      return {
        signals: pick([
          ["bot_behavior", p.botd?.data?.bot?.result === "bad"],
          ["browser_tampering", r("tampering") === true],
          ["private_browsing", r("incognito") === true],
          ["virtual_machine", r("virtualMachine") === true],
          ["emulated_device", r("emulator") === true],
          ["rooted_device", r("rootApps") === true || r("jailbroken") === true],
          ["vpn_access", r("vpn") === true],
          ["proxy_ip", r("proxy") === true],
          ["tor_ip", r("tor") === true],
          [
            "abuse_ip",
            p.ipBlocklist?.data?.result === true ||
              p.ipBlocklist?.data?.details?.attackSource === true,
          ],
          [
            "fingerprint_mismatch",
            (input.fingerprint &&
              id?.visitorId &&
              id.visitorId !== input.fingerprint) ||
              age > 10 * 60_000,
          ],
        ]),
        values: {
          suspect_score: Number(r("suspectScore")) || 0,
          confidence: Math.round((Number(id?.confidence?.score) || 0) * 100),
        },
      };
    },
  },
  stytch: {
    lookup: (input) => input.deviceTokens?.stytch,
    call: (token, secret, opts, input) =>
      postJson(
        "https://telemetry.stytch.com/v1/fingerprint/lookup",
        { authorization: `Basic ${btoa(`${opts.account}:${secret}`)}` },
        {
          telemetry_id: token,
          ...(/^[\w+.@-]{1,64}$/.test(input.account ?? "")
            ? { external_metadata: { external_id: input.account } }
            : {}),
        },
        opts,
      ),
    parse(json) {
      if (!json) return { signals: ["invalid_device_data"], values: {} };
      const v = json.verdict ?? {};
      const reasons = Array.isArray(v.reasons) ? v.reasons : [];
      const has = (r) => reasons.includes(r);
      return {
        signals: pick([
          ["headless_browser", has("HEADLESS_BROWSER_AUTOMATION")],
          ["bot_behavior", has("POSSIBLE_BROWSER_AUTOMATION")],
          [
            "spoofed_device",
            v.is_authentic_device === false ||
              reasons.some((r) => r.endsWith("_DECEPTION")),
          ],
          ["virtual_machine", has("VIRTUAL_MACHINE")],
          ["datacenter_ip", has("KNOWN_DATACENTER_IP")],
          ["device_flagged", v.action === "BLOCK"],
        ]),
        values: {
          verdict: String(v.action ?? "").toLowerCase(),
          reasons: reasons.join(" ").toLowerCase(),
        },
      };
    },
  },
  seon: {
    lookup: (input) => input.deviceTokens?.seon,
    call(session, secret, opts, input) {
      const host = {
        eu: "api.seon.io",
        us: "api.us-east-1-main.seon.io",
        me: "api.me-central-1-main.seon.io",
        ap: "api.ap-southeast-1-main.seon.io",
      }[opts.region];
      return postJson(
        `https://${host}/SeonRestService/fraud-api/v2/`,
        { "x-api-key": secret },
        {
          config: { device_fingerprinting: true },
          session,
          ...(input.ip ? { ip: input.ip } : {}),
          ...(input.account ? { user_id: input.account.slice(0, 100) } : {}),
          ...(input.event ? { action_type: input.event } : {}),
        },
        opts,
      );
    },
    scored: ["fraud_score", "device_flagged"],
    parse(json) {
      if (json?.success === false)
        throw new ConnectorError(
          json.error?.message || "The service refused the lookup",
        );
      const d = json?.data ?? {};
      const dd = d.device_details;
      const flags = [
        ...(Array.isArray(dd?.suspicious_flags) ? dd.suspicious_flags : []),
        ...(Array.isArray(d.suspicious_flags) ? d.suspicious_flags : []),
      ];
      return {
        signals: pick([
          ["invalid_device_data", !dd],
          ["private_browsing", dd?.private === true],
          ["vpn_access", dd?.vpn === true],
          ["proxy_ip", dd?.proxy === true],
          ["bot_behavior", flags.includes("possible_automation")],
          ["device_flagged", d.state === "DECLINE"],
        ]),
        values: {
          fraud_score: Math.round(Number(d.fraud_score) || 0),
          state: String(d.state ?? "").toLowerCase(),
        },
      };
    },
  },
  verisoul: {
    lookup: (input) => input.deviceTokens?.verisoul,
    call: (sessionId, secret, opts, input) =>
      postJson(
        `https://api.${opts.region === "sandbox" ? "sandbox" : "prod"}.verisoul.ai/session/authenticate`,
        { "x-api-key": secret },
        {
          session_id: sessionId,
          account: {
            id: input.account || "anonymous",
            ...(input.email ? { email: input.email } : {}),
          },
        },
        opts,
        400,
      ),
    parse(json) {
      if (!json) return { signals: ["invalid_device_data"], values: {} };
      const r = json.session?.risk_signals ?? {};
      const pct = (v) => Math.round((Number(v) || 0) * 100);
      return {
        signals: pick([
          ["device_flagged", json.decision === "Fake"],
          ["bot_behavior", Number(json.bot) >= 0.5],
          [
            "multiple_accounts_per_device",
            Number(json.multiple_accounts) >= 0.5,
          ],
          [
            "spoofed_device",
            r.device_risk === true || r.location_spoofing === true,
          ],
          ["proxy_ip", r.proxy === true],
          ["vpn_access", r.vpn === true],
          ["tor_ip", r.tor === true],
          ["datacenter_ip", r.datacenter === true],
          ["impossible_travel", r.impossible_travel === true],
        ]),
        values: {
          decision: String(json.decision ?? "").toLowerCase(),
          account_score: pct(json.account_score),
          bot: pct(json.bot),
          multiple_accounts: pct(json.multiple_accounts),
        },
      };
    },
  },
  ipqs: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://ipqualityscore.com/api/json/ip/${encodeURIComponent(secret)}/${encodeURIComponent(ip)}?strictness=1&allow_public_access_points=true`,
        {},
        opts.timeout,
      ),
    parse(json) {
      if (json?.success === false)
        throw new ConnectorError(
          json.message || "The service refused the lookup",
        );
      return {
        signals: pick([
          ["proxy_ip", json?.proxy === true && !json?.vpn && !json?.tor],
          ["vpn_access", json?.vpn === true || json?.active_vpn === true],
          ["tor_ip", json?.tor === true || json?.active_tor === true],
          ["datacenter_ip", json?.connection_type === "Data Center"],
          ["abuse_ip", json?.recent_abuse === true],
          ["bot_behavior", json?.bot_status === true],
        ]),
        values: { fraud_score: Number(json?.fraud_score) || 0 },
      };
    },
    scored: ["fraud_score", "ip_high_fraud_score"],
  },
  abuseipdb: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://api.abuseipdb.com/api/v2/check?ipAddress=${encodeURIComponent(ip)}&maxAgeInDays=90`,
        { headers: { Key: secret } },
        opts.timeout,
      ),
    parse(json) {
      const d = json?.data ?? {};
      return {
        signals: pick([
          ["tor_ip", d.isTor === true],
          ["datacenter_ip", /data center|hosting/i.test(d.usageType ?? "")],
        ]),
        values: {
          score: Number(d.abuseConfidenceScore) || 0,
          reports: Number(d.totalReports) || 0,
        },
      };
    },
    scored: ["score", "abuse_ip"],
  },
  spur: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://api.spur.us/v2/context/${encodeURIComponent(ip)}`,
        { headers: { Token: secret } },
        opts.timeout,
      ),
    parse(json) {
      const types = (json?.tunnels ?? []).map((t) => t?.type);
      const risks = json?.risks ?? [];
      return {
        signals: pick([
          ["vpn_access", types.includes("VPN")],
          ["proxy_ip", types.includes("PROXY")],
          ["tor_ip", types.includes("TOR")],
          [
            "residential_proxy",
            risks.includes("CALLBACK_PROXY") ||
              (json?.client?.proxies?.length ?? 0) > 0,
          ],
          ["datacenter_ip", json?.infrastructure === "DATACENTER"],
          [
            "abuse_ip",
            risks.some((r) => ["MALWARE", "SPAM", "ATTACKER"].includes(r)),
          ],
        ]),
        values: {},
      };
    },
  },
  greynoise: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://api.greynoise.io/v3/community/${encodeURIComponent(ip)}`,
        { headers: { key: secret } },
        opts.timeout,
      ),
    parse: (json) => ({
      signals: pick([["abuse_ip", json?.classification === "malicious"]]),
      values: {},
    }),
  },
  ipinfo: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://ipinfo.io/${encodeURIComponent(ip)}/privacy`,
        { headers: { authorization: `Bearer ${secret}` } },
        opts.timeout,
      ),
    parse: (json) => ({
      signals: pick([
        ["vpn_access", json?.vpn === true],
        ["proxy_ip", json?.proxy === true],
        ["tor_ip", json?.tor === true],
        ["datacenter_ip", json?.hosting === true],
      ]),
      values: {},
    }),
  },
  ipqs_email: {
    lookup: (input) => input.email,
    ttl: EMAIL_TTL,
    call: (email, secret, opts) =>
      getJson(
        `https://ipqualityscore.com/api/json/email/${encodeURIComponent(secret)}/${encodeURIComponent(email)}?fast=true`,
        {},
        opts.timeout,
      ),
    parse(json) {
      if (json?.success === false)
        throw new ConnectorError(
          json.message || "The service refused the lookup",
        );
      return {
        signals: pick([
          ["disposable_email_domain", json?.disposable === true],
          ["invalid_email", json?.valid === false && json?.disposable !== true],
          ["unreachable_email", json?.deliverability === "low"],
          [
            "risky_email",
            json?.recent_abuse === true || json?.honeypot === true,
          ],
        ]),
        values: { fraud_score: Number(json?.fraud_score) || 0 },
      };
    },
    scored: ["fraud_score", "risky_email"],
  },
  kickbox: {
    lookup: (input) => input.email,
    ttl: EMAIL_TTL,
    call: (email, secret, opts) =>
      getJson(
        `https://api.kickbox.com/v2/verify?email=${encodeURIComponent(email)}&apikey=${encodeURIComponent(secret)}&timeout=${Math.max(1000, opts.timeout - 200)}`,
        {},
        opts.timeout,
      ),
    parse(json) {
      if (json?.success === false)
        throw new ConnectorError(
          json.message || "The service refused the lookup",
        );
      return {
        signals: pick([
          ["disposable_email_domain", json?.disposable === true],
          [
            "invalid_email",
            json?.result === "undeliverable" &&
              ["invalid_email", "invalid_domain"].includes(json?.reason),
          ],
          [
            "unreachable_email",
            json?.result === "undeliverable" &&
              !["invalid_email", "invalid_domain"].includes(json?.reason),
          ],
          ["risky_email", json?.result === "risky"],
        ]),
        values: { sendex: Math.round((Number(json?.sendex) || 0) * 100) },
      };
    },
  },
  maxmind: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://geoip.maxmind.com/geoip/v2.1/insights/${encodeURIComponent(ip)}`,
        {
          headers: {
            authorization: `Basic ${btoa(`${opts.account}:${secret}`)}`,
          },
        },
        opts.timeout,
      ),
    parse(json) {
      const t = json?.traits ?? {};
      return {
        signals: pick([
          ["vpn_access", t.is_anonymous_vpn === true],
          ["proxy_ip", t.is_public_proxy === true],
          ["tor_ip", t.is_tor_exit_node === true],
          ["residential_proxy", t.is_residential_proxy === true],
          ["datacenter_ip", t.is_hosting_provider === true],
        ]),
        values: {
          ...(Number.isFinite(t.user_count) && { users: t.user_count }),
          ...(Number.isFinite(t.static_ip_score) && {
            static_score: t.static_ip_score,
          }),
        },
      };
    },
  },
  ipdata: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://api.ipdata.co/${encodeURIComponent(ip)}/threat?api-key=${encodeURIComponent(secret)}`,
        {},
        opts.timeout,
      ),
    parse(json) {
      return {
        signals: pick([
          ["vpn_access", json?.is_vpn === true],
          ["proxy_ip", json?.is_proxy === true],
          ["tor_ip", json?.is_tor === true],
          ["datacenter_ip", json?.is_datacenter === true],
          [
            "abuse_ip",
            json?.is_known_attacker === true || json?.is_known_abuser === true,
          ],
        ]),
        values: {
          ...(Number.isFinite(json?.scores?.trust_score) && {
            trust_score: json.scores.trust_score,
          }),
          ...(Number.isFinite(json?.scores?.threat_score) && {
            threat_score: json.scores.threat_score,
          }),
        },
      };
    },
  },
  proxycheck: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://proxycheck.io/v2/${encodeURIComponent(ip)}?key=${encodeURIComponent(secret)}&vpn=1&risk=1`,
        {},
        opts.timeout,
      ),
    parse(json, input) {
      if (json?.status === "denied" || json?.status === "error")
        throw new ConnectorError(
          json.message || "The service refused the lookup",
        );
      const d = json?.[input.ip] ?? {};
      const type = String(d.type ?? "").toLowerCase();
      const flagged = d.proxy === "yes";
      return {
        signals: pick([
          ["vpn_access", flagged && type === "vpn"],
          ["tor_ip", flagged && type === "tor"],
          ["proxy_ip", flagged && type !== "vpn" && type !== "tor"],
        ]),
        values: { risk: Number(d.risk) || 0 },
      };
    },
    scored: ["risk", "ip_high_fraud_score"],
  },
  ipapi_is: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://api.ipapi.is/?q=${encodeURIComponent(ip)}&key=${encodeURIComponent(secret)}`,
        {},
        opts.timeout,
      ),
    parse(json) {
      if (json?.error)
        throw new ConnectorError(String(json.error).slice(0, 120));
      return {
        signals: pick([
          ["vpn_access", json?.is_vpn === true],
          ["proxy_ip", json?.is_proxy === true],
          ["tor_ip", json?.is_tor === true],
          ["datacenter_ip", json?.is_datacenter === true],
          ["abuse_ip", json?.is_abuser === true],
        ]),
        values: {},
      };
    },
  },
  ip2location: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://api.ip2location.io/?key=${encodeURIComponent(secret)}&ip=${encodeURIComponent(ip)}&format=json`,
        {},
        opts.timeout,
      ),
    parse(json) {
      if (json?.error)
        throw new ConnectorError(
          json.error.error_message || "The service refused the lookup",
        );
      const p = json?.proxy ?? {};
      return {
        signals: pick([
          ["vpn_access", p.is_vpn === true],
          ["tor_ip", p.is_tor === true],
          ["residential_proxy", p.is_residential_proxy === true],
          [
            "proxy_ip",
            p.is_public_proxy === true ||
              p.is_web_proxy === true ||
              (json?.is_proxy === true && !p.is_vpn && !p.is_tor),
          ],
          ["datacenter_ip", p.is_data_center === true],
          [
            "abuse_ip",
            p.is_spammer === true ||
              p.is_scanner === true ||
              p.is_botnet === true,
          ],
        ]),
        values: Number.isFinite(json?.fraud_score)
          ? { fraud_score: json.fraud_score }
          : {},
      };
    },
    scored: ["fraud_score", "ip_high_fraud_score"],
  },
  vpndetection: {
    lookup: (input) => input.ip,
    ttl: IP_TTL,
    call: (ip, secret, opts) =>
      getJson(
        `https://api.vpndetection.io/${encodeURIComponent(ip)}`,
        { headers: { authorization: `Bearer ${secret}` } },
        opts.timeout,
      ),
    parse(json) {
      if (json?.error)
        throw new ConnectorError(String(json.error).slice(0, 120));
      return {
        signals: pick([
          ["vpn_access", json?.is_vpn === true],
          ["tor_ip", json?.is_tor === true],
        ]),
        values: {},
      };
    },
  },
  zerobounce: {
    lookup: (input) => input.email,
    ttl: EMAIL_TTL,
    call: (email, secret, opts) =>
      getJson(
        `https://api.zerobounce.net/v2/validate?api_key=${encodeURIComponent(secret)}&email=${encodeURIComponent(email)}&ip_address=`,
        {},
        opts.timeout,
      ),
    parse(json) {
      if (json?.error)
        throw new ConnectorError(String(json.error).slice(0, 120));
      const sub = json?.sub_status ?? "";
      return {
        signals: pick([
          ["disposable_email_domain", sub === "disposable"],
          [
            "invalid_email",
            json?.status === "invalid" &&
              [
                "failed_syntax_check",
                "possible_typo",
                "no_dns_entries",
              ].includes(sub),
          ],
          [
            "unreachable_email",
            json?.status === "invalid" &&
              ![
                "failed_syntax_check",
                "possible_typo",
                "no_dns_entries",
              ].includes(sub),
          ],
          [
            "risky_email",
            ["spamtrap", "abuse"].includes(json?.status) || sub === "toxic",
          ],
        ]),
        values: {},
      };
    },
  },
  neverbounce: {
    lookup: (input) => input.email,
    ttl: EMAIL_TTL,
    call: (email, secret, opts) =>
      getJson(
        `https://api.neverbounce.com/v4/single/check?key=${encodeURIComponent(secret)}&email=${encodeURIComponent(email)}`,
        {},
        opts.timeout,
      ),
    parse(json) {
      if (json?.status && json.status !== "success")
        throw new ConnectorError(
          json.message || "The service refused the lookup",
        );
      const flags = json?.flags ?? [];
      return {
        signals: pick([
          ["disposable_email_domain", json?.result === "disposable"],
          [
            "invalid_email",
            json?.result === "invalid" && flags.includes("bad_syntax"),
          ],
          [
            "unreachable_email",
            json?.result === "invalid" && !flags.includes("bad_syntax"),
          ],
        ]),
        values: {},
      };
    },
  },
  emailable: {
    lookup: (input) => input.email,
    ttl: EMAIL_TTL,
    call: (email, secret, opts) =>
      getJson(
        `https://api.emailable.com/v1/verify?email=${encodeURIComponent(email)}&api_key=${encodeURIComponent(secret)}&timeout=${Math.max(2, Math.floor(opts.timeout / 1000))}`,
        {},
        opts.timeout,
      ),
    parse(json) {
      const reason = json?.reason ?? "";
      return {
        signals: pick([
          ["disposable_email_domain", json?.disposable === true],
          [
            "invalid_email",
            json?.state === "undeliverable" &&
              ["invalid_email", "invalid_domain"].includes(reason),
          ],
          [
            "unreachable_email",
            json?.state === "undeliverable" &&
              !["invalid_email", "invalid_domain"].includes(reason),
          ],
          ["risky_email", json?.state === "risky"],
        ]),
        values: Number.isFinite(json?.score) ? { score: json.score } : {},
      };
    },
  },
  webhook: {
    lookup: () => "hook",
    async call(_, secret, opts, input) {
      const body = JSON.stringify({
        event: input.event,
        method: input.method ?? null,
        account: input.account,
        ip: input.ip ?? null,
        country: input.country ?? null,
        asn: input.asn ?? null,
        fingerprint: input.fingerprint ?? null,
        ...(opts.email && { email: input.email ?? null }),
        properties: input.properties ?? {},
      });
      const timestamp = String(Math.floor(Date.now() / 1000));
      let res;
      try {
        res = await pinnedFetch(opts.url, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(opts.timeout),
          body,
          headers: {
            "content-type": "application/json",
            "user-agent": "Cap-Connectors/1",
            ...(secret && {
              "cap-signature": `t=${timestamp},v1=${sign(secret, timestamp, body)}`,
            }),
          },
        });
      } catch (e) {
        throw new ConnectorError(
          e?.name === "TimeoutError"
            ? `Timed out after ${opts.timeout} ms`
            : "Couldn't reach the URL",
        );
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new ConnectorError(
          `Your service answered with HTTP ${res.status}`,
        );
      }
      return readJson(res, "Your service");
    },
    parse(json) {
      const signals = [];
      const weights = {};
      for (const s of (Array.isArray(json?.signals) ? json.signals : []).slice(
        0,
        MAX_HOOK_SIGNALS,
      )) {
        const raw = typeof s === "string" ? s : s?.id;
        if (typeof raw !== "string" || !HOOK_ID.test(raw)) continue;
        const name = `${HOOK_PREFIX}${raw}`;
        signals.push(name);
        weights[name] = [
          clamp(s?.takeover, 0, 100, 20),
          clamp(s?.abuse, 0, 100, 20),
        ];
      }
      const values = {};
      if (Number.isFinite(Number(json?.score)))
        values.score = clamp(json.score, 0, 100, 0);
      for (const [k, v] of Object.entries(json?.values ?? {}).slice(0, 16))
        if (
          HOOK_ID.test(k) &&
          (typeof v === "number" ||
            typeof v === "string" ||
            typeof v === "boolean")
        )
          values[k] = typeof v === "string" ? v.slice(0, 120) : v;
      return { signals, values, weights };
    },
  },
};

const runs = (c, event) =>
  c.events === "all" ||
  (Array.isArray(c.events)
    ? c.events.includes(event)
    : CONNECTORS[c.id].events === "all" ||
      CONNECTORS[c.id].events.includes(event));

async function runOne(scope, c, input, { cache = true } = {}) {
  const provider = PROVIDERS[c.id];
  const def = CONNECTORS[c.id];
  const key = provider.lookup(input);
  if (!key) return null;
  const secret = c.secret ? openSecret(scope, c.secret) : null;
  if (c.secret && !secret)
    throw new ConnectorError("The stored key can't be read, add it again");
  const opts = {
    region: def.fields.find((f) => f.id === "region")?.default,
    ...c.options,
    timeout: Math.min(c.options?.timeout ?? MAX_TIMEOUT, MAX_TIMEOUT),
  };
  const cacheKey =
    cache && provider.ttl ? `connc:${scope}:${c.id}:${hash(key)}` : null;
  let parsed = cacheKey
    ? await db
        .get(cacheKey)
        .then((v) => (v ? JSON.parse(v) : null))
        .catch(() => null)
    : null;
  const cached = !!parsed;
  if (!parsed) {
    const json = await provider.call(key, secret, opts, input);
    parsed = provider.parse(json, input);
    if (cacheKey)
      await db
        .send("SET", [
          cacheKey,
          JSON.stringify(parsed),
          "EX",
          String(provider.ttl),
        ])
        .catch(() => {});
  }
  const signals = [...parsed.signals];
  if (provider.scored) {
    const [value, signal] = provider.scored;
    const threshold = opts.threshold ?? def.threshold?.default ?? 100;
    if ((parsed.values[value] ?? 0) >= threshold && !signals.includes(signal))
      signals.push(signal);
  }
  return { ...parsed, signals, cached };
}

export async function runConnectors(scope, input) {
  let list;
  try {
    list = (await enabledConnectors(scope)).filter((c) => runs(c, input.event));
  } catch {
    return null;
  }
  if (!list.length) return null;
  const replayed = new Set();
  await Promise.all(
    list
      .filter((c) => input.deviceTokens?.[c.id])
      .map(async (c) => {
        const fresh = await db
          .send("SET", [
            `connfp:${scope}:${c.id}:${hash(input.deviceTokens[c.id])}`,
            "1",
            "EX",
            "3600",
            "NX",
          ])
          .catch(() => "OK");
        if (fresh !== "OK") replayed.add(c.id);
      }),
  );
  const results = await Promise.all(
    list.map(async (c) => {
      try {
        const r = await runOne(scope, c, input);
        if (r && !r.cached) await noteStatus(scope, c.id, true);
        return r && [c.id, r];
      } catch (e) {
        await noteStatus(
          scope,
          c.id,
          false,
          e instanceof ConnectorError ? e.message : "Something went wrong",
        );
        if (!(e instanceof ConnectorError))
          console.error(`[cap] connector ${c.id} failed:`, e);
        return null;
      }
    }),
  );
  const out = { signals: [], weights: {}, values: {}, ran: [] };
  for (const hit of results) {
    if (!hit) continue;
    const [id, r] = hit;
    out.ran.push(id);
    out.signals.push(...r.signals);
    Object.assign(out.weights, r.weights);
    for (const [k, v] of Object.entries(r.values ?? {}))
      out.values[`${id}.${k}`] = v;
  }
  if (replayed.size) out.signals.push("replayed_device_data");
  out.signals = [...new Set(out.signals)];
  return out;
}

export async function testConnector(scope, id, saved, sample, record = true) {
  const c = { id, ...saved };
  try {
    const started = Date.now();
    const r = await runOne(scope, c, sample, { cache: false });
    if (record) await noteStatus(scope, id, true);
    return {
      ok: true,
      ms: Date.now() - started,
      signals: r?.signals ?? [],
      values: r?.values ?? {},
      skipped: !r,
    };
  } catch (e) {
    const error =
      e instanceof ConnectorError ? e.message : "Something went wrong";
    if (record) await noteStatus(scope, id, false, error);
    return { ok: false, error };
  }
}
