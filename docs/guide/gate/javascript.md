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

Then generate a secret for signing passes with `openssl rand -hex 32` and put it in your app's environment as `CAP_GATE_SECRET`. Without a fixed secret, every visitor has to solve again after a restart, and separate processes don't accept each other's passes.

## Add the middleware

Add the gate before your routes and body parsers:

```js
import express from "express";
import { capGate } from "@cap.js/gate/node";

const app = express();
app.use(capGate({ secret: process.env.CAP_GATE_SECRET }));

app.get("/", (req, res) => res.send("Hello"));

app.listen(3000);
```

`capGate` takes the same options as the gate's [environment variables](./options.md#javascript-options), written as an object. `secret` is the only one you need to start.

## Check that it works

Start the app and open `http://localhost:3000` in a browser. You'll see the verification page, then "Hello" after it solves. `curl` gets the verification page too, because the default policy ends with a rule that challenges everyone and the gate treats `Accept: */*` as a page load.

A `fetch` or API request without a pass gets a 401 instead. To let API clients, health checks or webhooks through, [allow their paths in the policy](./policies.md#custom-policies).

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

Next.js middleware has to use the Node.js runtime, which needs Next.js 15.5 or newer. The edge runtime doesn't have the crypto functions the gate uses. To combine the gate with your own middleware in `middleware.js`, call the gate first and continue when it returns nothing:

```js
import { nextjs } from "@cap.js/gate/fetch";

const gate = nextjs({ secret: process.env.CAP_GATE_SECRET });

export async function middleware(request) {
  return (await gate(request)) ?? yourMiddleware(request);
}

export const config = { runtime: "nodejs" };
```

If the gate is your only middleware, export it directly with `export const middleware = gate`.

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
| No `ip` | None. The gate ignores `X-Real-IP` and `X-Forwarded-For`, because any client can send them. |
| Adapter on Cloudflare Workers | `CF-Connecting-IP` |
| Adapter on Vercel | `X-Real-IP` |
| `realIpHeader` set | Only that header, for other hosts that set their own |

## Policies in code

The `policy` option takes a path to a YAML file, YAML text, or an object in the same shape as the file. Objects can import the built-in rules:

```js
capGate({
  secret: process.env.CAP_GATE_SECRET,
  policy: {
    bots: [
      { import: "(cap)/ai-crawlers.yaml" },
      { name: "api", path_regex: "^/api/", action: "ALLOW" },
      { name: "browsers", user_agent_regex: "Mozilla", action: "CHALLENGE" },
    ],
  },
});
```

On runtimes without a filesystem, like edge functions, use YAML text or an object.

## Multiple processes

Each process tracks used challenges, pass budgets and rate limits in its own memory. With several processes, a solution can be redeemed once on each of them before it expires. Each redemption only lets the same visitor in again, and a scraper gets no more passes than it paid for.

The adapters read request bodies only for the gate's own `/.cap/` routes. Your body parser still sees the original stream on every other route.
