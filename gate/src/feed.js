import { feedSnapshot } from "./bundled.js";

export const FEED_URL = "https://feed.trycap.dev/gate.json";
const MAX_BYTES = 4 * 1024 * 1024;
const HOUR = 3_600_000;
const RETRY = 300_000;

const valid = (doc) =>
  doc?.version === 1 &&
  Array.isArray(doc.bots) &&
  doc.bots.every(
    (b) =>
      typeof b?.origin === "string" &&
      b.origin.startsWith("https://") &&
      typeof b.category === "string" &&
      Array.isArray(b.keys),
  ) &&
  doc.ranges &&
  typeof doc.ranges === "object";

const index = (doc) => ({
  doc,
  byOrigin: new Map(doc.bots.map((b) => [b.origin, b])),
  ranges: new Map(),
});

export const createFeed = ({
  url = FEED_URL,
  fetch: fetchFn = fetch,
  warn = () => {},
  every = HOUR,
  initial = feedSnapshot,
} = {}) => {
  let state = index(initial);
  let at = 0;
  let pending = false;

  const refresh = () => {
    if (!url || Date.now() - at < (pending ? RETRY : every)) return;
    at = Date.now();
    pending = true;
    return fetchFn(url, {
      signal: AbortSignal.timeout(10_000),
      redirect: "manual",
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`status ${r.status}`);
        if (Number(r.headers.get("content-length")) > MAX_BYTES)
          throw new Error("too large");
        const text = await r.text();
        if (text.length > MAX_BYTES) throw new Error("too large");
        const doc = JSON.parse(text);
        if (!valid(doc)) throw new Error("unexpected format");
        if (doc.updated > state.doc.updated) state = index(doc);
      })
      .catch((e) => {
        at = Date.now() - every + RETRY;
        warn(`couldn't refresh the bot feed from ${url}: ${e.message}`);
      })
      .finally(() => {
        pending = false;
      });
  };

  const current = () => {
    refresh();
    return state;
  };

  return {
    refresh,
    origins: (categories) => {
      const wanted = new Set([categories].flat());
      const all = wanted.has("all");
      return current()
        .doc.bots.filter((b) => all || wanted.has(b.category))
        .map((b) => b.origin);
    },
    has: (origin) => current().byOrigin.has(origin),
    ranges: (name, parse) => {
      const s = current();
      if (!s.ranges.has(name))
        s.ranges.set(name, parse(s.doc.ranges[name] ?? []));
      return s.ranges.get(name);
    },
    directoryFetch:
      (direct, directFetch = fetchFn) =>
      async (target, init) => {
        const origin = new URL(target).origin;
        const bot = current().byOrigin.get(origin);
        if (bot)
          return new Response(JSON.stringify({ keys: bot.keys }), {
            headers: {
              "content-type":
                "application/http-message-signatures-directory+json",
            },
          });
        if (direct?.has(origin))
          return directFetch(target, { ...init, redirect: "manual" });
        return new Response(null, { status: 404 });
      },
    get updated() {
      return state.doc.updated;
    },
  };
};
