---
description: "How to deploy capd to Cloudflare Workers with D1, update it, run it locally, and what works differently from the Docker image."
---

# Cloudflare Workers

capd can run on Cloudflare Workers with a D1 database instead of Docker and Valkey. It's the same code, with the same dashboard, site keys and `/siteverify` API, and you don't have a server or container to look after.

Workers support is **experimental**. If you find a bug, please [report it](https://github.com/tiagozip/cap/issues).

D1 runs a database's queries one at a time, so a busy site outgrows the database long before it outgrows the Worker. If you expect more than about 50 solves a second across all your site keys, use the [Docker image](./index.md) instead.

## Deployment

You need Node 22 or later, [Bun](https://bun.sh) to build the dashboard, and a Cloudflare account.

1. Clone the repository and install the Worker's dependencies:

   ```bash
   git clone https://github.com/tiagozip/cap.git
   cd cap/workers && npm install
   ```

2. Sign in to Cloudflare and create the database:

   ```bash
   npx wrangler login
   npx wrangler d1 create cap-workers
   ```

   The config already has this database, so answer no if Wrangler offers to add it.

3. Set the admin key, which is the dashboard password. Generate one with `openssl rand -hex 24` and paste it when Wrangler asks for the value:

   ```bash
   npx wrangler secret put ADMIN_KEY
   ```

   Wrangler asks whether to create a new Worker called `cap-workers`. Answer yes. capd can't start without an admin key, so the key has to be there before the first deploy.

4. Build and deploy:

   ```bash
   npm run deploy
   ```

   This also creates the D1 tables. Wrangler prints the Worker's `workers.dev` URL when it's done.

5. Open the `workers.dev` URL, log in with the admin key and create your first site key. In the [quickstart](../index.md#_2-add-the-widget), use the `workers.dev` URL as your capd URL.

To serve capd on your own domain, add a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) to the Worker.

## Updates

Pull the repository and deploy again. The admin key and your data stay:

```bash
git pull
npm install && npm run deploy
```

## Local development

To run the Worker on your machine, put an admin key in `.dev.vars` and start the dev server from the repository's root folder:

```bash
cd workers && npm install
echo "ADMIN_KEY=$(openssl rand -hex 24)" > .dev.vars
npm run dev
```

The dashboard is at `http://localhost:8787`. `npm run dev` uses a local D1 database, separate from the one you deployed.

## Differences from Docker

Most of capd works the same on Workers.

| Feature | On Workers |
| --- | --- |
| Account protection | Not available. The **Accounts** pages don't work, and `/siteverify` answers an `account` check with `allow` and `available: false` |
| Webhook summaries | Not available. Webhooks send each event instead |
| Live mode on **Events** | Checks for new events every 4 seconds instead of using a WebSocket |
| `/swagger` API docs | Not served. The API is the same as on Docker |
| Migration from Docker | Not possible, so site keys, settings and events start empty |
| IP database settings | Turned off, because Cloudflare gives the Worker each visitor's country and ASN, the number of their internet provider |
| Proxy header settings | Ignored. The IP, country and ASN always come from Cloudflare |
| Obfuscation levels 8 to 10 | Behave as level 7 |
| Version preview URLs | Turned off in `wrangler.jsonc` |

| Timing or limit | On Workers |
| --- | --- |
| Instance settings | Apply within 10 seconds |
| Key settings and lists | Apply within 5 seconds |
| `/siteverify` CORS origins | Apply within 60 seconds |
| Rate limits | On top of capd's own limits, Cloudflare allows 60 requests per 10 seconds from each IP, and `/siteverify` has no limit |
| Background jobs | Event pruning, widget file updates, update checks and feeds run every 30 minutes |
| Webhook retries | 2, within about 5 seconds |
| Event exports | 20,000 rows instead of 100,000, as CSV or NDJSON |

Redeeming a solved challenge is also slower on Workers, and visitors far from the D1 database's primary region wait longer.
