import { randomBytes } from "node:crypto";
import path from "node:path";
import { Elysia } from "elysia";
import { eventMapOrigins } from "./server-settings.js";

const PUBLIC_ROOT = path.resolve("./public");

const UNAUTHED_ALLOWLIST = new Set([
  "logo-small.webp",
  "assets/countries-110m.json",
  "review-worker.mjs",
]);

const PUBLIC_ENTRIES = ["login.html", "share.html"];

const KEY_PAGES = {
  activity: "activity/Activity",
  overview: "activity/Activity",
  events: "events/Events",
  bots: "bots/Bots",
  gate: "gate/Gate",
  accounts: "accounts/Accounts",
  users: "accounts/Directory",
  devices: "accounts/Directory",
  ips: "accounts/Directory",
  networks: "accounts/Groups",
  countries: "accounts/Groups",
  browsers: "accounts/Groups",
  systems: "accounts/Groups",
  domains: "accounts/Groups",
  endings: "accounts/Groups",
  clusters: "accounts/Clusters",
  review: "accounts/Review",
  signals: "config/AccountSettings",
  metrics: "config/AccountSettings",
  "account-settings": "config/AccountSettings",
  lists: "accounts/ListsIndex",
  protection: "protection/Protection",
  rules: "protection/Protection",
  detection: "protection/Protection",
  configuration: "config/Configuration",
  integration: "config/Configuration",
  project: "config/Configuration",
  audit: "audit/Audit",
};

const DETAIL_PAGES = {
  users: "accounts/UserProfile",
  devices: "accounts/DeviceProfile",
  ips: "accounts/IpProfile",
  signals: "accounts/SignalDetail",
  lists: "accounts/ListDetail",
  clusters: "accounts/ClusterDetail",
  review: "accounts/AgentRun",
};

const viewAt = (pathname) => {
  const [view, siteKey, tab = "activity", id] = pathname
    .split("/")
    .filter(Boolean);
  if (!view) return KEY_PAGES.activity;
  if (view === "settings") return "settings/Settings";
  if (view === "oauth") return "api/Consent";
  if (view !== "keys" || !siteKey) return null;
  if (tab === "review" && id === "agent") return "accounts/AgentRuns";
  const pages = id ? DETAIL_PAGES : KEY_PAGES;
  return Object.hasOwn(pages, tab) ? pages[tab] : null;
};

let dist = { stamp: -1, chunks: {}, files: new Set(), links: new Map() };

const readDist = async () => {
  const manifest = Bun.file(path.join(PUBLIC_ROOT, "dist/.vite/manifest.json"));
  if (!(await manifest.exists())) return dist;
  const stamp = manifest.lastModified;
  if (dist.stamp === stamp) return dist;
  const chunks = await manifest.json();
  const files = new Set();
  const visit = (key) => {
    const chunk = chunks[key];
    if (!chunk || files.has(`dist/${chunk.file}`)) return;
    files.add(`dist/${chunk.file}`);
    for (const ref of [...(chunk.css ?? []), ...(chunk.assets ?? [])])
      files.add(`dist/${ref}`);
    for (const dep of [
      ...(chunk.imports ?? []),
      ...(chunk.dynamicImports ?? []),
    ])
      visit(dep);
  };
  for (const entry of PUBLIC_ENTRIES) visit(entry);
  for (const ref of [...files].filter((f) => f.endsWith(".css"))) {
    const css = await Bun.file(path.join(PUBLIC_ROOT, ref)).text();
    for (const [, asset] of css.matchAll(/url\(["']?\.\/([\w.@-]+)["']?\)/g))
      files.add(`dist/assets/${asset}`);
  }
  dist = { stamp, chunks, files, links: new Map() };
  return dist;
};

const importedBy = (chunks, key, seen = new Set()) => {
  if (!chunks[key] || seen.has(key)) return seen;
  seen.add(key);
  for (const dep of chunks[key].imports ?? []) importedBy(chunks, dep, seen);
  return seen;
};

const codeLinks = async (pathname) => {
  const view = viewAt(pathname);
  if (!view) return "";
  const { chunks, links } = await readDist();
  if (links.has(view)) return links.get(view);
  const shell = importedBy(chunks, "index.html");
  const shellCss = new Set([...shell].flatMap((key) => chunks[key].css ?? []));
  const own = [...importedBy(chunks, `src/views/${view}.svelte`)].filter(
    (key) => !shell.has(key),
  );
  const css = new Set(own.flatMap((key) => chunks[key].css ?? []));
  const made = [
    ...[...css]
      .filter((file) => !shellCss.has(file))
      .map(
        (file) =>
          `<link rel="preload" as="style" href="./public/dist/${file}">`,
      ),
    ...own.map(
      (key) =>
        `<link rel="modulepreload" crossorigin href="./public/dist/${chunks[key].file}">`,
    ),
  ].join("");
  links.set(view, made);
  return made;
};

const resolveSafePath = (rel) => {
  if (!rel || rel.includes("\0") || rel.includes("..")) return null;
  const resolved = path.resolve(PUBLIC_ROOT, rel);
  if (resolved !== PUBLIC_ROOT && !resolved.startsWith(PUBLIC_ROOT + path.sep))
    return null;
  return resolved;
};

const pages = new Map();

const WIDGET_CDN = "https://cdn.jsdelivr.net/npm/@cap.js/";
const PAKO = "https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako_inflate.min.js";

const pagePolicy = (nonce) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'unsafe-eval' 'wasm-unsafe-eval' ${WIDGET_CDN} ${PAKO}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' https: http://localhost:* http://127.0.0.1:*",
    "font-src 'self' data:",
    `connect-src 'self' ${WIDGET_CDN} ${eventMapOrigins()}`.trim(),
    "worker-src 'self' blob:",
    "frame-src https: http://localhost:* http://127.0.0.1:*",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

export const servePage = async (
  name,
  set,
  page,
  base,
  nonce = randomBytes(16).toString("base64"),
  pathname = undefined,
) => {
  set.headers["content-type"] = "text/html; charset=utf-8";
  set.headers["cache-control"] = "no-cache";
  set.headers["x-content-type-options"] = "nosniff";
  set.headers["x-frame-options"] = "DENY";
  set.headers["referrer-policy"] = "same-origin";
  const built = Bun.file(path.join(PUBLIC_ROOT, "dist", name));
  if (!(await built.exists()))
    return "The dashboard isn't built yet. Run bun run build in the capd folder, then reload.";
  const key = `dist:${name}:${built.lastModified}`;
  if (!pages.has(key)) {
    for (const old of pages.keys())
      if (old.startsWith(`dist:${name}:`)) pages.delete(old);
    pages.set(
      key,
      (await built.text()).replaceAll('"./assets/', '"./public/dist/assets/'),
    );
  }
  const links = pathname ? await codeLinks(pathname) : "";
  set.headers["content-security-policy"] = pagePolicy(nonce);
  return pages
    .get(key)
    .replaceAll("<script", `<script nonce="${nonce}"`)
    .replace(
      "<head>",
      `<head>${base ? `<base href="${base}">` : ""}<script nonce="${nonce}">window.CAP_SCRIPT_NONCE=${JSON.stringify(nonce)}${page ? `;window.CAP_PAGE=${JSON.stringify(page).replaceAll("<", "\\u003c")}` : ""}</script>${page?.preload ? `<link rel="preload" as="image" href="${page.preload}" fetchpriority="high">` : ""}`,
    )
    .replace("</head>", `${links}</head>`);
};

const ENCODINGS = [
  ["br", "br"],
  ["gzip", "gz"],
];

const smallest = async (file, accepts) => {
  for (const [encoding, ext] of ENCODINGS) {
    if (!accepts.includes(encoding)) continue;
    const packed = Bun.file(`${file}.${ext}`);
    if (await packed.exists()) return { encoding, packed };
  }
  return null;
};

const TEXT = /\.(json|svg)$/;
const WORTH_IT = 1400;
const zipped = new Map();

const zip = async (rel, file) => {
  const stamp = file.lastModified;
  const kept = zipped.get(rel);
  if (kept?.stamp === stamp) return kept.bytes;
  const bytes = Bun.gzipSync(await file.bytes());
  zipped.set(rel, { stamp, bytes });
  return bytes;
};

export const publicStatic = new Elysia().get(
  "/public/*",
  async ({ cookie, set, request }) => {
    const rawPath = new URL(request.url).pathname.replace(/^\/public\/?/, "");
    let rel;
    try {
      rel = decodeURIComponent(rawPath);
    } catch {
      set.status = 400;
      return { success: false, error: "Bad request" };
    }

    const resolved = resolveSafePath(rel);
    if (!resolved) {
      set.status = 404;
      return { success: false, error: "Not found" };
    }

    const authed = cookie.cap_authed?.value === "yes";
    const hashed = rel.startsWith("dist/assets/");
    const unhashed =
      UNAUTHED_ALLOWLIST.has(rel) || rel.startsWith("assets/flags/");
    if (!unhashed && !dist.files.has(rel) && (!authed || dist.stamp === -1))
      await readDist();
    const publicBuild = dist.files.has(rel);
    const allowUnauthed = publicBuild || unhashed;

    if (!allowUnauthed && !authed) {
      set.status = 401;
      return { success: false, error: "Unauthorized" };
    }

    const accepts = request.headers.get("accept-encoding") ?? "";
    const f = Bun.file(resolved);
    const small = hashed ? await smallest(resolved, accepts) : null;
    if (!small && !(await f.exists())) {
      set.status = 404;
      return { success: false, error: "Not found" };
    }

    set.headers["content-type"] = f.type || "application/octet-stream";
    set.headers["cache-control"] = publicBuild
      ? "public, max-age=31536000, immutable"
      : allowUnauthed
        ? "public, max-age=86400, stale-while-revalidate=604800"
        : hashed
          ? "private, max-age=31536000, immutable"
          : "private, max-age=3600";
    set.headers["x-content-type-options"] = "nosniff";

    if (hashed) {
      set.headers.vary = "Accept-Encoding";
      if (!small) return f;
      set.headers["content-encoding"] = small.encoding;
      return small.packed;
    }
    if (!unhashed || !TEXT.test(rel) || f.size < WORTH_IT) return f;
    set.headers.vary = "Accept-Encoding";
    if (!accepts.includes("gzip")) return f;
    set.headers["content-encoding"] = "gzip";
    return zip(rel, f);
  },
);
