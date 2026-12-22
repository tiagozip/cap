---
outline: [2, 3]
description: "Run capd with Docker, create a site key, add the Cap widget to a form and verify its tokens from your server."
---

# Quickstart

You'll run capd with Docker on your machine and protect one form with the Cap widget.

Cap has two parts. The widget runs in your visitors' browsers, where it solves a challenge and gives you a token. The server, capd, issues those challenges and verifies the tokens, and it has a dashboard with analytics, rules and an API.

## 1. Set up capd

These steps run capd with Docker. You can also deploy it on [Railway](https://railway.com/deploy/cap-1?referralCode=93HYBZ&utm_medium=integration&utm_source=template&utm_campaign=generic), or run it without a server on [Cloudflare Workers](./capd/workers.md).

capd keeps site keys and settings in Valkey, and analytics events in [DuckDB or ClickHouse](./capd/index.md#analytics-storage).

1. In an empty folder, download the compose file, generate an admin key and start the containers:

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

   `ADMIN_KEY` is the dashboard password. capd refuses to start without one, or with one shorter than 12 characters.

2. Open `http://localhost:3000` and sign in with the `ADMIN_KEY` from `.env`.
3. Click **Create site key**, give the key a **Name** and pick a **Protection level**.
4. The next screen shows the **Site key** and the **Secret key**. Copy both, or click **Copy as .env** to copy them as `CAP_SITE_KEY` and `CAP_SECRET`. You can reveal the secret again later from the key's **Settings** page.

The widget talks to capd straight from your visitors' browsers, so in production capd needs a public HTTPS URL. You can expose it with [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) or put it [behind a reverse proxy](./capd/index.md).

## 2. Add the widget

Put the widget inside the form you want to protect. On a plain HTML page, load the script from the CDN. In a framework, install it with `npm i cap-widget` and import it once:

::: code-group

```html [HTML]
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>

<form action="/submit" method="POST">
  <cap-widget data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Submit</button>
</form>
```

```jsx [React]
import "cap-widget";

export default function Form() {
  return (
    <form action="/submit" method="POST">
      <cap-widget data-cap-api-endpoint="https://cap.example.com/<site-key>/" />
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
    <cap-widget data-cap-api-endpoint="https://cap.example.com/<site-key>/" />
    <button type="submit">Submit</button>
  </form>
</template>
```

```svelte [Svelte]
<script>
  import "cap-widget";
</script>

<form action="/submit" method="POST">
  <cap-widget data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Submit</button>
</form>
```

:::

The endpoint is your capd URL followed by the site key and a slash. While you test locally, that's `http://localhost:3000/<site-key>/`.

When the visitor solves the widget, it adds a hidden `cap-token` field to the form, and the browser submits the token with the other fields. If you send the form with JavaScript instead, [listen for the `solve` event](./widget.md#get-the-token-in-javascript). The widget also works in [Solid, Qwik, Astro and other frameworks](./widget.md#frameworks).

## 3. Verify the token

When the form reaches your server, read the token from `cap-token` and send it to capd's `/siteverify` endpoint together with the secret key. Do this before you act on the submission:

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

A valid token returns `{ "success": true }`. On keys with behavior scoring or rules, the response also carries `riskFlags`, `behavior` and `rules`, which you can log or use for your own decisions. Each token can be verified once, and it stays valid for 2 hours.

If you're moving from reCAPTCHA, `/siteverify` takes the same `secret` and `response` fields, so your verification code only needs the new URL.

### Actions {#actions}

Without an action, a token solved on your newsletter form also passes `/siteverify` on your login endpoint. Give each widget a [`data-cap-action`](./widget.md#attributes), such as `data-cap-action="login"`, and send the action you expect with the check:

```json
{ "secret": "<secret>", "response": "<token>", "action": "login" }
```

A token solved for another action, or for none, fails with `Action mismatch`. Every successful response also includes the token's `action`, so you can compare it yourself instead. With [header verification](./capd/index.md#verify-from-a-proxy), send the expected action as `X-Cap-Action`. Actions need capd, since `capjs-core` on its own has no `/siteverify`.

### Verification errors

A failed check returns `success: false` and an `error` message:

| Status | `error` | What it means |
| --- | --- | --- |
| `400` | `Missing required parameters` | The request has no `secret` or `response`, or the token isn't in Cap's format. |
| `403` | `Action mismatch` | The action provided does not correspond to the one required by the challenge. |
| `403` | `Invalid site key or secret` | The secret doesn't belong to this site key. |
| `404` | `Invalid site key or secret` | The site key in the URL or the token doesn't exist, or the token belongs to another site key. |
| `404` | `Token not found` | The token was already verified, is more than 2 hours old, or never existed. |
| `403` | `Token expired` | The token expired before you verified it. |
| `403` | `This key's secret was made by an older Cap release...` | Reset the secret on the key's **Settings** page under **Danger zone**, then update your server's environment. |

## Core library

To issue and check challenges inside your own backend without capd, use the [core library](./capjs-core.md), a small npm package. You store tokens in your own database, and you don't get the dashboard, analytics or rate limiting.

## Next steps

- [Customize the widget](./widget.md#attributes): its labels, language and styling
- [Configure capd](./capd/options.md): proxies, widget files and the API
- Read the [core library reference](./capjs-core.md)
- Read [how Cap works](./workings.md)
