---
outline: [2, 3]
description: "Run capd with Docker, create a site key, protect a form with the Cap widget, verify its tokens and check that it works."
---

# Quickstart

You'll run capd with Docker on your machine, protect one form with the Cap widget and watch it accept a real submission.

Cap has two parts. The widget runs in your visitors' browsers, where it solves a challenge and gives you a token, a short string that proves the challenge was solved. The server, capd, issues those challenges and verifies the tokens, and it has a dashboard with analytics, rules and an API.

## 1. Set up capd

You need Docker with Compose 2.24 or later. You can also deploy capd on [Railway](https://railway.com/deploy/cap-1?referralCode=93HYBZ&utm_medium=integration&utm_source=template&utm_campaign=generic), or run it without a server on [Cloudflare Workers](./capd/workers.md).

1. In an empty folder, download the compose file, generate an admin key and start the containers. The DuckDB file is enough for one server, and [ClickHouse](./capd/index.md#analytics-storage) lets several capd containers share their analytics:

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

   If port 3000 is taken, add `CAP_PORT=3001` to `.env`, run the last command again and use that port in the steps below.

2. Open `http://localhost:3000` and sign in with the `ADMIN_KEY` from `.env`, which is the dashboard password.
3. Click **Create site key**, give the key a **Name** and pick a **Protection level**, which decides what happens to a bot:

   | Level | A bot that Cap detects |
   | --- | --- |
   | **Relaxed** | Gets a valid token. Cap flags it, and doesn't score how the visitor moves and types. |
   | **Balanced**, the default | Gets no token when it's an [obvious bot](./instrumentation.md#automated-browser-detection), such as Puppeteer or Selenium. A bot that hides what it is gets a valid token, with what gave it away in `riskFlags` for your server to act on. |
   | **Strict** | Gets no token, so your server refuses the form. |

   With Balanced, a server that checks only `success` accepts the bots Cap flagged, so [act on the flags](#act-on-flags) or pick Strict. You can change the level later on the key's **Protection** page.
4. The next screen shows the **Site key** and the **Secret key**. Copy both, or click **Copy as .env** to copy them as `CAP_SITE_KEY` and `CAP_SECRET`. You can reveal the secret again later from its **Key settings** page.

## 2. Add the widget

If you don't have a form at hand, skip to the [complete example](#complete-example), a small site with this step and the next one done.

Put the widget inside the form you want to protect. On a plain HTML page, load the script from the CDN. In a framework, install it with `npm i cap-widget` and import it once:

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

The endpoint is your capd URL followed by the site key and a slash. While you test locally, that's `http://localhost:3000/<site-key>/`. With `required`, the browser won't submit the form until the widget is solved.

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

A valid token returns `{ "success": true }`. When the key scores behavior, as Balanced and Strict do, or when a check or rule found something, the response also has `riskFlags`, and it can have `behavior`, `agent` and `rules`. Each token can be verified once, and it stays valid for 2 hours.

If you're moving from reCAPTCHA, `/siteverify` takes the same `secret` and `response` fields, so your verification code only needs the new URL.

### Act on flagged visitors {#act-on-flags}

On a Relaxed or Balanced key, `success` is also `true` for a bot Cap flagged. `riskFlags` lists what Cap noticed, such as `stealth_patches` for a browser with a stealth plugin, and it's empty or missing when Cap noticed nothing:

```js
const { success, riskFlags = [] } = await res.json();

if (!success) return reject();
if (riskFlags.length) return holdForReview(riskFlags);
accept();
```

`reject`, `holdForReview` and `accept` stand for your own code. Hold a flagged submission for review or ask for an email confirmation instead of refusing it, because some real visitors get a flag too, for example when an extension changes their browser. If you'd rather have Cap refuse bots itself, set the key to **Strict**, or set single checks to **Block** on its **Protection** page.

### Complete example {#complete-example}

This is a whole site in one file, with a signup form and the check behind it. It has no dependencies. In a new folder, paste what **Copy as .env** gave you into a file called `.env`, then save one of these next to it:

::: code-group

```js [server.mjs]
import { createServer } from "node:http";

const { CAP_SITE_KEY, CAP_SECRET } = process.env;
const endpoint = `http://localhost:3000/${CAP_SITE_KEY}/`;

const page = `<!doctype html>
<title>Sign up</title>
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
<form action="/signup" method="POST">
  <input name="email" type="email" placeholder="Email" required>
  <cap-widget required data-cap-api-endpoint="${endpoint}"></cap-widget>
  <button type="submit">Sign up</button>
</form>`;

createServer(async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Content-Type", "text/html");
    return res.end(page);
  }

  let body = "";
  for await (const chunk of req) body += chunk;
  const token = new URLSearchParams(body).get("cap-token");

  const check = await fetch(`${endpoint}siteverify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: CAP_SECRET, response: token }),
  });
  const result = await check.json();

  res.statusCode = result.success ? 200 : 403;
  res.end(result.success ? "Signed up" : `Blocked: ${result.error}`);
}).listen(8080, () => console.log("Open http://localhost:8080"));
```

```py [server.py]
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.error import HTTPError
from urllib.parse import parse_qs
from urllib.request import Request, urlopen

endpoint = f"http://localhost:3000/{os.environ['CAP_SITE_KEY']}/"

page = f"""<!doctype html>
<title>Sign up</title>
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
<form action="/signup" method="POST">
  <input name="email" type="email" placeholder="Email" required>
  <cap-widget required data-cap-api-endpoint="{endpoint}"></cap-widget>
  <button type="submit">Sign up</button>
</form>"""


def verify(token):
    body = json.dumps({"secret": os.environ["CAP_SECRET"], "response": token})
    request = Request(f"{endpoint}siteverify", body.encode(), {"Content-Type": "application/json"})
    try:
        return json.load(urlopen(request))
    except HTTPError as error:
        return json.load(error)


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, kind, text):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.end_headers()
        self.wfile.write(text.encode())

    def do_GET(self):
        self.reply(200, "text/html", page)

    def do_POST(self):
        form = parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
        result = verify(form.get("cap-token", [""])[0])
        if result["success"]:
            self.reply(200, "text/plain", "Signed up")
        else:
            self.reply(403, "text/plain", f"Blocked: {result['error']}")


print("Open http://localhost:8080")
HTTPServer(("localhost", 8080), Handler).serve_forever()
```

:::

Start it with Node or Python:

::: code-group

```bash [Node]
node --env-file=.env server.mjs
```

```bash [Python]
set -a; . ./.env; set +a
python3 server.py
```

:::

## 4. Check that it works

1. Open the new site key's **Overview** page in the dashboard and leave it open. It waits for the first challenge, solve and verified token.
2. In another tab, open your form, or `http://localhost:8080` for the example, solve the widget and submit. The example answers `Signed up`, and the **Overview** page changes to **Your first token is verified**. If it doesn't, the step it's still waiting for is the one to look at.
3. Send the form without a token, as a bot would. Your server has to refuse it. The example answers `Blocked: Missing required parameters`:

   ```bash
   curl http://localhost:8080/signup -d "email=bot@example.com"
   ```

If the widget shows an error, look the code up in [error codes](./error-codes.md). If your server refuses a solved form, the [verification errors](#verification-errors) say why.

## 5. Put it online

The widget calls capd straight from your visitors' browsers, so before real visitors can use your form:

- Give capd a public HTTPS URL with [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) or [your reverse proxy](./capd/index.md#public-access), and use it in the widget's endpoint and in your server's check.
- Choose the [header with the visitor's IP](./capd/options.md#client-ips-behind-a-proxy) in the dashboard. Until you do, capd sees every visitor as your proxy, and they all share one rate limit.

## Verification reference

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
| `400` | `Missing required parameters` | The request has no `secret` or no `response`, or the token isn't in Cap's format. A form sent before the widget was solved ends up here. |
| `403` | `Invalid site key or secret` | The secret doesn't belong to this site key. |
| `404` | `Invalid site key or secret` | The site key in the URL or the token doesn't exist, or the token belongs to another site key. |
| `404` | `Token not found` | The token was already verified, is more than 2 hours old, or never existed. |
| `403` | `Token expired` | The token ran out at the moment you verified it. |
| `403` | `Action mismatch` | The token was solved for another [action](#actions), or for none. |
| `403` | `This key's secret was made by an older Cap release...` | Reset the secret on its **Key settings** page under **Danger zone**, then update your server's environment. |

## Core library

To issue and check challenges inside your own backend without capd, use the [core library](./capjs-core.md), a small npm package. You store tokens in your own database, and you don't get the dashboard, analytics or rate limiting.

## Next steps

- [Customize the widget](./widget.md#attributes): its labels, language and styling
- Hide the widget with [invisible](./invisible.md) or [floating](./floating.md) mode
- Set up [updates](./capd/index.md#updates) and [backups](./capd/index.md#backups) for capd
- Find any [server option](./capd/options.md)
- Read [how Cap works](./workings.md)
