import { asked, begin } from "./loading.svelte.js";

let reads = null;
export const useReads = (hooks) => {
  reads = hooks;
};

export const url = (p) =>
  new URL(String(p).replace(/^\/+/, ""), document.baseURI).toString();

export const siteFile = (host, file) => `https://${host}/${file}`;

export const authHeader = () => {
  try {
    const auth = JSON.parse(localStorage.getItem("cap_auth"));
    return auth
      ? `Bearer ${btoa(JSON.stringify({ token: auth.token, hash: auth.hash }))}`
      : null;
  } catch {
    return null;
  }
};

export const authHash = () => {
  try {
    return JSON.parse(localStorage.getItem("cap_auth"))?.hash ?? null;
  } catch {
    return null;
  }
};

export const hasAuth = () => !!authHeader();

export function signOut({ revoke = false } = {}) {
  const authorization = revoke && authHeader();
  if (authorization)
    fetch(url("server/logout"), {
      method: "POST",
      headers: { Authorization: authorization },
      keepalive: true,
    }).catch(() => {});
  localStorage.removeItem("cap_auth");
  for (const name of Object.keys(localStorage))
    if (name === "cap_nav" || name.startsWith("cap_frame_"))
      localStorage.removeItem(name);
  sessionStorage.removeItem("cap_frame_picture");
  document.cookie =
    "cap_authed=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
  location.reload();
}

const RETRIES = [2500, 4000, 6000];

export const patientFetch = async (target, opts) => {
  let res = await fetch(target, opts);
  if (opts.method !== "GET") return res;
  for (const wait of RETRIES) {
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, wait * (0.8 + Math.random() * 0.4)));
    res = await fetch(target, opts);
  }
  return res;
};

const ASKS = /^\/keys\/[^/]+\/explore$/;

export async function api(method, path, body) {
  const asking = method === "POST" && ASKS.test(path);
  const reading = method === "GET" || asking;
  const key = asking ? `${path} ${JSON.stringify(body)}` : path;
  const done = asked() ? begin() : null;
  try {
    const auth = authHeader();
    if (!auth) throw new Error("Not authenticated");
    const keep = reading && reads?.keeper(key, auth);
    if (reading) {
      reads?.note(key);
      const early = await reads?.take(key, auth);
      const answer = early && JSON.parse(early);
      if (answer && !answer.error) return answer;
    } else reads?.forget();
    const opts = { method, headers: {} };
    if (auth) opts.headers.Authorization = auth;
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    opts.keepalive =
      !reading &&
      document.visibilityState === "hidden" &&
      (opts.body?.length ?? 0) < 20_000;
    const res = await patientFetch(url(`server${path}`), opts);
    const text = await res.text();
    const data = JSON.parse(text);
    if (res.status === 401) signOut();
    if (data?.code === "TWO_FACTOR_NEEDED")
      dispatchEvent(new Event("cap:two-factor"));
    if (reading && res.ok) keep?.(text);
    return data;
  } catch (e) {
    console.error("capd:", e);
    return { error: e.message };
  } finally {
    done?.();
    if (!reading) reads?.forget();
  }
}

const DATES = /^(\d+)-(\d+)$/;

export const spanOf = (range) => {
  const [, from, to] = DATES.exec(range) ?? [];
  return to ? { from: Number(from), to: Number(to) } : range;
};

export const rangeEntries = (range) => {
  const span = spanOf(range);
  return span === range ? [["range", range]] : Object.entries(span);
};

export const qs = (params) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === "") continue;
    if (k === "range") for (const [n, x] of rangeEntries(v)) sp.set(n, x);
    else if (Array.isArray(v)) for (const x of v) sp.append(k, x);
    else sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
};

export function liveEvents(siteKey, onEvents, project = false) {
  let socket = null;
  let timer = null;
  let poll = null;
  let closed = false;
  let delay = 1000;
  let missed = false;
  const tell = () => {
    if (document.hidden) missed = true;
    else onEvents();
  };
  const visible = () => {
    if (document.hidden || !missed) return;
    missed = false;
    onEvents();
  };
  document.addEventListener("visibilitychange", visible);
  const polling = (on) => {
    clearInterval(poll);
    poll = on ? setInterval(tell, 4000) : null;
  };
  const connect = () => {
    const authorization = authHeader();
    if (!authorization || closed) return;
    socket = new WebSocket(url("server/live").replace(/^http/, "ws"));
    socket.onopen = () =>
      socket.send(
        JSON.stringify({ authorization, siteKey, ...(project && { project }) }),
      );
    socket.onmessage = ({ data }) => {
      let type;
      try {
        ({ type } = JSON.parse(data));
      } catch {
        return;
      }
      if (type === "ready") {
        delay = 1000;
        polling(false);
      }
      if (type === "events" || type === "ready") tell();
    };
    socket.onclose = ({ code }) => {
      if (closed || code === 4004) return;
      if (code === 4010) {
        closed = true;
        polling(true);
        return;
      }
      if (code === 4001) {
        closed = true;
        polling(true);
        api("GET", "/about");
        return;
      }
      if (!poll) polling(true);
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    };
  };
  connect();
  return () => {
    closed = true;
    document.removeEventListener("visibilitychange", visible);
    clearTimeout(timer);
    polling(false);
    socket?.close();
  };
}
