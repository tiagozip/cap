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

2. Build and deploy:

   ```bash
   npm run deploy
   ```

   This also creates the D1 tables. Wrangler prints the Worker's `workers.dev` URL when it's done.

3. Set the admin key, which is the dashboard password:

   ```bash
   npx wrangler secret put ADMIN_KEY
   ```

   Wrangler asks for the value. Generate one with `openssl rand -hex 24`.

4. Open the `workers.dev` URL and log in with the admin key.

To serve capd on your own domain, add a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) to the Worker.

## Updates

To update, pull the repository and run `npm install` and `npm run deploy` again. You don't need to set the admin key again.

## Local development

To run the Worker on your machine, put an admin key in `.dev.vars` and start the dev server:

```bash
cd workers && npm install
echo "ADMIN_KEY=$(openssl rand -hex 24)" > .dev.vars
npm run dev
```

`npm run dev` uses a local D1 database, separate from the one you deployed.

## Differences from Docker

Most of capd works the same on Workers.

| Feature | On Workers |
| --- | --- |
| Account protection | Not available. The **Accounts** pages don't work, and `/siteverify` answers an `account` check with `allow` and `available: false` |
| Webhook summaries | Not available. Webhooks send each event instead |
| Live mode on **Events** | Checks for new events every 4 seconds instead of using a WebSocket |
| `/swagger` API docs | Not served. The API is the same as on Docker |
| Migration from Docker | Not possible, so site keys, settings and events start empty |
| IP database settings | Turned off, because Cloudflare gives the Worker each visitor's country and ASN |
| Proxy header settings | Ignored. The IP, country and ASN always come from Cloudflare |
| Obfuscation levels 8 to 10 | Behave as level 7 |
| Obfuscation levels 4 to 10 | Skip minification, which doesn't affect solving |
| Version preview URLs | Turned off in `wrangler.jsonc` |

| Timing or limit | On Workers |
| --- | --- |
| Instance settings | Apply within 10 seconds |
| Key settings and lists | Apply within 5 seconds |
| `/siteverify` CORS origins | Apply within 60 seconds |
| Rate limits | On top of capd's own limits, Cloudflare allows 60 requests per 10 seconds from each IP, or 1,000 per 10 seconds for `/siteverify` |
| Background jobs | Event pruning, widget file updates, update checks and feeds run every 30 minutes |
| Webhook retries | 2, within about 5 seconds |
| Event exports | 20,000 rows instead of 100,000 |

Redeeming a solved challenge is also slower on Workers, and visitors far from the D1 database's primary region wait longer.
