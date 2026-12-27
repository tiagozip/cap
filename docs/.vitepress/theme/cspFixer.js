const DIRECTIVES = new Set(
  `default-src script-src script-src-elem script-src-attr style-src style-src-elem style-src-attr worker-src child-src
  connect-src img-src font-src media-src object-src manifest-src frame-src fenced-frame-src prefetch-src base-uri sandbox
  form-action frame-ancestors navigate-to report-uri report-to require-trusted-types-for trusted-types plugin-types
  require-sri-for upgrade-insecure-requests block-all-mixed-content reflected-xss referrer webrtc`.split(/\s+/),
);

const CHAINS = {
  script: ["script-src-elem", "script-src", "default-src"],
  wasm: ["script-src", "default-src"],
  worker: ["worker-src", "child-src", "script-src", "default-src"],
  connect: ["connect-src", "default-src"],
  style: ["style-src-elem", "style-src", "default-src"],
};

export const PLACEHOLDER_NONCE = "'nonce-r4nd0m'";
export const PLACEHOLDER_SERVER = "https://cap.example.com";
const CDN = new URL("https://cdn.jsdelivr.net/npm/");
const SELF = "'self'";

const NONCE = /^'nonce-[^']+'$/i;
const HASH = /^'sha(256|384|512)-[^']+'$/i;
const SCHEME_SOURCE = /^([a-z][a-z0-9+.-]*):$/i;
const HOST_SOURCE = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|(?:\*\.)?[a-z0-9_-]+(?:\.[a-z0-9_-]+)*)(?::(\d+|\*))?(\/[^?#]*)?$/i;
const HEADER = /^[ \t]*content-security-policy(-report-only)?[ \t]*:[ \t]*/gim;
const OTHER_HEADER = /\r?\n(?=[ \t]*(?!(?:https?|wss?|data|blob|filesystem|mediastream):)[a-z][a-z0-9-]*:[ \t])/i;
const META = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;

const has = (sources, keyword) => sources.some((source) => source.toLowerCase() === keyword);
const isNone = (sources) => !sources.length || (sources.length === 1 && has(sources, "'none'"));

const covers = (source, need) => {
  const value = source.toLowerCase();
  if (value === "*") return true;
  if (need === SELF) return value === SELF;
  const scheme = value.match(SCHEME_SOURCE)?.[1];
  const secure = need.protocol === "https:";
  if (scheme) return scheme === "http" || (scheme === "https" && secure);
  const [, own, host, port, path] = source.match(HOST_SOURCE) ?? [];
  if (!host || (own && own.toLowerCase() !== "http" && !(own.toLowerCase() === "https" && secure))) return false;
  const name = host.toLowerCase();
  if (name !== "*" && name !== need.hostname && !(name.startsWith("*.") && need.hostname.endsWith(name.slice(1)))) return false;
  const wanted = need.port || (secure ? "443" : "80");
  if (port ? port !== "*" && port !== wanted && !(port === "80" && wanted === "443") : need.port) return false;
  return !path || (path.endsWith("/") && need.pathname.startsWith(path));
};

const allowsInline = (sources) =>
  has(sources, "'unsafe-inline'") && !sources.some((source) => NONCE.test(source) || HASH.test(source));

export const parseServer = (value) => {
  const text = value.trim();
  if (!text) return { url: new URL(PLACEHOLDER_SERVER), placeholder: true };
  if (/^\/(?!\/)/.test(text)) return { url: SELF };
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !HOST_SOURCE.test(url.host) || url.username) return null;
    return { url };
  } catch {
    return null;
  }
};

const readPolicies = (text, start, end) => {
  const policies = [];
  let at = start;
  for (const chunk of text.slice(start, end).split(",")) {
    const directives = [];
    let cursor = at;
    for (const part of chunk.split(";")) {
      const tokens = [...part.matchAll(/\S+/g)].map((match) => ({
        text: match[0],
        start: cursor + match.index,
        end: cursor + match.index + match[0].length,
      }));
      cursor += part.length + 1;
      if (!tokens.length) continue;
      const [name, ...values] = tokens;
      directives.push({ name: name.text.toLowerCase(), end: tokens.at(-1).end, values, sources: values.map((value) => value.text) });
    }
    at += chunk.length + 1;
    if (!directives.length) continue;
    const seen = new Map();
    for (const directive of directives) if (!seen.has(directive.name)) seen.set(directive.name, directive);
    const closed = /;\s*$/.test(chunk);
    policies.push({ directives, byName: seen, closed, end: at - 1 - (chunk.length - chunk.trimEnd().length) });
  }
  return policies;
};

const findProblem = (policies) => {
  if (!policies.length) return { status: "invalid" };
  for (const { directives } of policies)
    for (const { name, sources } of directives) {
      if (!DIRECTIVES.has(name)) return { status: "unknown", name };
      if (sources.some((source) => /[^\x21-\x7e]|["<>\\]/.test(source.replace(/^'nonce-.*'$/i, "")))) return { status: "invalid" };
    }
  return null;
};

const effective = (policy, kind) => CHAINS[kind].map((name) => policy.byName.get(name)).find(Boolean);

const pickNonce = (policies, kind) => {
  const lists = policies.map((policy) => effective(policy, kind)?.sources ?? []);
  const nearby = policies.flatMap(({ byName }) =>
    ["script-src-elem", "script-src", "style-src-elem", "style-src", "default-src"].flatMap((name) => byName.get(name)?.sources ?? []),
  );
  const own = lists.flat().filter((source) => NONCE.test(source));
  const uses = (nonce) => lists.filter((sources) => sources.includes(nonce)).length;
  return own.toSorted((a, b) => uses(b) - uses(a))[0] ?? nearby.find((source) => NONCE.test(source)) ?? PLACEHOLDER_NONCE;
};

const inherited = (directive, name) => {
  if (isNone(directive.sources)) return [];
  if (name === "script-src" || name === "style-src") return directive.sources;
  const kept = directive.sources.filter((source) => source.toLowerCase() === SELF || !source.startsWith("'"));
  const trusted = name === "worker-src" && has(directive.sources, "'strict-dynamic'") && !has(kept, SELF);
  return trusted ? [SELF, ...kept] : kept;
};

const fixPolicy = (policy, { server, files, nonces, reasons, notes }) => {
  const wants = [];
  const want = (kind, source, reason) => wants.push({ kind, source, reason });
  const filesNeed = { cdn: CDN, server: server.url, self: SELF }[files];
  const sourceOf = (need) => (need === SELF ? SELF : need.origin);

  const script = effective(policy, "script");
  if (script) {
    if (allowsInline(script.sources) && !has(script.sources, "'strict-dynamic'")) {
      if (!script.sources.some((source) => covers(source, filesNeed)))
        want("script", sourceOf(filesNeed), files === "server" && server.placeholder ? "placeholder" : "host");
    } else if (!script.sources.includes(nonces.script)) want("script", nonces.script, nonces.script === PLACEHOLDER_NONCE ? "newNonce" : "nonce");
  }

  const wasm = effective(policy, "wasm");
  if (wasm && !has(wasm.sources, "'wasm-unsafe-eval'") && !has(wasm.sources, "'unsafe-eval'")) want("wasm", "'wasm-unsafe-eval'", "wasm");

  const worker = effective(policy, "worker");
  if (worker && !has(worker.sources, "blob:")) want("worker", "blob:", "worker");

  const connect = effective(policy, "connect");
  if (connect) {
    if (!connect.sources.some((source) => covers(source, server.url)))
      want("connect", sourceOf(server.url), server.placeholder ? "placeholder" : "connect");
    if (files !== "server" && !connect.sources.some((source) => covers(source, filesNeed))) want("connect", sourceOf(filesNeed), "files");
  }

  const style = effective(policy, "style");
  if (style && !allowsInline(style.sources) && !style.sources.includes(nonces.style))
    want("style", nonces.style, nonces.style === PLACEHOLDER_NONCE ? "newStyleNonce" : "style");

  const edits = [];
  const groups = new Map();
  for (const { kind, source, reason } of wants) {
    const current = effective(policy, kind);
    const name = current.name === "default-src" || (kind === "worker" && current.name !== "worker-src") ? `${kind === "wasm" ? "script" : kind}-src` : current.name;
    if (!groups.has(name)) groups.set(name, { current, sources: [] });
    const group = groups.get(name);
    if (!group.sources.includes(source)) group.sources.push(source);
    if (!reasons.some((entry) => entry.name === name && entry.source === source)) reasons.push({ name, source, reason });
  }

  const created = [];
  for (const [name, { current, sources }] of groups) {
    if (current.name !== name) {
      created.push([name, ...new Set([...inherited(current, name), ...sources])].join(" "));
      if (!notes.some((note) => note.name === name && note.from === current.name)) notes.push({ type: "created", name, from: current.name });
      continue;
    }
    const none = current.sources.length === 1 && has(current.sources, "'none'");
    if (none) {
      edits.push({ start: current.values[0].start, end: current.values[0].end, text: sources.join(" ") });
      notes.push({ type: "none", name });
    } else edits.push({ start: current.end, end: current.end, lead: " ", text: sources.join(" ") });
  }
  if (created.length) edits.push({ start: policy.end, end: policy.end, lead: policy.closed ? " " : "; ", text: `${created.join("; ")}${policy.closed ? ";" : ""}` });
  if (policy.byName.has("require-trusted-types-for") && !notes.some(({ type }) => type === "trustedTypes")) notes.push({ type: "trustedTypes" });
  return edits;
};

const applyEdits = (text, edits) => {
  const segments = [];
  let at = 0;
  const push = (value, added) => value && segments.push({ text: value, added });
  for (const { start, end, lead = "", text: insert } of edits.toSorted((a, b) => a.start - b.start)) {
    push(text.slice(at, start) + lead, false);
    push(insert, true);
    at = end;
  }
  push(text.slice(at), false);
  return segments;
};

const headerRegions = (text) => {
  const prefixes = [...text.matchAll(HEADER)];
  if (!prefixes.length) {
    const quoted = text.match(/^(\s*)(["'`])([^"`]*)\2\s*$/);
    const wrapped = quoted && (quoted[2] !== "'" || !quoted[3].startsWith("nonce-"));
    return [{ start: wrapped ? quoted[1].length + 1 : 0, end: wrapped ? quoted[1].length + 1 + quoted[3].length : text.length }];
  }
  return prefixes.map((match, i) => {
    const start = match.index + match[0].length;
    const limit = prefixes[i + 1]?.index ?? text.length;
    const other = text.slice(start, limit).search(OTHER_HEADER);
    return { start, end: other < 0 ? limit : start + other, reportOnly: !!match[1] };
  });
};

const ENTITIES = { quot: '"', apos: "'", amp: "&", lt: "<", gt: ">" };
const decode = (value) =>
  value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(quot|apos|amp|lt|gt));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const point = Number.parseInt(hex ?? decimal, hex ? 16 : 10);
    return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
const encode = (value, quote) => value.replaceAll("&", "&amp;").replaceAll(quote, quote === '"' ? "&quot;" : "&#39;");

const metaParts = (text) => {
  const parts = [];
  for (const tag of text.matchAll(META)) {
    if (!/\shttp-equiv\s*=\s*(["']?)content-security-policy\1(?=[\s/>])/i.test(tag[0])) continue;
    const content = tag[0].match(/(\scontent\s*=\s*)(?:"([^"]*)"|'([^']*)')/i);
    if (!content) continue;
    const start = tag.index + content.index + content[1].length + 1;
    const value = content[2] ?? content[3];
    parts.push({ start, end: start + value.length, text: decode(value), quote: content[2] === undefined ? "'" : '"' });
  }
  return parts;
};

export const fixCsp = (input, { server: address = "", files = "cdn" } = {}) => {
  if (!input.trim()) return { status: "empty" };
  const server = parseServer(address);
  if (!server) return { status: "server" };

  const markup = /^\s*</.test(input);
  const parts = markup ? metaParts(input) : [{ start: 0, end: input.length, text: input }];
  if (!parts.length) return { status: "invalid" };

  const parsed = parts.map((part) => {
    const regions = markup ? [{ start: 0, end: part.text.length }] : headerRegions(part.text);
    return { ...part, regions, policies: regions.flatMap(({ start, end }) => readPolicies(part.text, start, end)) };
  });
  const policies = parsed.flatMap((part) => part.policies);
  const problem = findProblem(policies);
  if (problem) return problem;

  const reasons = [];
  const notes = [];
  const nonces = { script: pickNonce(policies, "script"), style: pickNonce(policies, "style") };
  const segments = [];
  let at = 0;
  for (const part of parsed) {
    if (part.start > at) segments.push({ text: input.slice(at, part.start), added: false });
    const edits = part.policies.flatMap((policy) => fixPolicy(policy, { server, files, nonces, reasons, notes }));
    for (const segment of applyEdits(part.text, edits)) segments.push(part.quote ? { ...segment, text: encode(segment.text, part.quote) } : segment);
    at = part.end;
  }
  if (at < input.length) segments.push({ text: input.slice(at), added: false });
  if (parsed.some(({ regions }) => regions.some(({ reportOnly }) => reportOnly))) notes.push({ type: "reportOnly" });
  return {
    status: reasons.length ? "fixed" : "ok",
    segments,
    header: segments.map(({ text }) => text).join(""),
    reasons,
    notes,
  };
};
