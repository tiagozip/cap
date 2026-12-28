---
description: "Every error code the Cap widget, capjs-core and capd return, grouped by where it shows up, with what each one means."
---

# Error codes

## Visitor details {#what-the-visitor-sees}

These error codes are logged to the browser console by the widget unless you set [`CAP_SILENT`](./widget.md#options).

| Widget text                                           | Usual code                                                          | Likely cause                                                                                                                | What to do                                                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Couldn't verify this browser**, with **Get help**   | `invalid_solution`, `instr_blocked`                                 | One of your key's checks or rules turned the visitor away.                                                                  | Ask for the reference code from the **Get help** page and [find the attempt](./capd/index.md#find-a-blocked-visitor) in capd.   |
| **Blocked by this website**                           | `instr_csp_blocked`                                                 | Your Content Security Policy blocks the browser check.                                                                      | [Give the widget your nonce](./widget.md#give-the-widget-your-nonce).                                                           |
| **Couldn't start verification**                       | `instr_natives_tampered`, `instr_env_failed`, `instr_script_failed` | An extension or a script on your page replaced browser functions.                                                           | Ask the visitor to try a private window. If it happens to everyone, look for a script on your page that runs before the widget. |
| **Verification unavailable**                          | `missing_endpoint`, `network_error`, `challenge_unsupported`        | The endpoint is missing, the site key is wrong, a rule or filter blocked the request, or the widget is too old for the key. | Check `data-cap-api-endpoint`, then the [status of `/challenge`](#challenge-status).                                            |
| **No connection. Retry**                              | `solve_failed`                                                      | The browser couldn't reach your Cap server or download the solver.                                                          | Check the [status of `/challenge`](#challenge-status).                                                                          |
| **Took too long. Retry**                              | `instr_timeout`                                                     | The device was too busy to finish the browser check.                                                                        | Ask the visitor to close other tabs and retry.                                                                                  |
| **Something went wrong. Retry**                       | `solve_failed`, `network_error`, `challenge_parse_error`            | A rate limit, a wrong endpoint, or a policy that blocks the solver.                                                         | Check the [status of `/challenge`](#challenge-status).                                                                          |
| **Still working on it…** for a long time              | None                                                                | The device is slow, the difficulty is high, or WebAssembly is off and the key uses SHA-256.                                 | Compare solve times in capd, and check that your policy has [`'wasm-unsafe-eval'`](./widget.md#content-security-policy).        |
| **You're a human**, but your backend rejects the form | None                                                                | The `/siteverify` call failed.                                                                                              | Read its `error` and look it up under [siteverify](#siteverify).                                                                |

### Status of the challenge request {#challenge-status}

| `/challenge`                                          | Cause                                                                                                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CORS error                                            | Your site isn't in the key's **Only allow my websites** list, or the endpoint has no site key in it.                                                                                  |
| Blocked by CSP                                        | Your policy's [`connect-src`](./widget.md#content-security-policy) doesn't list your Cap server.                                                                                      |
| Connection refused, timed out, or a certificate error | Your Cap server is down or its address is wrong.                                                                                                                                      |
| `403`                                                 | A rule or filter on the key blocked the visitor. The attempt in capd's **Events** has the [code](#challenge-request).                                                                 |
| `404`                                                 | The site key doesn't exist on that server, or the address doesn't belong to capd.                                                                                                     |
| `429`                                                 | The visitor went over the key's rate limit.                                                                                                                                           |
| `200`, and the solve still fails                      | The browser couldn't download or run the solver. Check that your policy allows `cdn.jsdelivr.net` in `connect-src`, `'wasm-unsafe-eval'` in `script-src` and `blob:` in `worker-src`. |
| `200` with HTML                                       | The endpoint points at another page or a proxy's error page.                                                                                                                          |

## Where codes appear {#where-codes-appear}

| Where                                   | Field                                                                                                                                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The widget's `error` event              | `event.detail.code`, with a readable `event.detail.message`                                                                                                                                          |
| `validateChallenge` in the core library | `reason` on the result                                                                                                                                                                               |
| capd's dashboard                        | The reason on blocked and failed events                                                                                                                                                              |
| The widget's `error` event, with capd   | `event.detail.reference`, the ID you can use to [find the attempt](./capd/index.md#find-a-blocked-visitor). It's only there when the server rejected the visitor, and `instr_` errors don't have it. |
| capd's `/redeem` response               | `reason`, which renames some codes. See [renamed codes in capd responses](#renamed-codes-in-capd-responses).                                                                                         |

## Widget errors

Server-side rejections reach the widget as `invalid_solution` or `network_error`, with the server's `error` text in the event's `message`.

| Code                    | Meaning                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `missing_endpoint`      | The widget has no `data-cap-api-endpoint` and no `CAP_CUSTOM_FETCH`.                                                                                                                 |
| `network_error`         | The challenge endpoint returned an `error`, such as a wrong site key, a rate limit or a rule that blocked the request.                                                               |
| `challenge_parse_error` | The challenge response wasn't JSON.                                                                                                                                                  |
| `challenge_unsupported` | The challenge uses a protocol this widget version can't solve, has a malformed HashWX payload, or uses HashWX in a browser without WebAssembly.                                      |
| `solve_failed`          | The solver couldn't be downloaded or run, a request couldn't reach the server, or an error had no code of its own. A `solve()` promise that `reset()` canceled also rejects with it. |
| `redeem_failed`         | The `/redeem` response wasn't JSON.                                                                                                                                                  |
| `invalid_solution`      | The server rejected the redeem. The reason code is in capd's events, or in your own `validateChallenge` result.                                                                      |
| `invalid_expires`       | The token's expiry isn't within the next 24 hours, which points at a wrong server clock.                                                                                             |

The widget also reports these browser check failures, and the server records them under the same code. On capd keys that use SHA-256, the dashboard records `instr_csp_blocked`, `instr_natives_tampered`, `instr_env_failed` and `instr_script_failed` as `instr_missing`.

| Code                     | Meaning                                                                                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `instr_csp_blocked`      | The page's Content Security Policy blocked the instrumentation script. Set [`CAP_SCRIPT_NONCE`](./widget.md#give-the-widget-your-nonce).                             |
| `instr_natives_tampered` | An extension or a page script replaced browser functions the script relies on before it ran.                                                                         |
| `instr_env_failed`       | The script isn't running in a real browser page, or something changed the frame.                                                                                     |
| `instr_script_failed`    | The script threw after its environment checks passed.                                                                                                                |
| `instr_blocked`          | The script's own automated browser checks failed. The server records `instr_automated_browser` if the key blocks automation tools, and `instr_failed` if it doesn't. |
| `instr_timeout`          | The script didn't answer within 20 seconds of the widget asking for its result.                                                                                      |

## Challenge request

A blocked challenge request gets a `403` with `{ "error": "Blocked" }`, and a rate-limited one gets a `429`. The widget reports both as `network_error`.

| Code             | Meaning                                                                           |
| ---------------- | --------------------------------------------------------------------------------- |
| `rate_limited`   | The client went over the key's rate limit. capd also uses this code on `/redeem`. |
| `non_browser_ua` | The key blocks non-browser user agents, and this one didn't look like a browser.  |
| `missing_header` | The request is missing a header the key requires.                                 |
| `rule:<id>`      | A rule on the key blocked the request. capd also uses this code on `/redeem`.     |

## Redeem request

| Code                                                                      | Meaning                                                                                                                                  |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid_body`, `missing_token`, `missing_solutions`, `invalid_solutions` | The `/redeem` request is malformed.                                                                                                      |
| `invalid_token`                                                           | The challenge token is forged or malformed, or it was signed with another secret.                                                        |
| `scope_mismatch`                                                          | The token belongs to another site key or scope.                                                                                          |
| `expired`                                                                 | The challenge expired before it was redeemed. The widget fetches and solves a fresh challenge once before it reports `invalid_solution`. |
| `invalid_solution`                                                        | The proof of work is wrong.                                                                                                              |
| `already_redeemed`                                                        | The challenge was already used. A failed browser check also uses it up.                                                                  |
| `nonce_store_error`                                                       | The `consumeNonce` function threw. The result's `error` field has the message.                                                           |

## Browser check

These come from checking the [instrumentation](./instrumentation.md) result.

| Code                                                                                                      | Meaning                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `instr_missing`                                                                                           | The request has no instrumentation result.                                                                                                                                                                              |
| `instr_corrupted`                                                                                         | The server couldn't decrypt the challenge's sealed instrumentation data, usually because the secret changed.                                                                                                            |
| `instr_expired`                                                                                           | The instrumentation result arrived after the challenge expired.                                                                                                                                                         |
| `instr_stale`                                                                                             | The result claims more elapsed time than the challenge allows.                                                                                                                                                          |
| `instr_oversized`                                                                                         | The collected data is over 65,536 characters.                                                                                                                                                                           |
| `id_mismatch`                                                                                             | The result belongs to another challenge.                                                                                                                                                                                |
| `failed_challenge`                                                                                        | The result was edited, or the browser computed the script incorrectly.                                                                                                                                                  |
| `invalid_state`, `missing_output`, `missing_meta`, `invalid_meta`                                         | The result or the sealed challenge data is malformed.                                                                                                                                                                   |
| `instr_failed`                                                                                            | The widget reported a failure the server doesn't recognize, or the script's own checks failed on a key that doesn't block automation tools.                                                                             |
| `instr_csp_blocked`, `instr_natives_tampered`, `instr_env_failed`, `instr_script_failed`, `instr_timeout` | The widget reported the failure of the same name. See [widget errors](#widget-errors).                                                                                                                                  |
| `instr_automated_browser`                                                                                 | The [automated browser checks](./instrumentation.md#automated-browser-detection) failed. `blockedBy` lists which ones.                                                                                                  |
| `instr_probe_missing`                                                                                     | The key blocks automation tools, or the challenge is a [SHA-256 fallback](./hashwx.md#browsers-without-webassembly), but the result has no browser facts.                                                               |
| `instr_automated_interaction`                                                                             | Scripts dispatched three or more clicks or key presses. See [interaction detection](./instrumentation.md#interaction-detection).                                                                                        |
| `instr_host_unreachable`                                                                                  | The script couldn't read the page around its frame, and the key's settings depend on it.                                                                                                                                |
| `instr_isolated`                                                                                          | The page sets [`CAP_ISOLATE`](./widget.md#pages-with-an-html-injection-bug), and this key blocks on click, behavior or agent data that an isolated frame can't collect. Turn those blocks off, or remove `CAP_ISOLATE`. |
| `instr_wasm_available`                                                                                    | The widget asked for the [SHA-256 fallback](./hashwx.md#browsers-without-webassembly), but WebAssembly compiled in the browser check's frame.                                                                           |
| `instr_widget_outdated`                                                                                   | A [widget from an earlier release](./instrumentation.md#widgets-from-earlier-releases) can't meet this key's settings. Update the widget.                                                                               |

## Behavior checks

These apply to keys with [behavior scoring](./instrumentation.md#behavior-scoring) or agent blocking on. The result's `behavior` field has the score and verdict.

| Code                      | Meaning                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `behavior_missing`        | Behavior scoring is on, and the result has no behavior trace.                                                               |
| `behavior_automated`      | The behavior score reached the key's threshold.                                                                             |
| `behavior_no_interaction` | Nothing pressed the widget, and the key [requires a click or key press](./instrumentation.md#require-a-click-or-key-press). |
| `behavior_agent`          | An [AI agent](./instrumentation.md#ai-agent-detection) was detected, and the key blocks it.                                 |

## capd policy

These codes only appear in capd.

| Code               | Meaning                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signal:<flag>`    | The key is set to block on that risk flag. The `/redeem` response has `reason: "signal"`.                                                         |
| `rule:<id>`        | A rule on the key blocked the redeem. The `/redeem` response has `reason: "rule"`.                                                                |
| `harder_puzzle`    | A rule or detection set to **Harder puzzle** matched after the solve. The `/redeem` response says `expired`, and the widget fetches a harder one. |
| `stale_difficulty` | The visitor's network needs a harder puzzle than the one solved. The `/redeem` response says `expired`, and the widget fetches a harder one.      |

## Siteverify

A failed `/siteverify` check returns `success: false` and an `error` message. The dashboard records the failures that have an event code.

| `error`                       | Status | Event code            | Meaning                                                                                                                                                                                    |
| ----------------------------- | ------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Missing required parameters` | `400`  | `secret_missing`      | The request has no `secret`.                                                                                                                                                               |
| `Missing required parameters` | `400`  | `token_missing`       | The request has no `response`, or it isn't in Cap's format. A form sent before the widget was solved ends up here. The dashboard can only record this when the site key is in the address. |
| `Invalid site key or secret`  | `403`  | `secret_wrong`        | The secret belongs to another key, or it was reset.                                                                                                                                        |
| `Invalid site key or secret`  | `403`  | `secret_is_site_key`  | Your backend sent the site key as the secret.                                                                                                                                              |
| `Invalid site key or secret`  | `403`  | `secret_not_a_secret` | The secret doesn't start with `sk-`, so it could be the admin key or an API key.                                                                                                           |
| `Invalid site key or secret`  | `404`  | `token_other_key`     | The token was solved for another site key than the one in the address.                                                                                                                     |
| `Invalid site key or secret`  | `404`  | not recorded          | The site key doesn't exist.                                                                                                                                                                |
| `Token not found`             | `404`  | `token_not_found`     | capd has no such token. It was already verified, is more than 2 hours old, or was never issued.                                                                                            |
| `Token expired`               | `403`  | `token_expired`       | The token ran out at the moment your backend checked it. An older token answers `Token not found`.                                                                                         |
| `Action mismatch`             | `403`  | `action_mismatch`     | Your backend sent an [`action`](./capd/index.md#actions), and the token was solved for another one or for none. This check uses the token up.                                              |

A key whose secret was made by an older Cap release also gets a `403`, recorded as `secret_outdated`, with an error that asks you to reset the secret. You can do that on its **Key settings** page under **Danger zone**.

Anyone can send a wrong secret, so the dashboard records each `secret_` and `token_missing` or `token_other_key` failure at most once a minute per site key, and webhooks ignore them.

### The X-Cap-Error header {#x-cap-error}

When a [reverse proxy verifies the token](./capd/index.md#verify-from-a-proxy), every failure in the table above is a `403`, and `X-Cap-Error` has the reason:

| `X-Cap-Error` | Meaning                                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `missing`     | The request has no `X-Cap-Token`.                                                                                                                                     |
| `invalid`     | The token isn't in Cap's format, or it was solved for another site key or [action](./capd/index.md#actions).                                                          |
| `expired`     | The token ran out at the moment the proxy checked it. An older token answers `not_found`.                                                                             |
| `not_found`   | capd has no such token. It was already verified, is more than 2 hours old, or was never issued. capd deletes a token when it's checked, so it can't tell these apart. |
| `server`      | The site key or secret in the proxy's config is wrong or missing, so a new token won't help.                                                                          |

Envoy passes the header on to the browser. nginx drops it unless the protected location copies it, and `always` is there because nginx otherwise leaves added headers off a `403`:

```nginx
location /signup {
    auth_request /_cap;
    auth_request_set $cap_error $upstream_http_x_cap_error;
    add_header X-Cap-Error $cap_error always;
    proxy_pass http://app;
}
```

## Renamed codes in capd responses

capd's `/redeem` response renames these codes in its `reason` field. The dashboard shows the original code.

| Code                          | `reason` in the response           | Status |
| ----------------------------- | ---------------------------------- | ------ |
| `instr_automated_browser`     | `automated_browser_detected`       | `403`  |
| `instr_automated_interaction` | `automated_interaction_detected`   | `403`  |
| `instr_corrupted`             | `corrupted_instrumentation_data`   | `403`  |
| `instr_missing`               | `missing_instrumentation_response` | `403`  |
| `instr_expired`               | `expired`                          | `403`  |
| `instr_timeout`               | `timeout`                          | `429`  |
