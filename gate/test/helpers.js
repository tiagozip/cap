import { hashwxHash, hashwxReady, hashwxSeed, hashwxTarget } from "capjs-core";
import { createGate } from "../src/gate.js";

export const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const solve = async (pub) => {
  const state = await hashwxReady();
  const solutions = [];
  for (const c of pub.challenges) {
    const challenge = Uint8Array.from(Buffer.from(c.payload.c, "hex"));
    const target = hashwxTarget(c.payload.d);
    const per = BigInt(c.payload.n);
    let found = null;
    for (let nonce = 0n; nonce < 5_000_000n && !found; nonce++) {
      if (
        hashwxHash(state, hashwxSeed(challenge, nonce / per), nonce) <= target
      )
        found = { nonce: nonce.toString() };
    }
    if (!found) throw new Error("solver gave up");
    solutions.push(found);
  }
  return { token: pub.token, solutions };
};

export const BROWSERS_ONLY = {
  bots: [
    { import: "(cap)/bad-clients.yaml", action: "DENY" },
    { import: "(cap)/well-known.yaml" },
    {
      name: "browsers",
      user_agent_regex: "Mozilla|Opera",
      action: "CHALLENGE",
    },
  ],
};

export const testGate = (options = {}) =>
  createGate({
    secret: "test-secret-0123456789abcdef-0123",
    instrumentation: false,
    difficulty: 32,
    ...options,
  });

export const req = (url, { ua = UA, headers = {}, ...init } = {}) =>
  new Request(url.startsWith("http") ? url : `https://site.test${url}`, {
    ...init,
    headers: { "user-agent": ua, accept: "text/html", ...headers },
  });

export const passCookieFor = async (
  gate,
  { ua = UA, host = "site.test" } = {},
) => {
  const pub = await (
    await gate.handle(
      req(`https://${host}${gate.prefix}api/challenge`, { ua, method: "POST" }),
    )
  ).json();
  const body = await solve(pub);
  const res = await gate.handle(
    req(`https://${host}${gate.prefix}api/redeem`, {
      ua,
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
  return { res, cookie: res.headers.get("set-cookie")?.split(";")[0], body };
};
