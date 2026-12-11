---
outline: [2, 3]
description: "Reference for capjs-core, Cap's stateless server library: install it, issue and verify challenges, store tokens, and configure HashWX, instrumentation and behavior."
---

# Core library

`capjs-core` creates and verifies Cap challenges inside your own server. Each challenge is a signed JWT, so the library needs no database, filesystem or in-memory state of its own. It runs on Node, Bun, Cloudflare Workers and Lambda.

[capd](./capd/index.md) runs on this library and adds a dashboard, analytics, rate limiting, rules and token storage. With the library alone, you store redeemed challenges and tokens yourself.

## Install

Install the package from npm:

```sh
npm i capjs-core
```

On Cloudflare Workers, add the `nodejs_compat` compatibility flag to your Wrangler config, because the library uses `node:crypto` and `node:zlib`.

## Quickstart

A working setup has three routes. One creates a challenge, one checks the widget's solution and issues a token, and your own form handler checks that token before it accepts the submission.

1. Generate a secret of at least 16 random bytes and put it in the `CAP_SECRET` environment variable. Every process that issues or verifies challenges must use the same secret.

   ```sh
   openssl rand -hex 32
   ```

2. Add the routes. This Express server keeps redeemed challenges and issued tokens in memory:

   ```js
   import { createHash } from "node:crypto";
   import { generateChallenge, validateChallenge } from "capjs-core";
   import express from "express";

   const SECRET = process.env.CAP_SECRET;
   const redeemed = new Map();
   const tokens = new Map();

   const consumeNonce = async (signature, ttlMs) => {
     if (redeemed.has(signature)) return false;
     redeemed.set(signature, Date.now() + ttlMs);
     return true;
   };

   const app = express();
   app.use(express.json());
   app.use(express.urlencoded({ extended: false }));

   app.post("/cap/challenge", async (req, res) => {
     res.json(await generateChallenge(SECRET, { instrumentation: true }));
   });

   app.post("/cap/redeem", async (req, res) => {
     const result = await validateChallenge(SECRET, req.body, { consumeNonce });
     if (!result.success) return res.status(403).json(result);
     tokens.set(result.tokenKey, result.expires);
     res.json({ success: true, token: result.token, expires: result.expires });
   });

   app.post("/signup", (req, res) => {
     const [id, secret = ""] = String(req.body["cap-token"] ?? "").split(":");
     const tokenKey = `${id}:${createHash("sha256").update(secret).digest("hex")}`;
     const expires = tokens.get(tokenKey);
     tokens.delete(tokenKey);
     if (!expires || expires < Date.now()) {
       return res.status(403).send("Captcha check failed");
     }
     res.send("Signed up");
   });

   app.listen(3000);
   ```

3. Point the widget at the common prefix of the two Cap routes. It puts the token in a hidden `cap-token` field:

   ```html
   <form action="/signup" method="POST">
     <cap-widget required data-cap-api-endpoint="/cap/"></cap-widget>
     <button type="submit">Sign up</button>
   </form>
   ```

The in-memory maps only work for a single process, and they grow until you clear expired entries. In production, keep both in a [shared store](#replay-prevention).

## Replay prevention {#replay-prevention}

### Redeemed challenges

`validateChallenge` calls `consumeNonce(signature, ttlMs)` to stop a solved challenge from being redeemed twice. Store the signature and return `true` if it is new, or return `false` if it was already there. You can delete the entry after `ttlMs`, the time left until the challenge expires. A request with a wrong proof of work never reaches `consumeNonce`, so it can't use up a real visitor's challenge.

::: code-group

```js [Redis]
const consumeNonce = async (sig, ttlMs) =>
  (await redis.set(`cap:${sig}`, "1", "NX", "PX", ttlMs)) === "OK";
```

```js [Workers KV]
const consumeNonce = async (sig, ttlMs) => {
  if (await env.NONCES.get(`cap:${sig}`)) return false;
  await env.NONCES.put(`cap:${sig}`, "1", { expirationTtl: Math.max(60, Math.ceil(ttlMs / 1000)) });
  return true;
};
```

```js [Postgres]
const consumeNonce = async (sig, ttlMs) => {
  try {
    await sql`INSERT INTO cap_nonces (sig, expires_at) VALUES (${sig}, ${new Date(Date.now() + ttlMs)})`;
    return true;
  } catch (e) {
    if (e.code === "23505") return false;
    throw e;
  }
};
```

:::

Workers KV isn't atomic, so two requests that arrive at the same moment can both pass. Use a Durable Object if that matters to you. If `consumeNonce` throws, the solve fails with `nonce_store_error`.

### Tokens {#verifying-tokens}

A successful `validateChallenge` returns a `token` for the visitor and a `tokenKey` for you. The token has the form `id:secret`, and `tokenKey` is `id:` followed by the SHA-256 hex digest of `secret`. Store `tokenKey` with `expires`, which is 20 minutes from the redeem by default.

When the form arrives, derive the key from the submitted token, look it up, check that it hasn't expired, and delete it so each token works once. The `/signup` route in the [quickstart](#quickstart) does this. To issue your own token format instead, such as a signed JWT, pass [`signToken`](#validatechallenge-secret-body-options).

## HashWX {#format-2-hashwx}

`generateChallenge` issues [HashWX](./hashwx.md) proof of work by default, the same as new capd keys. HashWX needs widget 0.1.58 or later, so update a pinned widget before you update the library.

| Format | How to get it | Proof of work |
| --- | --- | --- |
| `2` | Default | HashWX, plus any other `protocols` you list |
| `1` | `format: 1`, or `challengeCount`, `challengeSize` or `challengeDifficulty` without a `format` | SHA-256 |

The widget detects the format on its own, and `validateChallenge` accepts both. You can `await hashwxReady()` at startup to compile the HashWX module before the first request. Cloudflare Workers get a precompiled module automatically. On other runtimes that don't allow compiling WebAssembly at runtime, import the module and pass it in before the first verification:

```js
import { setHashwxModule } from "capjs-core";
import hashwxModule from "capjs-core/hashwx.wasm";

setHashwxModule(hashwxModule);
```

## Instrumentation

`instrumentation: true` adds an [instrumentation](./instrumentation.md) challenge, which checks that the solve ran in a real browser. To change the defaults, pass an object of [instrumentation options](#instrumentation-options) in place of `true`, such as `{ blockAutomatedBrowsers: true, obfuscationLevel: 3 }`.

Obfuscation levels 8 to 10 need the optional `javascript-obfuscator` package and block the event loop while they generate each challenge. On an Apple Silicon Mac with Bun, generating one challenge took these times:

| Level | Time per challenge |
| --- | --- |
| 5 or 7 | 3 ms |
| 8 | about 190 ms |
| 10 | about 330 ms |

Keep the high levels for low-traffic routes, or generate scripts in a worker pool and pass an `instrumentationGenerator` that resolves to what `generateInstrumentation` returns.

### Browsers without WebAssembly

The widget adds `?wasm=0` to the challenge request when it can't compile WebAssembly. To serve those browsers, issue a SHA-256 challenge with `noWasm` set:

```js
app.post("/cap/challenge", async (req, res) => {
  const options =
    req.query.wasm === "0"
      ? { format: 2, protocols: ["sha256-pow", "instrumentation"], instrumentation: { noWasm: true } }
      : { instrumentation: true };
  res.json(await generateChallenge(SECRET, options));
});
```

Read about [browsers without WebAssembly](./hashwx.md#browsers-without-webassembly) before you turn this on.

## Behavior checks {#behavior-and-agents}

`behavior` turns on [behavior scoring](./instrumentation.md#behavior-scoring) and [agent blocking](./instrumentation.md#ai-agent-detection), and adds an instrumentation challenge if there is none. The client can't turn the policy off. `behavior: true` scores without blocking. To block, pass an object of [behavior options](#behavior-options):

```js
await generateChallenge(SECRET, {
  behavior: { block: true, blockAgents: "identified" },
});
```

A solve with no behavior trace fails with `behavior_missing`. Legacy widgets and widgets in isolated frames can't record a trace, so they pass with the `bh_missing` behavior flag when the policy only scores. When it blocks or blocks agents, they fail with `instr_widget_outdated` or `instr_isolated`.

### Request headers as agent evidence {#use-request-headers-as-agent-evidence}

To identify agents from the `User-Agent` and `Signature-Agent` headers too, pass the redeem request to `validateChallenge`:

```js
const result = await validateChallenge(SECRET, body, {
  consumeNonce,
  request: { method: req.method, url: fullUrl, headers: req.headers },
  verifyWebBotAuth: true,
});
```

`url` must be the full URL, because Web Bot Auth signs it. With `verifyWebBotAuth: true`, a `Signature-Agent` header is checked against the agent's key directory. Only the signers Cap knows and the origins in `trustedSignatureAgents` are trusted. If a proxy rewrites `url` to an internal address, pass your public host as `webBotAuthAuthority`.

Two optional callbacks catch replays:

| Callback | Catches | Return |
| --- | --- | --- |
| `webBotAuthNonceCheck(nonce, ttlMs)` | Replayed Web Bot Auth signatures | The same as `consumeNonce` |
| `behaviorReplayCheck(digest, ttlMs)` | Replayed behavior traces with 8 or more pointer moves and key presses | `true` for a digest you have seen, which adds the `bh_replayed` flag |

### Behavior results

With behavior on, a successful result has `behavior: { score, verdict, flags, signals, agent }`. With behavior off, the result has a top-level `agent` when Cap finds evidence in page marks or headers, and Cap never blocks the agent. Either way, a detected agent adds `agent:<name>` to `riskFlags`. An `agent` looks like this:

```js
{
  detected: true,
  name: "claude-in-chrome",
  confidence: "high",
  verified: false,
  evidence: ["artifact:cic_active"],
}
```

## API reference

### `generateChallenge(secret, options?)` {.ref}

Creates a challenge. Send the whole returned object to the widget as the response of your challenge route.

| Option | Default | Description |
| --- | --- | --- |
| `format` | `2` | `1` issues SHA-256 proof of work in the older format. |
| `protocols` | `["hashwx"]`, or `["rsw"]` when you pass `keypair` or `rsw` | Format 2 only. Any of `"hashwx"`, `"sha256-pow"`, `"instrumentation"` and the deprecated `"rsw"`. |
| `hashwxDifficulty` | `1_000_000` | Expected hashes per solve, across all sub-challenges. At most 1,000,000,000. |
| `hashwxChallengeCount` | `4` | Sub-challenges the difficulty is split into, from 1 to 64. More make [solve times](./hashwx.md#on-the-visitor-s-device) less random. |
| `hashwxNoncesPerHash` | `65_536` | Nonces covered by each generated hash function, at most 1,048,576. |
| `challengeCount` | `50` | SHA-256 puzzles per challenge, from 1 to 1,000. |
| `challengeSize` | `32` | SHA-256 salt length in hex characters, from 1 to 256. |
| `challengeDifficulty` | `4` | Required SHA-256 hash prefix length in hex characters, from 1 to 16. |
| `expiresMs` | `600_000` | Time to solve, 10 minutes. |
| `scope` | none | A string bound to the challenge. `validateChallenge` must pass the same one. |
| `extra` | none | An object embedded in the JWT. Anyone with the token can read it. |
| `instrumentation` | `false` | `true` or an object of [instrumentation options](#instrumentation-options). |
| `instrumentationGenerator` | `generateInstrumentation` | Async function that generates the script. |
| `behavior` | `false` | `true` or an object of [behavior options](#behavior-options). |
| `keypair`, `t`, `rsw` | none | Settings for the deprecated RSW protocol. |

Format 1 returns `{ challenge, token, expires, instrumentation? }`, and format 2 returns `{ token, format: 2, challenges, expires }`. Both add `behavior: true` when behavior scoring is on.

### Instrumentation options {.ref}

| Option | Default | Description |
| --- | --- | --- |
| `blockAutomatedBrowsers` | `false` | Fails solves from [automated browsers](./instrumentation.md#automated-browser-detection) with `instr_automated_browser`. |
| `detectAutomatedInteractions` | `false` | Adds `interaction_synthetic_clicks` and `interaction_synthetic_keydowns` to `riskFlags`. See [interaction detection](./instrumentation.md#interaction-detection). |
| `blockAutomatedInteractions` | `false` | Fails those solves with `instr_automated_interaction`, and turns on detection too. |
| `noWasm` | `false` | For SHA-256 challenges served to browsers without WebAssembly. Fails with `instr_wasm_available` if WebAssembly does compile, and adds the `wasm_fallback` risk flag otherwise. |
| `obfuscationLevel` | `5` | From 1 to 10. Levels 1 to 3 strip whitespace, 4 to 7 also encode strings and minify, and 8 to 10 run `javascript-obfuscator` when it is installed. |

### Behavior options {.ref}

| Option | Default | Description |
| --- | --- | --- |
| `block` | `false` | Fails `automated` verdicts with `behavior_automated`, and `no_interaction` verdicts with `behavior_no_interaction`. |
| `threshold` | `0.75` | Score from 0.1 to 1 at which the verdict becomes `automated`. |
| `strict` | `false` | Lifts the 0.6 cap on scores made only of weak flags. |
| `requireInteraction` | `true` | Fails `no_interaction` verdicts when `block` is on. [Invisible and floating widgets](./instrumentation.md#require-a-click-or-key-press) need it set to `false`. |
| `blockAgents` | `false` | `"identified"` fails agents detected with high confidence, and `"all"` fails every detected agent, with `behavior_agent`. |
| `allowVerifiedAgents` | `false` | Lets agents with a verified Web Bot Auth signature through `blockAgents`. |

### `validateChallenge(secret, body, options?)` {.ref}

Checks what the widget posted to your redeem route. `body` is the parsed JSON request body.

| Option | Default | Description |
| --- | --- | --- |
| `consumeNonce` | none | Records [redeemed challenges](#redeemed-challenges). Without it, a solved challenge can be redeemed again until it expires. |
| `scope` | none | Must match the challenge's scope. |
| `tokenTtlMs` | `1_200_000` | Token lifetime, 20 minutes. |
| `signToken` | `id:secret` | Function that receives `{ scope, expires, iat }` and returns your own token. The result then has no `tokenKey`. |
| `request` | none | The redeem request as `{ method, url, headers }`. See [request headers](#use-request-headers-as-agent-evidence). |
| `verifyWebBotAuth` | `false` | Verifies Web Bot Auth signatures on `request`. |
| `fetch` | global `fetch` | Used to download Web Bot Auth key directories. |
| `trustedSignatureAgents` | none | Extra signer origins to trust, such as `"https://agent.example.com"`. |
| `webBotAuthNonceCheck` | none | Rejects replayed Web Bot Auth signatures. |
| `webBotAuthAuthority` | host of `request.url` | Host that Web Bot Auth signatures must cover. |
| `behaviorReplayCheck` | none | Flags replayed behavior traces. |

On success, the result has these fields:

| Field | Description |
| --- | --- |
| `success` | `true`. |
| `token` | The token to send to the visitor. |
| `tokenKey` | The key to store. Missing when you pass `signToken`. |
| `expires` | When the token expires, in milliseconds since the epoch. |
| `scope` | The challenge's scope, or `null`. |
| `iat` | When the challenge was issued. |
| `riskFlags` | Signals that don't block on their own, such as `native_tamper` or `legacy_widget`. |
| `behavior` | The score, verdict, flags and agent, when behavior scoring is on. |
| `agent` | The detected agent, when behavior scoring is off and there is evidence. |
| `traits`, `touch`, `zone` | Stable browser traits as a JSON string, whether the device has a touch screen, and the time zone, when the browser check collected them. |

On failure, the result is `{ success: false, reason }`, and some failures carry an extra field:

| Failure | Extra field |
| --- | --- |
| Any browser check failure | `instr_error: true` |
| `instr_automated_browser`, `instr_automated_interaction` | `blockedBy`, the list of checks that failed. A block the widget reports itself has no `blockedBy` |
| Behavior failures | `behavior` |
| `nonce_store_error` | `error` |

Every `reason` is listed in [error codes](./error-codes.md).

### Lower-level exports {.ref}

These exports let you build your own pipeline.

| Export | Description |
| --- | --- |
| `generateInstrumentation(opts?)`, `verifyInstrumentationResult(meta, payload, now?)` | Generate an instrumentation script with its metadata, and check a result against that metadata. |
| `serializeBound`, `canonicalize`, `boundValues`, `MAX_BOUND_DATA` | Helpers for the data the instrumentation script binds into its result. |
| `detectAutomation(vector, opts?)` | Runs the automated browser checks on browser facts you collected yourself. `opts` takes `{ fontStackCount }`, the number of font stacks your probe measured. Returns `{ pass, checks, blockedBy, riskFlags }`. |
| `analyzeBehavior(trace, ctx?)` | Scores a behavior trace. `ctx` takes `{ replayed, strict, threshold }`. Returns `{ score, verdict, flags, signals, digest }`. |
| `BEHAVIOR_WEIGHTS`, `DEFAULT_BEHAVIOR_THRESHOLD`, `WEAK_CAP` | The flag weights, `0.75` and `0.6`. |
| `agentFromHeaders(headers)`, `agentFromTrace(trace)` | Agent evidence from request headers or from a behavior trace. |
| `summarizeAgent(evidence, verification?)` | Combines evidence and an optional Web Bot Auth result into the `agent` object, or `null`. |
| `verifyWebBotAuth(req, opts?)`, `parseSignatureAgent(value)` | Verify a Web Bot Auth signature, and parse a `Signature-Agent` header. |
| `hashwxReady()`, `setHashwxModule(module)` | Compile the HashWX module early, or supply one. See [HashWX](#format-2-hashwx). |
| `hashwxTarget`, `hashwxSeed`, `hashwxHash` | HashWX primitives. |
| `DEFAULT_HASHWX_DIFFICULTY`, `DEFAULT_HASHWX_CHALLENGE_COUNT`, `DEFAULT_HASHWX_NONCES_PER_HASH` | `1_000_000`, `4` and `65_536`. |
| `generateRswKeypair`, `serializeRswKeypair`, `deserializeRswKeypair`, `buildRswMinter` | Keys and minters for the deprecated RSW protocol. |

## Migration from `@cap.js/server` {#how-it-differs-from-cap-js-server}

`capjs-core` replaces `@cap.js/server`, which kept challenges and tokens in storage you configured. To migrate, replace the old challenge and redeem handlers with `generateChallenge` and `validateChallenge`, add a [`consumeNonce` and a token store](#replay-prevention), and change your form handler to look up `tokenKey` instead of calling the old library's token check.
