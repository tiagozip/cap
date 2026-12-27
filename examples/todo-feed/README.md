# Todo feed example

A small Bun todo app that signs people in through Cap and publishes its banned accounts as a [feed](../../docs/guide/capd/feeds-and-syncing.md). The feed only answers requests that carry a valid `cap-signature`, and the page lists every request it got with the reason it served or refused it.

## Run it

You need a capd with account checks turned on for the key's project, in enforce mode. Feeds must use https, so for a local run turn on **Let webhooks and feeds reach private addresses** under **Instance settings > Network**.

1. Create a site key and note its secret.
2. In the project's settings, add a feed with the URL `http://localhost:3002/feed.txt`, format "One entry per line", entries "User IDs" and action "Block". Copy the signing secret Cap shows once.
3. Start the example:

```sh
bun install
CAP_ENDPOINT=http://localhost:3000 CAP_SITE_KEY=<site key> CAP_SECRET=<secret> FEED_SECRET=<feed secret> bun dev
```

4. Open http://localhost:3002 and sign in as `alice@example.com` or `bob@example.com` with `password123`.

## Try it

Ban Bob, then press Run now on the feed in Cap. The request log shows Cap's fetch as served, and Bob can no longer sign in. The three buttons above the log send a request with no signature, a forged one and one from an hour ago, and the feed refuses each of them.

## How the check works

Cap sends `cap-signature: t=<unix seconds>,v1=<hex>` on every fetch, where `v1` is the HMAC-SHA256 of `<t>.GET <feed url>` keyed with the feed's secret. `checkSignature` in `server.ts` recomputes it against the URL the feed was registered with, compares it in constant time and rejects timestamps more than five minutes off. If Cap can't reach a request URL you expect, set `FEED_URL` to the exact URL you gave Cap.
