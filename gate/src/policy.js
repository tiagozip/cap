import { verifyWebBotAuth } from "capjs-core";
import { compileExpression, goRegex } from "./cel.js";
import { parseDuration } from "./duration.js";
import { createFeed } from "./feed.js";

const ACTIONS = ["ALLOW", "DENY", "CHALLENGE", "WEIGH"];

const parseIp = (ip) => {
  const text = String(ip ?? "")
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) {
    const parts = text.split(".").map(Number);
    if (parts.some((n) => n > 255)) return null;
    return { v: 4, n: parts.reduce((a, b) => (a << 8n) | BigInt(b), 0n) };
  }
  if (!text.includes(":")) return null;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(text);
  if (mapped) return parseIp(mapped[1]);
  const [head, tail = null] = text.split("::");
  if (tail?.includes("::")) return null;
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill = tail === null ? 0 : 8 - left.length - right.length;
  if (fill < 0) return null;
  const groups = [...left, ...Array(fill).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g)))
    return null;
  return {
    v: 6,
    n: groups.reduce((a, g) => (a << 16n) | BigInt(`0x${g}`), 0n),
  };
};

export const ipKey = (ip) => {
  const parsed = parseIp(ip);
  if (!parsed) return ip ? String(ip) : "";
  if (parsed.v === 4) return parsed.n.toString();
  return `${(parsed.n >> 64n).toString(16)}::/64`;
};

export const remember = (map, key, value, max) => {
  map.delete(key);
  if (map.size >= max) {
    let drop = Math.ceil(max / 10);
    for (const k of map.keys()) {
      map.delete(k);
      if (--drop <= 0) break;
    }
  }
  map.set(key, value);
};

export const parseCidr = (cidr) => {
  const [addr, bitsText] = String(cidr).trim().split("/");
  const ip = parseIp(addr);
  if (!ip) throw new Error(`invalid address "${cidr}"`);
  const size = ip.v === 4 ? 32 : 128;
  const bits = bitsText == null ? size : Number(bitsText);
  if (!Number.isInteger(bits) || bits < 0 || bits > size)
    throw new Error(`invalid prefix "${cidr}"`);
  const mask =
    bits === 0 ? 0n : ((1n << BigInt(bits)) - 1n) << BigInt(size - bits);
  return { v: ip.v, mask, net: ip.n & mask };
};

export const ipInRanges = (ip, ranges) => {
  const parsed = parseIp(ip);
  return Boolean(
    parsed &&
      ranges.some((r) => r.v === parsed.v && (parsed.n & r.mask) === r.net),
  );
};

const dnsCache = new Map();

const fcrdns = async (ip, pattern) => {
  if (!parseIp(ip)) return false;
  const key = `${ip}|${pattern}`;
  const hit = dnsCache.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = false;
  let timedOut = false;
  try {
    const dns = await import("node:dns/promises");
    const lookup = async () => {
      const names = await dns.reverse(ip);
      const re = pattern ? goRegex(pattern) : null;
      for (const name of names.slice(0, 4)) {
        if (re && !re.test(name)) continue;
        const forward = await dns.lookup(name, { all: true });
        if (forward.some((a) => parseIp(a.address)?.n === parseIp(ip).n))
          return true;
      }
      return false;
    };
    ok = await Promise.race([
      lookup(),
      new Promise((resolve) =>
        setTimeout(() => {
          timedOut = true;
          resolve(false);
        }, 1000),
      ),
    ]);
  } catch {}
  if (timedOut) return false;
  remember(
    dnsCache,
    key,
    { ok, until: Date.now() + (ok ? 6 * 36e5 : 36e5) },
    10_000,
  );
  return ok;
};

const functions = { verifyFCrDNS: fcrdns };

const parseRangeList = (text) => {
  const trimmed = text.trim();
  const items = /^[[{]/.test(trimmed)
    ? [JSON.parse(trimmed)].flat().flatMap((d) => d.prefixes ?? d)
    : trimmed
        .split("\n")
        .map((line) => line.replace(/#.*/, "").split(",")[0].trim());
  return items
    .map((p) => (typeof p === "string" ? p : (p.ipv4Prefix ?? p.ipv6Prefix)))
    .filter(Boolean)
    .map(parseCidr);
};

const rangesFrom = (url, { fetch: fetchFn = fetch, warn, cache }, started) => {
  const entry = cache.get(url) ?? {
    ranges: [],
    at: 0,
    tried: 0,
    pending: null,
  };
  cache.set(url, entry);
  const now = Date.now();
  if (now - entry.at > 864e5 && (!entry.pending || now - entry.tried > 15e3)) {
    entry.tried = now;
    entry.pending = fetchFn(url, { signal: AbortSignal.timeout(10_000) })
      .then((r) => {
        if (!r.ok) throw new Error(`status ${r.status}`);
        return r.text();
      })
      .then((text) => {
        entry.ranges = parseRangeList(text);
        entry.at = Date.now();
      })
      .catch((e) => {
        entry.at = Date.now() - 864e5 + 3e5;
        warn(`couldn't load ${url}: ${e.message}`);
      })
      .finally(() => {
        entry.pending = null;
      });
    started?.(entry.pending);
  }
  return entry.at ? entry.ranges : entry.pending.then(() => entry.ranges);
};

const whenReady = (value, next) =>
  value instanceof Promise ? value.then(next) : next(value);

const passes = (checks, r, from = 0) => {
  for (let i = from; i < checks.length; i++) {
    const ok = checks[i](r);
    if (ok instanceof Promise)
      return ok.then((v) => Boolean(v) && passes(checks, r, i + 1));
    if (!ok) return false;
  }
  return true;
};

const compileRule = (rule, options = {}) => {
  const action = String(rule.action ?? "").toUpperCase();
  if (!ACTIONS.includes(action))
    throw new Error(
      `rule "${rule.name}" has unsupported action "${rule.action}"`,
    );
  for (const key of ["geoip", "asns"])
    if (rule[key])
      throw new Error(
        `rule "${rule.name}" uses ${key}, which Cap Gate doesn't support`,
      );
  const lenient = action === "ALLOW" || Number(rule.weight?.adjust ?? 0) < 0;
  const onEveryPath = (match) => {
    const check = (r) =>
      whenReady(match(r), (matched) =>
        !r.plain || Boolean(matched) !== lenient ? matched : check(r.plain),
      );
    return check;
  };
  const checks = [];
  if (rule.user_agent_regex != null) {
    const re = goRegex(rule.user_agent_regex);
    checks.push((r) => re.test(r.userAgent));
  }
  if (rule.path_regex != null) {
    const re = goRegex(rule.path_regex);
    checks.push(onEveryPath((r) => re.test(r.path)));
  }
  if (rule.headers_regex) {
    const pairs = Object.entries(rule.headers_regex).map(([h, re]) => [
      h,
      goRegex(re),
    ]);
    checks.push((r) =>
      pairs.every(([h, re]) => r.headers.has(h) && re.test(r.headers.get(h))),
    );
  }
  if (rule.remote_addresses) {
    const ranges = rule.remote_addresses.map(parseCidr);
    checks.push((r) => ipInRanges(r.ip, ranges));
  }
  if (rule.remote_addresses_url) {
    const urls = [rule.remote_addresses_url].flat();
    const load = {
      fetch: options.fetch,
      warn: options.warn ?? (() => {}),
      cache: options.cache ?? new Map(),
    };
    for (const url of urls)
      Promise.resolve(rangesFrom(url, load)).catch(() => {});
    checks.push(async (r) => {
      for (const url of urls)
        if (ipInRanges(r.ip, await rangesFrom(url, load))) return true;
      return false;
    });
  }
  if (rule.web_bot_auth || rule.signed_agents) {
    const feed = options.feed;
    const own = [rule.web_bot_auth ?? []].flat().map((o) => {
      const url = new URL(o);
      if (url.protocol !== "https:")
        throw new Error(
          `rule "${rule.name}" has a non-https web_bot_auth origin`,
        );
      return url.origin;
    });
    const categories = rule.signed_agents && [rule.signed_agents].flat();
    const direct = new Set(own);
    const fetchKeys = feed.directoryFetch(direct, options.fetch);
    checks.push((r) => r.raw.has("signature-agent"));
    checks.push(async (r) => {
      const trusted = categories ? [...own, ...feed.origins(categories)] : own;
      const result = await verifyWebBotAuth(
        {
          method: r.method,
          url: r.url,
          headers: {
            get: (k) => (k.toLowerCase() === "host" ? r.host : r.raw.get(k)),
          },
        },
        { authority: r.host, trustedOrigins: trusted, fetch: fetchKeys },
      );
      return result.verified && trusted.includes(result.origin);
    });
  }
  if (rule.remote_addresses_feed) {
    const names = [rule.remote_addresses_feed].flat();
    const feed = options.feed;
    checks.push((r) =>
      names.some((n) =>
        ipInRanges(
          r.ip,
          feed.ranges(n, (list) =>
            list.flatMap((cidr) => {
              const [addr, bits] = String(cidr).split("/");
              if (
                bits !== undefined &&
                Number(bits) < (addr.includes(":") ? 19 : 8)
              )
                return [];
              try {
                return [parseCidr(cidr)];
              } catch {
                return [];
              }
            }),
          ),
        ),
      ),
    );
  }
  if (rule.expression) {
    const expr = compileExpression(rule.expression);
    checks.push(onEveryPath((r) => expr(r.env)));
  }
  if (!checks.length)
    throw new Error(`rule "${rule.name}" has nothing to match on`);
  if (rule.rate_limit) {
    const limit = Number(rule.rate_limit.requests);
    const window = parseDuration(rule.rate_limit.per, 6e4);
    if (!(limit > 0) || !(window > 0))
      throw new Error(`rule "${rule.name}" has an invalid rate_limit`);
    const total = Number(rule.rate_limit.total ?? 0);
    const counts = new Map();
    const all = { start: 0, n: 0 };
    checks.push((r) => {
      const now = Date.now();
      if (r.peek) {
        const entry = counts.get(ipKey(r.ip) || r.userAgent);
        const within = (c, max) => !c || now - c.start >= window || c.n <= max;
        return (!(total > 0) || within(all, total)) && within(entry, limit);
      }
      if (total > 0) {
        if (now - all.start >= window) {
          all.start = now;
          all.n = 0;
        }
        if (++all.n > total) return false;
      }
      const key = ipKey(r.ip) || r.userAgent;
      const entry = counts.get(key);
      if (!entry || now - entry.start >= window) {
        remember(counts, key, { start: now, n: 1 }, 100_000);
        return true;
      }
      return ++entry.n <= limit;
    });
  }
  return {
    name: rule.name ?? "unnamed",
    action,
    weight: Number(rule.weight?.adjust ?? 0),
    difficulty: rule.challenge?.difficulty,
    test: (r) => passes(checks, r),
  };
};

const compileThreshold = (t) => {
  const action = String(t.action ?? "").toUpperCase();
  if (!["ALLOW", "DENY", "CHALLENGE"].includes(action))
    throw new Error(
      `threshold "${t.name}" has unsupported action "${t.action}"`,
    );
  const expr = compileExpression(t.expression);
  return {
    name: t.name,
    action,
    difficulty: t.challenge?.difficulty,
    test: (weight) => expr({ weight }),
  };
};

const headerView = (headers) => ({
  has: (k) => headers.has(k),
  get: (k) => headers.get(k) ?? "",
});

export const pathSeparators = (path) =>
  path.replace(/%2f/gi, "/").replace(/%2e/gi, ".");

const plainPath = (path) =>
  path
    .replace(/%([0-9a-f]{2})/gi, (code, hex) => {
      const char = String.fromCharCode(Number.parseInt(hex, 16));
      return /[\w~-]/.test(char) ? char : code;
    })
    .replace(/;[^/]*/g, "")
    .replace(/\/{2,}/g, "/");

export const describeRequest = ({
  url,
  method,
  headers,
  ip,
  host,
  peek = false,
}) => {
  const u = new URL(url);
  const h = headerView(headers);
  const r = {
    method,
    url,
    raw: headers,
    path: u.pathname,
    userAgent: headers.get("user-agent") ?? "",
    ip,
    host: host ?? u.host,
    headers: h,
    peek,
  };
  r.env = {
    userAgent: r.userAgent,
    path: r.path,
    method,
    host: r.host,
    remoteAddress: ip ?? "",
    headers: h,
    query: Object.fromEntries(u.searchParams),
    functions,
  };
  const separated = pathSeparators(r.path);
  const path = plainPath(separated);
  if (separated !== r.path) {
    r.plain = { ...r, path: separated, env: { ...r.env, path: separated } };
  }
  if (path !== separated) {
    const last = r.plain ?? r;
    last.plain = { ...last, path, env: { ...r.env, path } };
  }
  return r;
};

export const buildPolicy = (
  doc,
  {
    warn = () => {},
    functions: overrides,
    fetch: fetchFn,
    feed = createFeed({ url: null }),
  } = {},
) => {
  const cache = new Map();
  const rules = [];
  for (const raw of doc.bots ?? []) {
    try {
      rules.push(compileRule(raw, { warn, fetch: fetchFn, cache, feed }));
    } catch (e) {
      warn(`skipping ${e.message}`);
    }
  }
  const thresholds = [];
  for (const raw of doc.thresholds ?? []) {
    try {
      thresholds.push(compileThreshold(raw));
    } catch (e) {
      warn(`skipping ${e.message}`);
    }
  }
  const statusCodes = {
    CHALLENGE: 200,
    DENY: 403,
    ...(doc.status_codes ?? {}),
  };

  const evaluate = async (request) => {
    if (overrides) {
      const active = { ...request.env.functions, ...overrides };
      for (let view = request; view; view = view.plain)
        view.env.functions = active;
    }
    let weight = 0;
    const weighed = [];
    for (const rule of rules) {
      let hit = false;
      try {
        const tested = rule.test(request);
        hit = tested instanceof Promise ? await tested : tested;
      } catch (e) {
        warn(`rule "${rule.name}" failed: ${e.message}`);
      }
      if (!hit) continue;
      if (rule.action === "WEIGH") {
        weight += rule.weight;
        weighed.push(rule.name);
        continue;
      }
      return {
        action: rule.action,
        rule: rule.name,
        weight,
        difficulty: rule.difficulty,
      };
    }
    for (const t of thresholds)
      if (await t.test(weight))
        return {
          action: t.action,
          rule: t.name,
          weight,
          difficulty: t.difficulty,
          weighed,
        };
    if (thresholds.length)
      return { action: "CHALLENGE", rule: "no-threshold", weight, weighed };
    return {
      action: weight > 0 ? "CHALLENGE" : "ALLOW",
      rule: weight > 0 ? weighed.join(",") : "default",
      weight,
      weighed,
    };
  };

  const refresh = (started) => {
    for (const url of cache.keys())
      rangesFrom(url, { warn, fetch: fetchFn, cache }, started);
  };

  return { evaluate, refresh, rules, thresholds, statusCodes };
};
