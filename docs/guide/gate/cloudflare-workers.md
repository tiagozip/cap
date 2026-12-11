---
description: "Run Cap Gate as a Cloudflare Worker in front of any site on Cloudflare, or inside a Worker you already have."
---

# Cloudflare Workers

Cap Gate can run as a Worker on Cloudflare's network, in front of your origin. This works for any site that uses Cloudflare, wherever the origin is hosted, and you don't run any extra servers.

You'll need a site on Cloudflare, Node.js and a Cloudflare account that wrangler can log in to.

## Create the project

Make a folder for the Worker and install the gate in it:

```bash
mkdir cap-gate && cd cap-gate
npm i @cap.js/gate
```

## Configure the Worker

Create a `wrangler.toml` in the folder. Replace `example.com` with your domain in both places:

```toml
name = "cap-gate"
main = "node_modules/@cap.js/gate/src/worker.js"
compatibility_date = "2026-11-01"
compatibility_flags = ["nodejs_compat"]

routes = [{ pattern = "example.com/*", zone_name = "example.com" }]
```

`main` points at the Worker that ships with the package, and the route sends every request for your domain through it. The `nodejs_compat` flag is required.

## Deployment {icon=brand-cloudflare}

Store the secret that signs visitors' passes, then deploy:

```bash
npx wrangler secret put CAP_GATE_SECRET
npx wrangler deploy
```

`wrangler secret put` asks for the value. Paste a long random string, such as the output of `openssl rand -hex 32`.

Open your site in a browser. You'll see the verification page, and after it solves, your origin's page. Requests the gate allows continue to your origin as if the Worker wasn't there.

## Other origins

By default the Worker passes allowed requests on to the origin of the route. To send them somewhere else, like when the Worker runs on `workers.dev` in front of an app on another host, set `TARGET`:

```toml
[vars]
TARGET = "https://app.example.net"
```

## Settings

Every [environment variable](./options.md) works as a Worker variable under `[vars]`, apart from the ones about listening and proxying, like `BIND` and `TARGET_INSECURE_SKIP_VERIFY`. Keep `CAP_GATE_SECRET` and `CAP_SECRET` as secrets, not variables.

Workers can't read files, so `CAP_POLICY` takes the policy as YAML text instead of a path. This policy allows an API path and challenges browsers everywhere else:

```toml
[vars]
CAP_POLICY = """
bots:
  - import: (cap)/bad-clients.yaml
  - import: (cap)/ai-crawlers.yaml
  - import: (cap)/search-engines.yaml
  - import: (cap)/well-known.yaml
  - name: api
    path_regex: ^/api/
    action: ALLOW
  - name: everyone
    path_regex: .*
    action: CHALLENGE
"""
```

The Worker reads the visitor's address from `CF-Connecting-IP`. IP rules and the search engine checks work without any setup.

## Existing Workers

If you already have a Worker, wrap its handler with `capGateWorker`. The handler runs only for requests the gate allows:

```js
import { capGateWorker } from "@cap.js/gate/worker";

export default capGateWorker({ secret: "..." }, (request, env, ctx) => {
  return new Response("Hello");
});
```

Options you pass in code take precedence over Worker variables.

## Differences on Workers

The Worker serves the page, the widget and its WebAssembly itself. Nothing is fetched from your origin or from other hosts.

Each Worker instance keeps its own memory. A solution can be redeemed once on each instance before it expires. Each redemption only lets the same visitor in again, and a scraper gets no more passes than it paid for. Pass budgets and rate limits are also counted per instance.
