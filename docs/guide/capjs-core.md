---
outline: [2, 3]
description: "Check Cap solves in your own JavaScript server with capjs-core: a runnable quickstart, storage for Redis, Postgres and D1, and every option and return value."
---

# Core library

`capjs-core` creates and verifies Cap challenges inside your own JavaScript server, so you don't run a separate Cap server. It works on Node, Bun, Cloudflare Workers and Lambda. The library keeps no state of its own, because each challenge is a signed token that carries everything needed to check it.

You store used challenges and issued tokens yourself, and you rate-limit the routes. [capd](./capd/index.md) is built on this library and does both for you, with a dashboard, analytics and rules.

## Install

```sh
npm i capjs-core
```

On Cloudflare Workers, the library also needs [a compatibility flag](#cloudflare-workers).

## Quickstart

You'll protect a signup form with an Express server that has three routes. `/cap/challenge` creates a challenge, `/cap/redeem` checks the widget's solution and issues a token, and `/signup` checks that token before it accepts the form.

1. In an empty folder, install the packages and generate a secret. Every process that issues or verifies challenges must use the same secret, and it has to be at least 16 bytes long.

   ```sh
   npm init -y
   npm i capjs-core express
   echo "CAP_SECRET=$(openssl rand -hex 32)" > .env
   ```

2. Save the server as `server.mjs`:

   ```js
   import { createHash } from "node:crypto";
   import { generateChallenge, validateChallenge } from "capjs-core";
   import express from "express";

   const SECRET = process.env.CAP_SECRET;
   const redeemed = new Set();
   const tokens = new Map();

   const consumeNonce = async (signature) => {
     if (redeemed.has(signature)) return false;
     redeemed.add(signature);
     return true;
   };

   const saveToken = async (tokenKey, expires) => {
     tokens.set(tokenKey, expires);
   };

   const takeToken = async (tokenKey) => {
     const expires = tokens.get(tokenKey);
     tokens.delete(tokenKey);
     return expires > Date.now();
   };

   const verifyToken = async (token) => {
     const [id, secret] = String(token ?? "").split(":");
     if (!id || !secret) return false;
     const hash = createHash("sha256").update(secret).digest("hex");
     return takeToken(`${id}:${hash}`);
   };

   const app = express();
   app.use(express.static("public"));
   app.use(express.json());
   app.use(express.urlencoded({ extended: false }));

   app.post("/cap/challenge", async (req, res) => {
     res.json(await generateChallenge(SECRET, { instrumentation: true }));
   });

   app.post("/cap/redeem", async (req, res) => {
     const result = await validateChallenge(SECRET, req.body, { consumeNonce });
     if (!result.success) {
       console.warn("Cap solve failed", result);
       return res.status(403).json({ success: false, reason: result.reason });
     }
     await saveToken(result.tokenKey, result.expires);
     res.json({ success: true, token: result.token, expires: result.expires });
   });

   app.post("/signup", async (req, res) => {
     if (!(await verifyToken(req.body?.["cap-token"]))) {
       return res.status(403).send("Captcha check failed");
     }
     res.send("Signed up");
   });

   app.listen(3000);
   ```

3. Save the form as `public/index.html`. The widget's endpoint is the part of the path that the two Cap routes share, with a slash at the end:

   ```html
   <!doctype html>
   <script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>

   <form action="/signup" method="POST">
     <cap-widget required data-cap-api-endpoint="/cap/"></cap-widget>
     <button type="submit">Sign up</button>
   </form>
   ```

4. Start the server and open `http://localhost:3000`:

   ```sh
   node --env-file=.env server.mjs
   ```

   Solve the widget and submit the form, and you get `Signed up`. The widget put its token in a hidden `cap-token` field.

5. Send the same request without a token, the way a bot that skips the widget would. It has to be refused:

   ```sh
   curl -X POST http://localhost:3000/signup
   ```

   ```txt
   Captcha check failed
   ```

`/cap/redeem` sends the browser only the `reason`. A failed result can also list the checks that caught the visitor, so log it on your server and don't return it.

## Storage for production {#replay-prevention}

The quickstart keeps everything in memory, which only works for one process, and its set and map keep growing. In production, replace `consumeNonce`, `saveToken` and `takeToken` with versions that use a database all your processes share.

### Redeemed challenges

`validateChallenge` calls `consumeNonce(signature, ttlMs)` so that a solved challenge can't be redeemed twice. Return `true` if the signature is new and `false` if you have seen it before. You can delete it after `ttlMs`, the time left until the challenge expires.

The library calls it after the computation checks out and before it reads the browser check. A request with a wrong solution can't use up a visitor's challenge, and a failed browser check can't be retried on the same one. If `consumeNonce` throws, the solve fails with `nonce_store_error`.

### Tokens {#verifying-tokens}

A successful result has a `token` for the visitor and a `tokenKey` for you. The token has the form `id:secret`, and `tokenKey` is `id:` followed by the SHA-256 hex digest of `secret`, so someone who reads your database can't use what's in it. Tokens expire 20 minutes after the redeem by default.

`verifyToken` in the quickstart works out the key from the submitted token. `takeToken` then has to find and delete it in one step, so that two requests with the same token can't both pass.

### Redis, Postgres and D1

::: code-group

```js [ioredis]
const consumeNonce = async (signature, ttlMs) =>
  (await redis.set(`cap:nonce:${signature}`, "1", "PX", ttlMs, "NX")) === "OK";

const saveToken = (tokenKey, expires) =>
  redis.set(`cap:token:${tokenKey}`, "1", "PXAT", expires);

const takeToken = async (tokenKey) =>
  (await redis.getdel(`cap:token:${tokenKey}`)) === "1";
```

```js [node-redis]
const consumeNonce = async (signature, ttlMs) =>
  (await redis.set(`cap:nonce:${signature}`, "1", { NX: true, PX: ttlMs })) === "OK";

const saveToken = (tokenKey, expires) =>
  redis.set(`cap:token:${tokenKey}`, "1", { PXAT: expires });

const takeToken = async (tokenKey) =>
  (await redis.getDel(`cap:token:${tokenKey}`)) === "1";
```

```js [Postgres.js]
const consumeNonce = async (signature, ttlMs) => {
  const { count } = await sql`
    INSERT INTO cap_nonces (signature, expires_at)
    VALUES (${signature}, ${new Date(Date.now() + ttlMs)})
    ON CONFLICT DO NOTHING`;
  return count === 1;
};

const saveToken = (tokenKey, expires) => sql`
  INSERT INTO cap_tokens (token_key, expires_at)
  VALUES (${tokenKey}, ${new Date(expires)})`;

const takeToken = async (tokenKey) => {
  const [row] = await sql`
    DELETE FROM cap_tokens WHERE token_key = ${tokenKey}
    RETURNING expires_at > now() AS valid`;
  return row?.valid === true;
};
```

```js [Cloudflare D1]
const consumeNonce = async (signature, ttlMs) => {
  const { meta } = await env.DB.prepare(
    "INSERT OR IGNORE INTO cap_nonces (signature, expires_at) VALUES (?, ?)",
  )
    .bind(signature, Date.now() + ttlMs)
    .run();
  return meta.changes === 1;
};

const saveToken = (tokenKey, expires) =>
  env.DB.prepare("INSERT INTO cap_tokens (token_key, expires_at) VALUES (?, ?)")
    .bind(tokenKey, expires)
    .run();

const takeToken = async (tokenKey) => {
  const expires = await env.DB.prepare(
    "DELETE FROM cap_tokens WHERE token_key = ? RETURNING expires_at",
  )
    .bind(tokenKey)
    .first("expires_at");
  return expires > Date.now();
};
```

:::

Redis removes expired entries on its own, and these commands need Redis 6.2 or later. For Postgres and D1, create these tables and delete rows past `expires_at` on a schedule:

::: code-group

```sql [Postgres]
CREATE TABLE cap_nonces (signature text PRIMARY KEY, expires_at timestamptz NOT NULL);
CREATE TABLE cap_tokens (token_key text PRIMARY KEY, expires_at timestamptz NOT NULL);
```

```sql [D1]
CREATE TABLE cap_nonces (signature TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE cap_tokens (token_key TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
```

:::

Workers KV doesn't fit here. It has no atomic write, so two requests that arrive together can both use the same challenge or token.

## Separate forms {#scope}

Without a `scope`, a token solved on your newsletter form also passes on your login form. A scope is a string you choose that ties a challenge to one form. Give each form its own widget endpoint, such as `/cap/login/`, and use the same scope in all three routes:

```js
const SCOPES = new Set(["login", "newsletter"]);

app.post("/cap/:scope/challenge", async (req, res) => {
  const { scope } = req.params;
  if (!SCOPES.has(scope)) return res.sendStatus(404);
  res.json(await generateChallenge(SECRET, { scope, instrumentation: true }));
});

app.post("/cap/:scope/redeem", async (req, res) => {
  const { scope } = req.params;
  if (!SCOPES.has(scope)) return res.sendStatus(404);
  const result = await validateChallenge(SECRET, req.body, { scope, consumeNonce });
  if (!result.success) {
    return res.status(403).json({ success: false, reason: result.reason });
  }
  await saveToken(`${scope}:${result.tokenKey}`, result.expires);
  res.json({ success: true, token: result.token, expires: result.expires });
});
```

In the login handler, look the token up under `login:` too, by changing the last line of `verifyToken` to ``return takeToken(`login:${id}:${hash}`)``. `validateChallenge` only compares scopes when you pass one, so a redeem route that leaves `scope` out accepts a challenge from any form.

## Cloudflare Workers

Add the `nodejs_compat` compatibility flag, because the library uses `node:crypto` and `node:zlib`:

```json [wrangler.json]
{
  "compatibility_flags": ["nodejs_compat"]
}
```

The `javascript-obfuscator` package can't run on Workers, so the Workers build leaves it out, and obfuscation levels 8 to 10 work like level 7.

In `capjs-core` 0.1.26 and older, creating a challenge with instrumentation fails on Workers with `__filename is not defined`, because the library loads `esbuild`. Point `esbuild` at a file that throws, and the library skips it:

::: code-group

```json [wrangler.json]
{
  "compatibility_flags": ["nodejs_compat"],
  "alias": { "esbuild": "./src/unavailable.js" }
}
```

```js [src/unavailable.js]
throw new Error("not available on Workers");
```

:::

## HashWX {#format-2-hashwx}

The visitor's browser does a small [HashWX](./hashwx.md) computation for each challenge by default, the same as with new capd keys. HashWX needs widget 0.1.58 or later, so update a pinned widget before you update the library.

| Format | How to get it | Computation |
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

`instrumentation: true` adds a [browser check](./instrumentation.md), a generated script that only gives the right answer in a real browser page. It's off by default in the library, and without it a script with no browser can solve your challenges. To change its settings, pass an object of [instrumentation options](#instrumentation-options) in place of `true`, such as `{ blockAutomatedBrowsers: true, obfuscationLevel: 3 }`.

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

A solve with no behavior trace fails with `behavior_missing`. [Widgets from earlier releases](./instrumentation.md#widgets-from-earlier-releases) and widgets in [isolated frames](./widget.md#pages-with-an-html-injection-bug) can't record a trace, so they pass with the `bh_missing` behavior flag when the policy only scores. When it blocks or blocks agents, they fail with `instr_widget_outdated` or `instr_isolated`.

### Request headers as agent evidence {#use-request-headers-as-agent-evidence}

To identify agents from the `User-Agent` and `Signature-Agent` headers too, pass the redeem request to `validateChallenge`:

```js
const result = await validateChallenge(SECRET, req.body, {
  consumeNonce,
  request: {
    method: req.method,
    url: `https://example.com${req.originalUrl}`,
    headers: req.headers,
  },
  verifyWebBotAuth: true,
});
```

`url` must be the full public URL, because agents sign the host in it. [Web Bot Auth](https://datatracker.ietf.org/doc/draft-meunier-web-bot-auth-architecture/) is a proposed standard for those signatures. With `verifyWebBotAuth: true`, a `Signature-Agent` header is checked against the agent's key directory. Only the signers Cap knows and the origins in `trustedSignatureAgents` are trusted. If a proxy rewrites `url` to an internal address, pass your public host as `webBotAuthAuthority`.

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
| `format` | `2` | `1` issues SHA-256 puzzles in the older format. |
| `protocols` | `["hashwx"]`, or `["rsw"]` when you pass `keypair` or `rsw` | Format 2 only. Any of `"hashwx"`, `"sha256-pow"`, `"instrumentation"` and the deprecated `"rsw"`. |
| `hashwxDifficulty` | `1_000_000` | Expected hashes per solve, across all sub-challenges. At most 1,000,000,000. |
| `hashwxChallengeCount` | `4` | Sub-challenges the difficulty is split into, from 1 to 64. More make [solve times](./hashwx.md#on-the-visitor-s-device) less random. |
| `hashwxNoncesPerHash` | `65_536` | Nonces covered by each generated hash function, at most 1,048,576. |
| `challengeCount` | `50` | SHA-256 puzzles per challenge, from 1 to 1,000. |
| `challengeSize` | `32` | SHA-256 salt length in hex characters, from 1 to 256. |
| `challengeDifficulty` | `4` | Required SHA-256 hash prefix length in hex characters, from 1 to 16. |
| `expiresMs` | `600_000` | Time to solve, 10 minutes. |
| `scope` | none | A string that ties the challenge to [one form](#scope). Pass the same one to `validateChallenge`. |
| `extra` | none | An object embedded in the challenge token, a JWT that the visitor can read. `validateChallenge` doesn't return it. |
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
| `compress` | `true` | Compresses the browser's answer before sending it. Set it to `false` if you verify somewhere without Node's `zlib`, such as in a browser. |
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
| `consumeNonce` | none | Function that records [redeemed challenges](#redeemed-challenges). Without it, a solved challenge can be redeemed again until it expires. |
| `scope` | none | Fails with `scope_mismatch` unless the challenge has the same scope. Without it, any scope is accepted. |
| `tokenTtlMs` | `1_200_000` | Token lifetime, 20 minutes. |
| `signToken` | `id:secret` | Function that receives `{ scope, expires, iat }` and returns your own token, such as a signed JWT. The result then has no `tokenKey`, and making each token work only once is up to you. |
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
| `flagDetails` | What each failed browser check found, keyed by flag, such as `{ stealth_descriptors: "redefined: navigator.webdriver" }`. |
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

`capjs-core` replaces `@cap.js/server`, which kept challenges and tokens in storage you configured. To migrate, replace the old challenge and redeem handlers with `generateChallenge` and `validateChallenge`, add [storage for used challenges and tokens](#replay-prevention), and change your form handler to call [`verifyToken`](#quickstart) instead of the old library's token check.
