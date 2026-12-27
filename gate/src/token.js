import { remember } from "./policy.js";

const encoder = new TextEncoder();

const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const fromB64url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );

const hash = async (text) =>
  b64url(
    (await crypto.subtle.digest("SHA-256", encoder.encode(text))).slice(0, 9),
  );

export const createSigner = async (secret) => {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`cap-gate:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );

  const sign = async (data) =>
    b64url(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));

  const issue = async ({ ttlMs, userAgent, now = Date.now() }) => {
    const body = b64url(
      encoder.encode(
        JSON.stringify({
          e: Math.floor((now + ttlMs) / 1000),
          u: await hash(userAgent ?? ""),
        }),
      ),
    );
    return `${body}.${await sign(body)}`;
  };

  const checked = new Map();

  const check = async (value, { userAgent, now = Date.now() }) => {
    if (typeof value !== "string" || value.length > 512) return false;
    const agent = userAgent ?? "";
    const known = checked.get(value);
    if (known?.agent === agent) return known.until > now;
    const [body, sig] = value.split(".");
    if (!body || !sig) return false;
    if (!/^[\w-]+$/.test(body) || !/^[\w-]+$/.test(sig)) return false;
    let mac;
    try {
      mac = fromB64url(sig);
    } catch {
      return false;
    }
    if (b64url(mac) !== sig) return false;
    if (!(await crypto.subtle.verify("HMAC", key, mac, encoder.encode(body))))
      return false;
    let claims;
    try {
      claims = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    } catch {
      return false;
    }
    const until = claims.e * 1000;
    if (!(until > now) || claims.u !== (await hash(agent))) return false;
    if (agent.length <= 512) remember(checked, value, { agent, until }, 10_000);
    return true;
  };

  return { issue, check };
};
