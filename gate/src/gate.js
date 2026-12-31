import { generateChallenge, validateChallenge } from "capjs-core";
import { assets as bundledAssets } from "./bundled.js";
import { parseDuration } from "./duration.js";
import { defaultPolicy, expandPolicy } from "./expand.js";
import { createFeed, FEED_URL } from "./feed.js";
import { mazeLink, mazePath, renderMaze } from "./maze.js";
import { pickLang, renderPage } from "./page.js";
import {
  buildPolicy,
  describeRequest,
  ipInRanges,
  ipKey,
  parseCidr,
  pathSeparators,
  remember,
} from "./policy.js";
import { createReporter, publicAddress } from "./report.js";
import { createSigner } from "./token.js";

const PRIVATE = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "100.64.0.0/10",
  "169.254.0.0/16",
  "::1/128",
  "fc00::/7",
  "fe80::/10",
].map(parseCidr);
const SECOND_LEVEL = /^(co|com|org|net|gov|ac|edu|ne|or|go|gob|nic)$/;

const ROBOTS = `User-agent: *
Disallow:

User-agent: GPTBot
User-agent: ClaudeBot
User-agent: CCBot
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: Bytespider
User-agent: meta-externalagent
User-agent: Amazonbot
User-agent: PerplexityBot
Disallow: /
`;

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const randomSecret = () =>
  base64url(crypto.getRandomValues(new Uint8Array(32)));

let decoded;

const loadAssets = () => {
  decoded ??= Promise.all(
    Object.entries(bundledAssets).map(async ([name, { type, data }]) => {
      const body = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
      return [name, { body, type, tag: `"${base64url(hash).slice(0, 16)}"` }];
    }),
  ).then(Object.fromEntries);
  return decoded;
};

const newRay = () =>
  [...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const rayOf = (request) => {
  const v = request.headers.get("x-cap-ray") ?? "";
  return /^[0-9a-f]{16}$/.test(v) ? v : "";
};

const text = (body, status, headers = {}) =>
  new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });

const cookieValue = (header, name) => {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name)
      return part.slice(i + 1).trim();
  }
  return null;
};

const matchDomain = (host, patterns) =>
  patterns.some((p) =>
    p.startsWith("*.")
      ? host.endsWith(p.slice(1)) || host === p.slice(2)
      : host === p,
  );

const registrable = (host) => {
  const labels = host.split(".");
  if (labels.length <= 2 || /^\d+$/.test(labels.at(-1))) return host;
  const take =
    labels.at(-1).length === 2 && SECOND_LEVEL.test(labels.at(-2)) ? 3 : 2;
  return labels.slice(-take).join(".");
};

const COUNTED_ALLOWS = new Set([
  "default",
  "site-icon",
  "favicon",
  "robots-txt",
  "sitemap",
  "well-known",
]);

const boundedText = async (request, max = 65_536) => {
  if (Number(request.headers.get("content-length")) > max)
    throw new Error("body too large");
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) {
      reader.cancel().catch(() => {});
      throw new Error("body too large");
    }
    text += decoder.decode(value, { stream: true });
  }
};

export const createGate = async (options = {}) => {
  const log = options.log ?? (() => {});
  if (options.secret && options.secret.length < 32)
    throw new Error(
      "CAP_GATE_SECRET has to be at least 32 characters. Generate one with: openssl rand -hex 32",
    );
  const secret = options.secret || randomSecret();
  if (!options.secret)
    log(
      "warn",
      "no secret set, so passes reset when the process restarts. Set CAP_GATE_SECRET to keep them.",
    );

  const base = (options.basePrefix ?? "").replace(/\/+$/, "");
  const prefix = `${base}${options.prefix ?? "/.cap/"}`.replace(/\/?$/, "/");
  const warn = (m) => log("warn", m);
  const inline =
    typeof options.policy === "string" && /\n|^\s*[{[]/.test(options.policy)
      ? (await import("yaml")).parse(options.policy)
      : null;
  const feed = createFeed({
    url: options.feed === undefined ? FEED_URL : options.feed || null,
    warn,
  });
  const policy = options.policy?.evaluate
    ? options.policy
    : inline
      ? buildPolicy(await expandPolicy(inline, { warn }), { warn, feed })
      : typeof options.policy === "string"
        ? await (await import("./load-policy.js")).loadPolicy(options.policy, {
            warn,
            feed,
          })
        : buildPolicy(
            await expandPolicy(options.policy ?? defaultPolicy, { warn }),
            { warn, feed },
          );
  const cookieName = options.cookie?.name ?? "cap-gate";
  const ttlMs = parseDuration(options.cookie?.ttl, 7 * 864e5);
  const sameSite = options.cookie?.sameSite ?? "Lax";
  const difficulty = options.difficulty ?? 400_000;
  const multi = options.capd?.sites !== undefined;
  const autoRedirect = multi && options.publicUrl === "auto";
  if (multi && options.publicUrl && !autoRedirect)
    throw new Error("Use PUBLIC_URL=auto for redirects on each CAP_SITES host");
  const publicUrl =
    !multi && options.publicUrl ? new URL(options.publicUrl) : null;
  const redirectDomains = (options.redirectDomains ?? []).map((d) =>
    d.toLowerCase(),
  );
  const trustedProxies =
    options.trustedProxies === "*"
      ? null
      : (options.trustedProxies ?? PRIVATE).map((r) =>
          typeof r === "string" ? parseCidr(r) : r,
        );
  const sites = new Map();
  if (multi) {
    const { endpoint, sites: entries } = options.capd;
    if (options.capd.secret || options.cookie?.domain)
      throw new Error(
        "Unset CAP_SECRET and COOKIE_DOMAIN when using CAP_SITES",
      );
    if (typeof endpoint !== "string" || !URL.canParse(endpoint))
      throw new Error("CAP_SITES needs a capd base URL in CAP_ENDPOINT");
    const url = new URL(endpoint);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      url.href.includes("?") ||
      url.href.includes("#")
    )
      throw new Error(
        "For CAP_SITES, CAP_ENDPOINT must be an HTTP(S) base URL without credentials, query or fragment",
      );
    if (
      !entries ||
      typeof entries !== "object" ||
      Array.isArray(entries) ||
      !Object.keys(entries).length
    )
      throw new Error("CAP_SITES must map hostnames to site keys and secrets");
    const baseUrl = url.href.replace(/\/?$/, "/");
    for (const [name, entry] of Object.entries(entries)) {
      const host = name.toLowerCase().replace(/\.$/, "");
      if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(host) || sites.has(host))
        throw new Error(
          "CAP_SITES requires unique, exact hostnames without ports",
        );
      if (
        typeof entry?.siteKey !== "string" ||
        !/^[a-zA-Z0-9_-]+$/.test(entry.siteKey) ||
        typeof entry.secret !== "string" ||
        !entry.secret.trim()
      )
        throw new Error("Each CAP_SITES host needs a siteKey and secret");
      sites.set(host, {
        endpoint: `${baseUrl}${entry.siteKey}/`,
        secret: entry.secret,
        signer: await createSigner(
          JSON.stringify([secret, host, baseUrl, entry.siteKey]),
        ),
      });
    }
  } else {
    sites.set("", {
      endpoint: options.capd?.endpoint?.replace(/\/?$/, "/"),
      secret: options.capd?.secret,
      signer: await createSigner(secret),
    });
  }
  const connection = (fwd) =>
    sites.get(
      multi ? fwd.host.split(":")[0].toLowerCase().replace(/\.$/, "") : "",
    );
  const reporters = [];
  for (const site of sites.values()) {
    if (!site.endpoint || options.capd.events === false) continue;
    site.reporter = createReporter({
      endpoint: site.endpoint,
      secret: site.secret,
      log,
      fetch: options.capd.fetch,
    });
    reporters.push(site.reporter);
  }
  const report = (request, fwd, ip, action, rule = "", reason = "", keep) =>
    connection(fwd).reporter?.record(
      {
        action,
        rule,
        reason,
        host: fwd.host,
        path: fwd.uri.split("?")[0],
        method: fwd.method,
        ip: ip ?? "",
        ua: request.headers.get("user-agent") ?? "",
        lang: (request.headers.get("accept-language") ?? "")
          .split(",")[0]
          .split(";")[0]
          .trim(),
      },
      keep,
    );
  const reportVerdict = (request, fwd, ip, verdict) =>
    report(
      request,
      fwd,
      ip,
      verdict.action.toLowerCase(),
      verdict.rule,
      verdict.passed ? "pass" : "",
      verdict.action !== "ALLOW" ||
        (!verdict.passed && !COUNTED_ALLOWS.has(verdict.rule)),
    );
  const blockAgents = ["identified", "all"].includes(options.blockAgents)
    ? options.blockAgents
    : null;
  const instrumentation =
    options.instrumentation === false && !blockAgents
      ? false
      : {
          obfuscationLevel: 2,
          blockAutomatedBrowsers: options.blockAutomatedBrowsers === true,
        };
  const behavior = blockAgents
    ? {
        blockAgents,
        requireInteraction: false,
        allowVerifiedAgents: options.allowVerifiedAgents === true,
      }
    : undefined;
  const sha256Fallback = options.sha256Fallback === true;
  const mazeOptions = options.maze?.enabled ? options.maze : null;
  const mazeBase = mazeOptions
    ? `/${String(mazeOptions.path ?? (await mazePath(secret))).replace(/^\/+|\/+$/g, "")}/`
    : null;
  const trapMs = parseDuration(mazeOptions?.trapFor, 24 * 36e5);
  const trapped = new Map();

  const trapKey = (ip, ua) =>
    `${ipKey(ip)} ${ua?.length ?? 0}:${ua?.slice(0, 160) ?? ""}`;
  const isTrapped = (ip, ua) => {
    const key = trapKey(ip, ua);
    const until = trapped.get(key);
    if (!until) return false;
    if (until > Date.now()) return true;
    trapped.delete(key);
    return false;
  };

  const mazeResponse = (path, ip, ua) => {
    if (ip && trapMs > 0) {
      const key = trapKey(ip, ua);
      if (!trapped.has(key)) log("info", `maze: trapped ${ip}`);
      remember(trapped, key, Date.now() + trapMs, 100_000);
    }
    const html = renderMaze(mazeBase, path);
    const headers = {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    };
    const delay = Number(mazeOptions.delay) || 0;
    if (!delay) return new Response(html, { headers });
    const bytes = new TextEncoder().encode(html);
    const size = Math.ceil(bytes.length / 8);
    let i = 0;
    return new Response(
      new ReadableStream({
        async pull(controller) {
          if (i >= bytes.length) return controller.close();
          if (i) await new Promise((r) => setTimeout(r, delay));
          controller.enqueue(bytes.slice(i, i + size));
          i += size;
        },
      }),
      { headers },
    );
  };
  const nonces = new Map();

  const consumeNonce = async (sig, ttl) => {
    const now = Date.now();
    for (const [k, until] of nonces) {
      if (until > now && nonces.size < 1_000_000) break;
      nonces.delete(k);
    }
    if ((nonces.get(sig) ?? 0) > now) return false;
    nonces.set(sig, now + ttl);
    return true;
  };

  const pressure = () =>
    nonces.size < 100_000 ? 0 : Math.min(4, Math.floor(nonces.size / 100_000));

  const trustsHeaders = (socketIp) =>
    trustedProxies === null ||
    (socketIp ? ipInRanges(socketIp, trustedProxies) : !!options.realIpHeader);

  const clientIp = (request, socketIp) => {
    const h = request.headers;
    const custom = options.realIpHeader && h.get(options.realIpHeader);
    if (!socketIp && trustedProxies !== null) return custom || "";
    if (!trustsHeaders(socketIp)) return socketIp;
    if (options.realIpHeader) return custom || socketIp || "";
    if (h.get("x-real-ip")) return h.get("x-real-ip");
    const hops = (h.get("x-forwarded-for") ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    while (
      hops.length > 1 &&
      trustedProxies !== null &&
      ipInRanges(hops.at(-1), trustedProxies)
    )
      hops.pop();
    return hops.at(-1) || socketIp || "";
  };

  const METHOD = /^[\w!#$%&'*+.^`|~-]+$/;
  const ambiguous = (path) => {
    if (
      /%(?:5c|3b|25(?:25)*(?:2f|2e|5c|3b))|\\|\/\.{1,2};|\/\/(?:.*\/)?\.\.(?:\/|$)/i.test(
        path,
      )
    )
      return true;
    if (!/%2[ef]/i.test(path)) return false;
    const decoded = pathSeparators(path);
    return decoded.startsWith("//") || /\/\.{1,2}(?:[;/]|$)/.test(decoded);
  };
  const HOST =
    /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*\.?|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

  const forwarded = (request, socketIp, { authRequest = false } = {}) => {
    const url = new URL(request.url);
    const h = request.headers;
    const trusted = trustsHeaders(socketIp);
    const authHeaders = trusted && authRequest;
    const sentProto =
      trusted && h.get("x-forwarded-proto")?.split(",")[0].trim();
    const proto = /^(https?|wss?)$/i.test(sentProto)
      ? sentProto
      : url.protocol.slice(0, -1);
    const claimed =
      (trusted && h.get("x-forwarded-host")?.split(",")[0].trim()) ||
      h.get("host") ||
      url.host;
    const host =
      HOST.test(claimed) && URL.canParse(`${proto}://${claimed}`)
        ? claimed
        : multi
          ? ""
          : url.host;
    const rawUri =
      (authHeaders && (h.get("x-forwarded-uri") || h.get("x-original-uri"))) ||
      `${url.pathname}${url.search}`;
    const uri = rawUri.startsWith("/") ? rawUri : `/${rawUri}`;
    const method =
      (authHeaders && h.get("x-forwarded-method")) || request.method;
    return { proto, host, uri, method, url: `${proto}://${host}${uri}` };
  };

  const realHost = multi
    ? null
    : (publicUrl?.host ?? redirectDomains.find((d) => !d.includes("*")));
  const iconPaths = new Set();
  let iconCache = null;
  let iconFetch = null;

  const iconFor = async (origin) => {
    const resolve = (icon) => new URL(icon, `${origin}/`).href;
    if (!options.homepage || !realHost) return resolve("/favicon.ico");
    if (iconCache) return resolve(iconCache);
    iconFetch ??= findIcon().finally(() => {
      iconFetch = null;
    });
    return resolve(await iconFetch);
  };

  const findIcon = async () => {
    const origin = `https://${realHost}`;
    let icon = "/favicon.ico";
    try {
      const html = await options.homepage(realHost);
      let best = 0;
      for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
        const attr = (name) =>
          new RegExp(
            `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
            "i",
          )
            .exec(tag)
            ?.slice(1)
            .find((v) => v != null) ?? "";
        const rel = attr("rel").toLowerCase().split(/\s+/);
        const href = attr("href");
        if (
          !href ||
          !rel.some((r) => r === "icon" || r.startsWith("apple-touch-icon"))
        )
          continue;
        const size =
          /any/i.test(attr("sizes")) || /\.svg(\?|$)/i.test(href)
            ? 1000
            : Math.max(
                rel.some((r) => r.startsWith("apple-touch-icon")) ? 180 : 16,
                ...attr("sizes")
                  .split(/\s+/)
                  .map((s) => Number.parseInt(s, 10) || 0),
              );
        if (size > best) {
          best = size;
          const u = new URL(href, `${origin}/`);
          icon = u.origin === origin ? `${u.pathname}${u.search}` : u.href;
        }
      }
    } catch {}
    if (icon.startsWith("/") && iconPaths.size < 100)
      iconPaths.add(icon.split("?")[0]);
    iconCache = icon;
    return icon;
  };

  const siteFor = async (origin) => {
    const host = new URL(origin).hostname;
    const s = options.site ?? {};
    return {
      name: s.name ?? host.replace(/^www\./, ""),
      domain: s.domain ?? host,
      icon: s.icon ?? (await iconFor(origin)),
      accent: s.accent,
      background: s.background,
      backgroundImage: s.backgroundImage,
      css: s.css,
    };
  };

  const passCookie = async (request, fwd) => {
    const value = await connection(fwd).signer.issue({
      ttlMs,
      userAgent: request.headers.get("user-agent"),
    });
    const host = fwd.host.split(":")[0];
    const domain =
      options.cookie?.domain === "auto"
        ? registrable(host)
        : (options.cookie?.domain ?? null);
    const secure = options.cookie?.secure ?? fwd.proto === "https";
    return [
      `${cookieName}=${value}`,
      "Path=/",
      `Max-Age=${Math.floor(ttlMs / 1000)}`,
      "HttpOnly",
      `SameSite=${sameSite === "None" && !secure ? "Lax" : sameSite}`,
      secure ? "Secure" : "",
      domain ? `Domain=${domain}` : "",
      options.cookie?.partitioned && secure ? "Partitioned" : "",
    ]
      .filter(Boolean)
      .join("; ");
  };

  const hasPass = async (request, fwd) => {
    const value = cookieValue(request.headers.get("cookie"), cookieName);
    const ok = await connection(fwd).signer.check(value, {
      userAgent: request.headers.get("user-agent"),
    });
    return ok ? value.split(".")[1] : null;
  };

  const passRate = Number(options.pass?.rate ?? 600);
  const passIps = Number(options.pass?.ips ?? 8);
  const usage = new Map();
  const usePass = (key, ip, count) => {
    const now = Date.now();
    let entry = usage.get(key);
    if (!entry) {
      entry = { start: now, n: 0, ipStart: now, ips: new Set() };
      remember(usage, key, entry, 200_000);
    }
    if (now - entry.start >= 6e4) {
      entry.start = now;
      entry.n = 0;
      remember(usage, key, entry, 200_000);
    }
    if (now - entry.ipStart >= 6e5) {
      entry.ipStart = now;
      entry.ips.clear();
    }
    if (count) {
      entry.n++;
      if (ip && entry.ips.size <= passIps) entry.ips.add(ipKey(ip));
    }
    return (
      (passRate > 0 && entry.n > passRate) ||
      (passIps > 0 && entry.ips.size > passIps)
    );
  };

  const safeRedirect = (target, fwd) => {
    if (!target) return "/";
    let u;
    try {
      u = new URL(target, `${fwd.proto}://${fwd.host}`);
    } catch {
      return "/";
    }
    if (!/^https?:$/.test(u.protocol)) return "/";
    const host = u.hostname.toLowerCase();
    const own = host === fwd.host.split(":")[0].toLowerCase();
    if (
      own ||
      (!multi && redirectDomains.length && matchDomain(host, redirectDomains))
    )
      return u.href;
    return "/";
  };

  const mint = (level, fallback = false) => {
    const n = Math.max(Number(level) || 2, 2) + pressure();
    const scale = Number.isFinite(n) && n > 2 ? 2 ** Math.min(n - 2, 6) : 1;
    const work = fallback ? "sha256-pow" : "hashwx";
    return generateChallenge(secret, {
      format: 2,
      protocols: instrumentation ? [work, "instrumentation"] : [work],
      instrumentation: instrumentation && {
        ...instrumentation,
        ...(fallback && { noWasm: true }),
      },
      behavior,
      hashwxDifficulty: Math.round(difficulty * scale),
      ...(fallback && {
        challengeCount: 32,
        challengeDifficulty: scale > 4 ? 5 : 4,
      }),
    });
  };

  const challengePage = async (
    request,
    fwd,
    redir,
    status,
    { preview = false, level, denied = false } = {},
  ) => {
    const { endpoint } = connection(fwd);
    const nonce = randomSecret();
    const ray = newRay();
    log(
      "debug",
      `${denied ? "deny" : "challenge"} page ray=${ray} ${fwd.method} ${fwd.uri}`,
    );
    const page = renderPage({
      site: await siteFor(new URL(redir, `${fwd.proto}://${fwd.host}`).origin),
      prefix,
      api: endpoint || `${prefix}api/`,
      redir,
      lang:
        options.lang ?? pickLang(request.headers.get("accept-language") ?? ""),
      nonce,
      byline: options.byline,
      redeem: endpoint ? `${prefix}pass` : null,
      preview,
      ray,
      denied,
      fallback: sha256Fallback,
      challenge:
        endpoint || denied || request.method === "HEAD"
          ? null
          : await mint(level),
    });
    return new Response(request.method === "HEAD" ? null : page, {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "same-origin",
        "content-security-policy": `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' blob:; style-src 'self' 'nonce-${nonce}' 'unsafe-inline'; img-src * data: blob:; connect-src 'self' ${endpoint ? new URL(endpoint).origin : ""} data: blob:; worker-src 'self' blob:; frame-src 'self' blob: data:; child-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
        "x-cap-gate-action": denied ? "DENY" : "CHALLENGE",
        "x-cap-ray": ray,
      },
    });
  };

  const wantsPage = (request) => {
    if (!["GET", "HEAD"].includes(request.method)) return false;
    const dest = request.headers.get("sec-fetch-dest");
    if (dest) return dest === "document" || dest === "iframe";
    const accept = request.headers.get("accept") ?? "";
    return !accept || accept.includes("text/html") || accept.includes("*/*");
  };

  const decide = async (request, fwd, ip) => {
    const verdict = await policy.evaluate(
      describeRequest({
        url: `${fwd.proto}://${fwd.host}${fwd.uri}`,
        method: fwd.method,
        headers: request.headers,
        ip,
        host: fwd.host,
      }),
    );
    if (verdict.action !== "CHALLENGE") return verdict;
    if (fwd.method === "GET" && iconPaths.has(fwd.uri.split("?")[0]))
      return { action: "ALLOW", rule: "site-icon" };
    const pass = await hasPass(request, fwd);
    if (!pass) return verdict;
    if (usePass(pass, ip, true)) {
      log("info", `pass over budget, challenging again ip=${ip}`);
      return { ...verdict, rule: "pass-budget" };
    }
    return { ...verdict, action: "ALLOW", passed: true };
  };

  const assets = async (name, request) => {
    const files = await loadAssets();
    const file = Object.hasOwn(files, name) ? files[name] : null;
    if (!file) return text("Not found", 404);
    if (request.headers.get("if-none-match") === file.tag)
      return new Response(null, { status: 304, headers: { etag: file.tag } });
    return new Response(file.body, {
      headers: {
        "content-type": file.type,
        "cache-control": "public, max-age=86400",
        etag: file.tag,
      },
    });
  };

  const api = async (route, request, fwd, ip) => {
    if (request.method !== "POST")
      return text("Method not allowed", 405, { allow: "POST" });
    if (route === "challenge") {
      const verdict = await policy.evaluate(
        describeRequest({
          url: `${fwd.proto}://${fwd.host}/`,
          method: "GET",
          headers: request.headers,
          ip,
          host: fwd.host,
        }),
      );
      if (verdict.action === "DENY") return text("Forbidden", 403);
      const query = new URL(request.url).searchParams;
      const fallback =
        sha256Fallback &&
        (query.get("fallback") === "sha256" || query.get("wasm") === "0");
      return Response.json(await mint(verdict.difficulty, fallback), {
        headers: { "cache-control": "no-store" },
      });
    }
    if (route === "redeem") {
      let body;
      try {
        body = JSON.parse(await boundedText(request));
      } catch {
        return Response.json(
          { success: false, reason: "bad_request" },
          { status: 400 },
        );
      }
      const result = await validateChallenge(secret, body, {
        consumeNonce,
        ...(behavior && {
          request: {
            method: request.method,
            url: `${fwd.proto}://${fwd.host}${prefix}api/redeem`,
            headers: request.headers,
          },
          verifyWebBotAuth: behavior.allowVerifiedAgents,
        }),
      });
      const ray = rayOf(request);
      if (!result.success) {
        log(
          "info",
          `redeem failed: ${result.reason} ip=${ip}${ray ? ` ray=${ray}` : ""}`,
        );
        return Response.json(
          { success: false, reason: result.reason },
          { status: 403 },
        );
      }
      return Response.json(
        { success: true, token: result.token, expires: result.expires },
        {
          headers: {
            "set-cookie": await passCookie(request, fwd),
            "cache-control": "no-store",
          },
        },
      );
    }
    return text("Not found", 404);
  };

  const pass = async (request, fwd) => {
    const capd = connection(fwd);
    if (!capd.endpoint || request.method !== "POST")
      return text("Not found", 404);
    let token;
    try {
      ({ token } = JSON.parse(await boundedText(request)));
    } catch {}
    if (typeof token !== "string")
      return Response.json({ success: false }, { status: 400 });
    const r = await (options.capd.fetch ?? fetch)(
      `${capd.endpoint}siteverify`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret: capd.secret, response: token }),
        signal: AbortSignal.timeout(options.capd.timeoutMs ?? 10_000),
      },
    ).catch((e) => ({ failed: e.message }));
    if (r.failed || r.status >= 500) {
      if (Date.now() - (capd.warnedAt ?? 0) > 60_000) {
        capd.warnedAt = Date.now();
        const address = publicAddress(capd.endpoint);
        warn(
          `capd at ${address} didn't check a visitor's token: ${r.failed?.replaceAll(capd.endpoint, address) ?? `it answered ${r.status}`}`,
        );
      }
      return Response.json({ success: false }, { status: 503 });
    }
    const { success } = await r.json().catch(() => ({}));
    if (success !== true)
      return Response.json({ success: false }, { status: 403 });
    return Response.json(
      { success: true },
      {
        headers: {
          "set-cookie": await passCookie(request, fwd),
          "cache-control": "no-store",
        },
      },
    );
  };

  const landing = async (request, fwd, ip) => {
    const url = new URL(request.url);
    const raw = url.search.match(/[?&]redir=(.*)$/)?.[1];
    const redir = safeRedirect(
      raw?.includes("?") ? raw : url.searchParams.get("redir"),
      fwd,
    );
    const pass = await hasPass(request, fwd);
    if (pass && !usePass(pass, null, false))
      return new Response(null, {
        status: 302,
        headers: { location: redir, "cache-control": "no-store" },
      });
    const target = new URL(redir, `${fwd.proto}://${fwd.host}`);
    const { difficulty: level } = await policy.evaluate(
      describeRequest({
        url: target.href,
        method: "GET",
        headers: request.headers,
        ip,
        host: target.host,
        peek: true,
      }),
    );
    return challengePage(request, fwd, redir, policy.statusCodes.CHALLENGE, {
      level,
    });
  };

  const check = async (request, { ip: socketIp } = {}) => {
    const fwd = forwarded(request, socketIp, { authRequest: true });
    if (!connection(fwd)) return text("Unknown host", 421);
    if (ambiguous(fwd.uri.split("?")[0]) || !METHOD.test(fwd.method))
      return text("Bad request", 400);
    const ip = clientIp(request, socketIp);
    if (request.headers.get("x-cap-inline") === "1") {
      const headers = new Headers(request.headers);
      headers.delete("x-cap-inline");
      const uri = fwd.uri.startsWith(`${prefix}check`) ? "/" : fwd.uri;
      const inner = new Request(`${fwd.proto}://${fwd.host}${uri}`, {
        method: ["CONNECT", "TRACE", "TRACK"].includes(fwd.method.toUpperCase())
          ? "GET"
          : fwd.method,
        headers,
      });
      const answer = await handle(inner, { ip: socketIp });
      if (!answer) return text("OK", 200, { "x-cap-gate-action": "ALLOW" });
      if (answer.status >= 300) return answer;
      const out = new Headers(answer.headers);
      out.set("x-cap-gate-status", String(answer.status));
      return new Response(answer.body, { status: 401, headers: out });
    }
    const verdict = await decide(request, fwd, ip);
    log(
      "debug",
      `${verdict.action} ${fwd.method} ${fwd.uri} rule=${verdict.rule}`,
    );
    reportVerdict(request, fwd, ip, verdict);
    const headers = {
      "x-cap-gate-action": verdict.action,
      "x-cap-gate-rule": verdict.rule,
      "cache-control": "no-store",
    };
    if (verdict.action === "ALLOW") return text("OK", 200, headers);
    if (verdict.action === "DENY") return text("Forbidden", 403, headers);
    if (!publicUrl && !autoRedirect) return text("Unauthorized", 401, headers);
    if (!["http", "https"].includes(fwd.proto))
      return text("Bad request", 400, headers);
    const host = fwd.host.split(":")[0].toLowerCase();
    if (redirectDomains.length && !matchDomain(host, redirectDomains))
      return text("Bad request", 400, headers);
    const location = new URL(
      `${prefix}?redir=${encodeURIComponent(fwd.url)}`,
      publicUrl ?? fwd.url,
    ).href;
    return new Response(null, {
      status: 307,
      headers: { ...headers, location },
    });
  };

  const handle = async (request, { ip: socketIp } = {}) => {
    const url = new URL(request.url);
    const path = url.pathname;
    if (ambiguous(path)) return text("Bad request", 400);
    if (path === `${prefix}healthz`) return text("OK", 200);
    const fwd = forwarded(request, socketIp);
    if (!connection(fwd)) return text("Unknown host", 421);
    const ip = clientIp(request, socketIp);

    if (path === `${prefix}check`) return check(request, { ip: socketIp });
    if (path.startsWith(`${prefix}check/`)) {
      const headers = new Headers(request.headers);
      headers.delete("x-original-uri");
      headers.set(
        "x-forwarded-uri",
        `/${path.slice(prefix.length + 6)}${url.search}`,
      );
      const answer = await check(
        new Request(request.url, { method: "GET", headers }),
        { ip: socketIp },
      );
      if (
        answer.status === 200 &&
        answer.headers.get("x-cap-gate-action") !== "ALLOW"
      )
        return new Response(answer.body, {
          status: 401,
          headers: answer.headers,
        });
      return answer;
    }
    if (path.startsWith(prefix)) {
      const rest = path.slice(prefix.length);
      if (rest === "") return landing(request, fwd, ip);
      if (rest.startsWith("api/"))
        return connection(fwd).endpoint
          ? text("Not found", 404)
          : api(rest.slice(4), request, fwd, ip);
      if (rest === "pass") return pass(request, fwd);
      if (rest === "preview")
        return challengePage(request, fwd, "/", 200, { preview: true });
      return assets(rest, request);
    }
    if (
      options.serveRobotsTxt &&
      (path === "/robots.txt" || path === "/.well-known/robots.txt")
    )
      return text(
        mazeBase
          ? ROBOTS.replace("Disallow:\n", `Disallow: ${mazeBase}\n`)
          : ROBOTS,
        200,
        { "cache-control": "public, max-age=3600" },
      );
    const browser = request.headers.has("sec-fetch-mode");
    if (mazeBase && path.startsWith(mazeBase)) {
      const verdict = await policy.evaluate(
        describeRequest({
          url: `${fwd.proto}://${fwd.host}${fwd.uri}`,
          method: fwd.method,
          headers: request.headers,
          ip,
          host: fwd.host,
        }),
      );
      if (verdict.action === "ALLOW" && verdict.rule !== "default")
        return text("Not found", 404);
      report(request, fwd, ip, "maze", verdict.rule, "maze-link");
      return mazeResponse(
        `${path}${url.search}`,
        browser ? null : ip,
        request.headers.get("user-agent"),
      );
    }
    if (
      mazeBase &&
      ip &&
      !browser &&
      isTrapped(ip, request.headers.get("user-agent")) &&
      !(await hasPass(request, fwd))
    ) {
      const get = ["GET", "HEAD"].includes(fwd.method);
      report(request, fwd, ip, get ? "maze" : "deny", "", "trapped");
      return get
        ? mazeResponse(`${path}${url.search}`, null)
        : text("This request was blocked.", 403, {
            "x-cap-gate-action": "DENY",
          });
    }

    const verdict = await decide(request, fwd, ip);
    log(
      "debug",
      `${verdict.action} ${fwd.method} ${fwd.uri} rule=${verdict.rule}`,
    );
    const toMaze =
      verdict.action === "DENY" &&
      mazeOptions?.denied &&
      ["GET", "HEAD"].includes(fwd.method);
    if (toMaze) report(request, fwd, ip, "maze", verdict.rule, "denied");
    else reportVerdict(request, fwd, ip, verdict);
    if (verdict.action === "ALLOW") return null;
    if (toMaze) return mazeResponse(`${path}${url.search}`, null);
    if (verdict.action === "DENY")
      return wantsPage(request)
        ? challengePage(request, fwd, "/", policy.statusCodes.DENY, {
            denied: true,
          })
        : text("This request was blocked.", policy.statusCodes.DENY, {
            "x-cap-gate-action": "DENY",
          });
    if (wantsPage(request))
      return challengePage(
        request,
        fwd,
        `/${url.pathname.replace(/^\/+/, "")}${url.search}`,
        policy.statusCodes.CHALLENGE,
        { level: verdict.difficulty },
      );
    return text(
      "Verification required. Open this page in a browser to continue.",
      401,
      { "x-cap-gate-action": "CHALLENGE" },
    );
  };

  const owns = (path) => path.startsWith(prefix);

  return {
    handle,
    check,
    owns,
    ambiguous,
    clientIp,
    forwarded,
    prefix,
    policy,
    maze: mazeBase && { base: mazeBase, link: mazeLink(mazeBase) },
    refresh: (waitUntil) => {
      const loading = feed.refresh();
      if (loading) waitUntil(loading);
      policy.refresh?.(waitUntil);
    },
    report: reporters.length
      ? {
          flush: () => Promise.all(reporters.map((r) => r.flush())),
          due: () => reporters.some((r) => r.due()),
        }
      : null,
  };
};
