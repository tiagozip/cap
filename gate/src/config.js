import { readFileSync } from "node:fs";
import { parseDuration } from "./duration.js";

const bool = (v, fallback) => {
  if (v == null || v === "") return fallback;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
};

const list = (v) =>
  v
    ? String(v)
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
    : [];

const pick = (env, ...names) => {
  for (const n of names) if (env[n] != null && env[n] !== "") return env[n];
  return undefined;
};

export const configFromEnv = (env = process.env) => {
  const secretFile = env.CAP_GATE_SECRET_FILE;
  const secret =
    env.CAP_GATE_SECRET ??
    (secretFile ? readFileSync(secretFile, "utf8").trim() : undefined);
  const base = Number(env.CAP_DIFFICULTY) || 400_000;
  const byline = env.CAP_BYLINE;
  const capdEndpoint = env.CAP_ENDPOINT;
  let sites;
  if (env.CAP_SITES != null || env.CAP_SITES_FILE != null) {
    if (env.CAP_SITES != null && env.CAP_SITES_FILE != null)
      throw new Error("Set only one of CAP_SITES and CAP_SITES_FILE");
    const raw = env.CAP_SITES ?? readFileSync(env.CAP_SITES_FILE, "utf8");
    try {
      sites = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      throw new Error("CAP_SITES must contain valid JSON");
    }
  }
  const proxies = list(env.CAP_TRUSTED_PROXIES);
  const target = env.TARGET;
  const bind = pick(env, "BIND", "PORT") ?? ":8923";
  const css = env.CAP_SITE_CSS;
  const cookieDomain = env.COOKIE_DOMAIN || undefined;

  return {
    bind: bind.replace(/^unix:/, ""),
    bindNetwork: /^(unix:|\/)/.test(bind) ? "unix" : "tcp",
    socketMode: env.SOCKET_MODE ?? "0770",
    target: target == null ? "http://localhost:3923" : target.trim(),
    targetHost: env.TARGET_HOST || undefined,
    targetInsecure: bool(env.TARGET_INSECURE_SKIP_VERIFY, false),
    gate: {
      secret,
      policy: env.CAP_POLICY,
      feed: env.CAP_FEED_URL === "off" ? false : env.CAP_FEED_URL || undefined,
      prefix: env.CAP_PREFIX || undefined,
      basePrefix: env.BASE_PREFIX || undefined,
      publicUrl: env.PUBLIC_URL || undefined,
      redirectDomains: list(env.REDIRECT_DOMAINS),
      serveRobotsTxt: bool(env.SERVE_ROBOTS_TXT, false),
      realIpHeader: env.CUSTOM_REAL_IP_HEADER || undefined,
      trustedProxies: proxies.includes("none")
        ? []
        : proxies.includes("*")
          ? "*"
          : proxies.length
            ? proxies
            : undefined,
      difficulty: base,
      blockAutomatedBrowsers: bool(env.CAP_BLOCK_AUTOMATED_BROWSERS, false),
      blockAgents: env.CAP_BLOCK_AGENTS || undefined,
      allowVerifiedAgents: bool(env.CAP_ALLOW_VERIFIED_AGENTS, false),
      sha256Fallback: bool(env.CAP_SHA256_FALLBACK, false),
      maze: {
        enabled: bool(env.CAP_MAZE, false),
        path: env.CAP_MAZE_PATH || undefined,
        denied: bool(env.CAP_MAZE_DENIED, false),
        inject: bool(env.CAP_MAZE_INJECT, false),
        trapFor: env.CAP_MAZE_TRAP_FOR || undefined,
        delay: Number(env.CAP_MAZE_DELAY) || 0,
      },
      instrumentation: bool(env.CAP_INSTRUMENTATION, true) ? undefined : false,
      lang: env.CAP_LANG || undefined,
      byline:
        byline === undefined
          ? undefined
          : byline === "" || byline === "none"
            ? false
            : byline,
      capd:
        capdEndpoint || sites !== undefined
          ? {
              endpoint: capdEndpoint,
              secret: env.CAP_SECRET,
              ...(sites !== undefined && { sites }),
              events: bool(env.CAP_GATE_EVENTS, true),
            }
          : undefined,
      cookie: {
        name: env.CAP_COOKIE_NAME || undefined,
        domain: cookieDomain,
        ttl: parseDuration(env.COOKIE_EXPIRATION_TIME, undefined),
        secure:
          env.COOKIE_SECURE == null || env.COOKIE_SECURE === ""
            ? undefined
            : bool(env.COOKIE_SECURE),
        sameSite: env.COOKIE_SAME_SITE || undefined,
        partitioned: bool(env.COOKIE_PARTITIONED, false),
      },
      pass: {
        rate:
          env.CAP_PASS_RATE === undefined || env.CAP_PASS_RATE === ""
            ? undefined
            : Number(env.CAP_PASS_RATE),
        ips:
          env.CAP_PASS_IPS === undefined || env.CAP_PASS_IPS === ""
            ? undefined
            : Number(env.CAP_PASS_IPS),
      },
      site: {
        name: env.CAP_SITE_NAME || undefined,
        domain: env.CAP_SITE_DOMAIN || undefined,
        icon: env.CAP_SITE_ICON || undefined,
        accent: env.CAP_SITE_ACCENT || undefined,
        background: env.CAP_SITE_BACKGROUND || undefined,
        backgroundImage: env.CAP_SITE_BACKGROUND_IMAGE || undefined,
        css:
          css && /\.css$/i.test(css.trim()) && !css.includes("{")
            ? readFileSync(css.trim(), "utf8")
            : css || undefined,
      },
    },
    logLevel: (env.CAP_LOG_LEVEL || "info").toLowerCase(),
  };
};
