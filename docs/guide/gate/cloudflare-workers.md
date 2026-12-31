---
description: "Run Cap Gate as a Cloudflare Worker in front of any site on Cloudflare, or inside a Worker you already have."
---

# Cloudflare Workers

Cap Gate can run as a Worker on Cloudflare's network, in front of your origin. This works for any site that uses Cloudflare, wherever the origin is hosted, and you don't run any extra servers.

You'll need a site on Cloudflare with its DNS record set to **Proxied**, Node.js and a Cloudflare account that wrangler can log in to.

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

`main` points at the Worker that ships with the package, and the route sends every request for your domain through it. The `nodejs_compat` flag is required. A pattern covers only the host it names, so add a second route for `www.example.com/*` if you use it.

## Deployment {icon=brand-cloudflare}

Store the secret that signs visitors' passes, then deploy:

```bash
npx wrangler secret put CAP_GATE_SECRET
npx wrangler deploy
```

`wrangler secret put` asks for the value. Paste the output of `openssl rand -hex 32`, or another random string of at least 32 characters. If the Worker doesn't exist yet, wrangler offers to create it. Set the secret before you deploy, because without it the Worker answers every request to your site with an error.

Open your site in a browser. You'll see the verification page, and after it solves, your origin's page. Requests the gate allows continue to your origin as if the Worker wasn't there.

Then go through the [checks before you go live](./index.md#going-live). Two of them are different on Workers:

- A scraper that knows your origin's address can skip Cloudflare and the gate with it. Accept only [Cloudflare's IP ranges](https://www.cloudflare.com/ips/) in the origin's firewall, or connect the origin through a Cloudflare Tunnel.
- The free Workers plan covers [100,000 requests a day](https://developers.cloudflare.com/workers/platform/limits/#daily-requests), and every image and script on your site counts. After that, a route set to fail open sends visitors straight to your origin without a check, and one set to fail closed shows them an error. You choose which in the route's settings in the Cloudflare dashboard.

To take the gate out of the way, delete the route in the dashboard.

## Other origins

By default the Worker passes allowed requests on to the origin of the route. To send them somewhere else, like when the Worker runs on `workers.dev` in front of an app on another host, set `TARGET`:

```toml
[vars]
TARGET = "https://app.example.net"
```

## Settings

Every [environment variable](./options.md) works as a Worker variable under `[vars]`, apart from `CAP_GATE_SECRET_FILE`, `CAP_SITES_FILE` and the ones about listening and proxying, which are `BIND`, `SOCKET_MODE`, `TARGET_HOST` and `TARGET_INSECURE_SKIP_VERIFY`. Store `CAP_GATE_SECRET` and `CAP_SECRET` as Worker secrets. For [multiple sites](./index.md#multiple-sites), store the JSON map as a `CAP_SITES` secret instead of setting `CAP_SECRET`.

Workers can't read files, so `CAP_POLICY` takes the policy as YAML text instead of a path. This policy allows an API path and challenges everything else it can't identify:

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

export default capGateWorker({}, (request, env, ctx) => {
  return new Response("Hello");
});
```

The secret and other settings come from the Worker's variables. Options you pass in the first argument take precedence over them.

## Differences on Workers

The Worker serves the page, the widget and its WebAssembly itself. The only outside request it makes by default is the hourly refresh of the [bot feed](./policies.md#signed-bots).

Each Worker instance keeps its own memory. A solution can be redeemed once on each instance before it expires. Each redemption only lets the same visitor in again, and a scraper gets no more passes than it paid for. Pass budgets and rate limits are also counted per instance.
