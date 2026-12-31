import { url as realUrl } from "../../../capd/dashboard/src/lib/api.js";
import {
  asked,
  begin,
} from "../../../capd/dashboard/src/lib/loading.svelte.js";

export {
  patientFetch,
  qs,
  rangeEntries,
  spanOf,
} from "../../../capd/dashboard/src/lib/api.js";

const STORAGE_KEY = "cap_demo_state";
const BACKGROUND_KEY = "cap_demo_login_background";
const params = new URLSearchParams(location.search);
const empty = params.has("empty");
const slow = Math.min(Number(params.get("slow")) || 0, 10_000);

let background = (() => {
  try {
    return localStorage.getItem(BACKGROUND_KEY);
  } catch {
    return null;
  }
})();

const keepBackground = (data) => {
  background = data;
  try {
    if (data) localStorage.setItem(BACKGROUND_KEY, data);
    else localStorage.removeItem(BACKGROUND_KEY);
  } catch {}
};

export const url = (p) =>
  background && String(p).startsWith("login-background?")
    ? background
    : realUrl(p);

const FAVICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#f97316"/><path d="M4 12 8 4l4 8M5.7 9.2h4.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>')}`;

export const siteFile = () => FAVICON;

export const authHeader = () => "";

export const authHash = () => null;

export const useReads = () => {};

const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const target = String(input?.url ?? input);
  if (init?.method === "POST" && /(^|\/)mcp$/.test(target)) {
    const { default: mcp } = await import("./mcp-tools.json");
    const result =
      JSON.parse(init.body).method === "tools/list"
        ? { tools: mcp.tools }
        : { content: [{ type: "text", text: JSON.stringify(mcp) }] };
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  }
  const at = target.indexOf("server/keys/");
  if (at < 0 || !/\/(events|entities\/\w+)\/export(\?|$)/.test(target))
    return realFetch(input, init);
  const result = await api("GET", target.slice(at + 6));
  if (!result?.export) return Response.json(result ?? {}, { status: 400 });
  return new Response(result.body, {
    headers: {
      "content-type": result.type,
      "content-disposition": `attachment; filename="${result.filename}"`,
    },
  });
};
const worker = new Worker(new URL("./worker.js", import.meta.url), {
  type: "module",
});
const pending = new Map();
let next = 0;

const ready = new Promise((resolve) => {
  worker.onmessage = ({ data }) => {
    if (data.ready) return resolve();
    if (data.save) {
      if (empty) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data.save));
      } catch {}
      return;
    }
    pending.get(data.id)?.(data.result);
    pending.delete(data.id);
  };
});

worker.postMessage({
  init: true,
  empty,
  saved: (() => {
    if (empty) return null;
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  })(),
});

export const hasAuth = () => true;

export function signOut() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem("cap_last_key");
    localStorage.removeItem(BACKGROUND_KEY);
  } catch {}
  location.reload();
}

export async function api(...request) {
  const done = asked() ? begin() : null;
  if (slow) await new Promise((r) => setTimeout(r, slow));
  try {
    return await answer(...request);
  } finally {
    done?.();
  }
}

async function answer(method, path, body) {
  await ready;
  const id = next++;
  const route = String(path).split("?")[0];
  return new Promise((resolve) => {
    if (route === "/settings/login-background/image")
      pending.set(id, (result) => {
        if (result?.success)
          keepBackground(method === "PUT" ? body?.data : null);
        resolve(result);
      });
    else pending.set(id, resolve);
    worker.postMessage({
      id,
      method,
      path: String(path),
      body: body === undefined ? undefined : JSON.parse(JSON.stringify(body)),
    });
  });
}

let onScreen = true;
new IntersectionObserver((entries) => {
  onScreen = entries.at(-1).isIntersecting;
}).observe(document.documentElement);

export function liveEvents(_siteKey, onEvents) {
  let timer = null;
  const tick = () => {
    if (onScreen && !document.hidden) onEvents();
    timer = setTimeout(tick, 900);
  };
  timer = setTimeout(tick, 400);
  return () => clearTimeout(timer);
}
