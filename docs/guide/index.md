---
outline: [2, 3]
description: "Run capd with Docker, create a site key, protect a form with the Cap widget, verify its tokens and check that it works."
---

# Quickstart

Cap consists of the widget, which solves a challenge in your visitor's browser and gives you a token as proof; and capd, which issues the challenges and verifies the tokens.

## 1. Set up capd

You'll need Docker with Compose 2.24 or later. You can also deploy capd on [Railway](https://railway.com/deploy/cap-1?referralCode=93HYBZ&utm_medium=integration&utm_source=template&utm_campaign=generic), or run it without a server on [Cloudflare Workers](./capd/workers.md).

If you can't run a standalone service, you can also issue and check challenges inside your own backend (without a dashboard, analytics or rate limiting) using the [core library](./capjs-core.md).

1. In an empty folder, download the compose file, generate an admin key and start the containers.
 
    Capd can store its data in [DuckDB](./capd/index.md#analytics-storage) (simpler, lighter) or [ClickHouse](./capd/index.md#analytics-storage) (more scalable).

   ::: code-group

   ```bash [DuckDB]
   curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/tiagozip/cap/main/capd/docker-compose.duckdb.yml
   echo "ADMIN_KEY=$(openssl rand -hex 24)" > .env
   docker compose up -d
   ```

   ```bash [ClickHouse]
   curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/tiagozip/cap/main/capd/docker-compose.yml
   echo "ADMIN_KEY=$(openssl rand -hex 24)" > .env
   docker compose up -d
   ```

   :::

   If port 3000 is taken, set `CAP_PORT=3001` (or any other port) in `.env` and use that in the steps below.

2. Open `http://localhost:3000` and sign in with the `ADMIN_KEY` from `.env`, which is the dashboard password.

3. Click **Create site key** and give your key a **Name**. We recommend keeping the balanced protection level.

    We also recommend making sure your server [acts on flags](#act-on-flags), but that's optional. Cap will block most malicious bots by default.

4. Copy the **Site key** and the **Secret key** from the next screen, or click **Copy as .env** to get them as `CAP_SITE_KEY` and `CAP_SECRET`.

## 2. Add the widget

Put the widget inside the form you want to protect. On a plain HTML page, load the script from the CDN. In a framework, install it with `npm i cap-widget` and import it once.

You can also get a token [programmatically](/guide/invisible) if you want to.

::: code-group

```html [HTML]
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>

<form action="/submit" method="POST">
  <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Submit</button>
</form>
```

```jsx [React]
import "cap-widget";

export default function Form() {
  return (
    <form action="/submit" method="POST">
      <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/" />
      <button type="submit">Submit</button>
    </form>
  );
}
```

```vue [Vue]
<script setup>
import "cap-widget";
</script>

<template>
  <form action="/submit" method="POST">
    <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/" />
    <button type="submit">Submit</button>
  </form>
</template>
```

```svelte [Svelte]
<script>
  import "cap-widget";
</script>

<form action="/submit" method="POST">
  <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Submit</button>
</form>
```

:::

The endpoint is your capd URL followed by the site key, so `http://localhost:3000/<site-key>/` while you test locally. With `required`, the browser won't submit the form until the widget is solved.

A solved widget adds the token to the form as a hidden `cap-token` field. If you send the form with JavaScript instead, [listen for the `solve` event](./widget.md#get-the-token-in-javascript). The widget also works in [Solid, Qwik, Astro and other frameworks](./widget.md#frameworks).

## 3. Verify the token

Before your server acts on the form, send the `cap-token` field to capd's `/siteverify` endpoint together with the secret key:

::: code-group

```js [fetch]
const res = await fetch("https://cap.example.com/<site-key>/siteverify", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ secret: "<secret>", response: token }),
});
const { success } = await res.json();
```

```py [python]
import requests

success = requests.post(
    "https://cap.example.com/<site-key>/siteverify",
    json={"secret": "<secret>", "response": token},
).json()["success"]
```

```php [php]
$res = file_get_contents("https://cap.example.com/<site-key>/siteverify", false, stream_context_create([
  "http" => [
    "method" => "POST",
    "header" => "Content-Type: application/json",
    "content" => json_encode(["secret" => "<secret>", "response" => $token]),
  ],
]));
$success = json_decode($res, true)["success"] ?? false;
```

```sh [curl]
curl -X POST "https://cap.example.com/<site-key>/siteverify" \
  -H "Content-Type: application/json" \
  -d '{"secret": "<secret>", "response": "<token>"}'
```

:::

::: warning
`<secret>` is the site key's secret, which starts with `sk-`. It isn't your `ADMIN_KEY`.
:::

A valid token returns `{ "success": true }`, along with `riskFlags`, `behavior`, `agent` or `rules` when Cap has something to say about the visitor. Each token works once, within 2 hours of the solve. A failed check returns `success: false` and an [error](./error-codes.md#siteverify).

`/siteverify` takes the same `secret` and `response` fields as reCAPTCHA, so if you're moving from it, you only need to change the URL.

### Acting on flagged visitors {#act-on-flags}

On a Relaxed or Balanced key, `success` is also `true` for bots that Cap only flagged. You can see why by reading `riskFlags`, such as `chrome_runtime_forged` for a browser with a stealth plugin:

```js
const { success, riskFlags = [] } = await res.json();

if (!success) return reject();
if (riskFlags.length) return holdForReview(riskFlags);
accept();
```

These might still flag some real visitors (for example when an extension changes their browser), so we recommend holding submissions for review or asking for email confirmations instead of refusing it. To have Cap refuse bots itself, set the key to **Strict** on its **Protection** page.

## 4. Put it online

- Give capd a public HTTPS URL with [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) or [your reverse proxy](./capd/index.md#public-access), and use it in the widget's endpoint and in your server's check.
- Choose the [header with the visitor's IP](./capd/options.md#client-ips-behind-a-proxy) in the dashboard.

## Next steps

You've now set up Cap! You can now:

- [Customize the widget](./widget.md#attributes)'s labels, language and styling
- Hide the widget entirely with [invisible](./invisible.md) or [floating](./floating.md) mode
- Set up [updates](./capd/index.md#updates) and [backups](./capd/index.md#backups) for capd
