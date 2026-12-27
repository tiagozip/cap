---
description: "Add Cap Gate to a JavaScript app as middleware, with adapters for Express, Fastify, Koa, Hono, Elysia, Bun, Deno, Next.js, Nuxt, SvelteKit and Astro."
---

# JavaScript frameworks

In a JavaScript app, the gate runs inside your app as middleware. There's no extra process to deploy, and the page, widget and WebAssembly are bundled in the package.

This guide adds the gate to an Express app. Every other framework has an [adapter](#other-frameworks) that takes the same options.

## Install the package

Install the gate in your app's folder:

```bash
npm i @cap.js/gate
```

Then generate a secret for signing passes with `openssl rand -hex 32` and put it in your app's environment as `CAP_GATE_SECRET`. The gate throws if it's shorter than 32 characters. Without a fixed secret, every visitor has to solve again after a restart, and separate processes don't accept each other's passes.

## Add the middleware

Add the gate before your routes and body parsers:

```js
import express from "express";
import { capGate } from "@cap.js/gate/node";

const app = express();
app.use(
  capGate({
    secret: process.env.CAP_GATE_SECRET,
    log: (level, message) => level !== "debug" && console.log(level, message),
  }),
);

app.get("/", (req, res) => res.send("Hello"));

app.listen(3000);
```

`capGate` takes the same options as the gate's [environment variables](./options.md#javascript-options), written as an object. `secret` is the only one you need to start. The gate prints nothing without `log`, and that's where it warns you about a missing secret or a policy rule it had to skip.

If your app runs behind nginx, a load balancer or another proxy, the proxy has to set `X-Real-IP` itself. Otherwise a visitor can send the header and pass as a search engine. The [proxy configs](./reverse-proxy.md#behind-another-proxy) for the standalone setup do this.

## Check that it works

Start the app and open `http://localhost:3000` in a browser. You'll see the verification page, then "Hello" after it solves. `curl` gets the verification page too, because the default policy ends with a rule that challenges everyone and the gate treats `Accept: */*` as a page load.

A form post, or a browser `fetch` without a pass, gets a 401 instead. To let API clients, health checks or webhooks through, [allow their paths in the policy](./policies.md#custom-policies), then go through the other [checks before you go live](./index.md#going-live).

## Other frameworks

Every adapter takes the same options object. Node adapters come from `@cap.js/gate/node`, and adapters for fetch-based runtimes come from `@cap.js/gate/fetch`.

| Framework | Import | Where it goes |
| --- | --- | --- |
| Express | `capGate` from `/node` | `app.use(capGate(options))` |
| Fastify | `fastify` from `/node` | `await app.register(fastify(options))` |
| Koa | `koa` from `/node` | `app.use(koa(options))` |
| NestJS | The Express or Fastify adapter | Use the one that matches your platform. |
| `node:http` | `capGate` from `/node` | Call `gate(req, res, next)` at the top of your request handler. |
| Nuxt, Nitro, h3 | `h3` from `/node` | `export default defineEventHandler(h3(options))` in `server/middleware/cap-gate.js` |
| Hono | `hono` from `/fetch` | `app.use(hono(options))` |
| Elysia | `elysia` from `/fetch` | `app.onRequest(elysia(options))` |
| `Bun.serve`, `Deno.serve` | `withCapGate` from `/fetch` | Wrap your handler: `fetch: withCapGate(handler, options)` |
| SvelteKit | `sveltekit` from `/fetch` | `export const handle = sveltekit(options)` in `src/hooks.server.js` |
| Astro | `astro` from `/fetch` | `export const onRequest = astro(options)` in `src/middleware.js` |
| Next.js | `nextjs` from `/fetch` | See [Next.js](#next-js) below. |

A few frameworks need more than the line in the table:

- Deno imports the package as `npm:@cap.js/gate/fetch` and needs `--allow-net --allow-env`. The same code runs on Deno Deploy and Netlify Edge Functions.
- Astro needs server output, because middleware doesn't run on prerendered pages.
- SvelteKit's and Astro's `sequence` helpers take the gate like any other handler.

## Next.js {icon=brand-nextjs}

The gate needs the Node.js runtime, because the edge runtime doesn't have the crypto functions it uses. Next.js 16 runs `proxy.js` on Node.js, and Next.js 15.5 can run `middleware.js` on it. Put the file next to your `app` folder:

::: code-group

```js [proxy.js, Next.js 16]
import { nextjs } from "@cap.js/gate/fetch";

const gate = nextjs({
  secret: process.env.CAP_GATE_SECRET,
  realIpHeader: "x-real-ip",
});

export async function proxy(request) {
  return gate(request);
}
```

```js [middleware.js, Next.js 15.5]
import { nextjs } from "@cap.js/gate/fetch";

const gate = nextjs({
  secret: process.env.CAP_GATE_SECRET,
  realIpHeader: "x-real-ip",
});

export async function middleware(request) {
  return gate(request);
}

export const config = { runtime: "nodejs" };
```

:::

Next.js doesn't tell the gate the visitor's address outside Vercel. `realIpHeader` names the header to read it from, so your proxy has to set `X-Real-IP` on every request. Leave the option out on Vercel, and when visitors connect to Next.js directly, since they could send the header themselves. Without an address the gate can't recognize search engines and challenges them.

To combine the gate with a handler of your own, run yours when the gate returns nothing, with `return (await gate(request)) ?? yourHandler(request)`. If you export a `matcher`, it has to include `/.cap/` and every page you want checked.

## Other runtimes

`createGate` works in any runtime with the standard `Request` and `Response`. Call `handle` for each request:

```js
import { createGate } from "@cap.js/gate";

const gate = await createGate({ secret: process.env.CAP_GATE_SECRET });

const response = await gate.handle(request, { ip: clientAddress });
if (response) return response;
```

`handle` resolves to a `Response` when the gate answers the request itself, like with the verification page or a 403. It resolves to `null` when the request may continue to your app.

Pass the visitor's address as `ip` so the [policy](./policies.md) can match IP ranges. How the gate finds the address depends on what you pass:

| Setup | Address the gate uses |
| --- | --- |
| `ip` is the visitor's address | That address |
| `ip` is a private proxy address | `X-Real-IP` or `X-Forwarded-For` |
| No `ip` | None. The gate ignores `X-Real-IP` and `X-Forwarded-For`, because any client can send them, and challenges search engines because it can't verify them. |
| Adapter on Cloudflare Workers | `CF-Connecting-IP` |
| Adapter on Vercel | `X-Real-IP` |
| `realIpHeader` set, and `ip` is missing or a trusted proxy | Only that header, for other hosts that set their own |

## WebSockets

Node sends WebSocket upgrades to the server's `upgrade` event, so Express, Fastify and Koa middleware never sees them. If you accept WebSockets, check each one before you hand it to your WebSocket library. This example uses `ws`:

```js
import { WebSocketServer } from "ws";

const gate = capGate({ secret: process.env.CAP_GATE_SECRET });
app.use(gate);

const server = app.listen(3000);
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", async (req, socket, head) => {
  if (!(await gate.allowUpgrade(req, socket))) return;
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});
```

`allowUpgrade` resolves to `true` for a visitor who may continue. Otherwise it answers with an error status, closes the connection and resolves to `false`. With Fastify or Koa, call it on a `capGate` made with the same options.

A gate that runs as a [reverse proxy](./reverse-proxy.md) checks WebSockets on its own.

## Policies in code

The `policy` option takes a path to a YAML file, YAML text, or an object in the same shape as the file. Objects can import the built-in rules:

```js
capGate({
  secret: process.env.CAP_GATE_SECRET,
  policy: {
    bots: [
      { name: "api", path_regex: "^/api/", action: "ALLOW" },
      { import: "(cap)/search-engines.yaml" },
      { import: "(cap)/well-known.yaml" },
      { name: "everyone", path_regex: ".*", action: "CHALLENGE" },
    ],
  },
});
```

Your policy replaces the default one, so keep the last rule. Without it, requests that no rule matches pass without a check.

On runtimes without a filesystem, like edge functions, use YAML text or an object.

## Multiple processes

Each process tracks used challenges, pass budgets and rate limits in its own memory. With several processes, a solution can be redeemed once on each of them before it expires. Each redemption only lets the same visitor in again, and a scraper gets no more passes than it paid for.

The adapters read request bodies only for the gate's own `/.cap/` routes. Your body parser still sees the original stream on every other route.
