---
description: "Every error code the Cap widget, capjs-core and capd return, grouped by where it shows up, with what each one means."
---

# Error codes

These are the codes the Cap widget, the core library and capd return, grouped by the step where the error happens. Each code appears in one or more of these places:

| Where | Field |
| --- | --- |
| The widget's `error` event | `event.detail.code`, with a readable `event.detail.message` |
| `validateChallenge` in the core library | `reason` on the result |
| capd's dashboard | The reason on blocked and failed events |
| capd's `/redeem` response | `reason`, which renames some codes. See [renamed codes in capd responses](#renamed-codes-in-capd-responses). |

## Widget errors

Server-side rejections reach the widget as `invalid_solution` or `network_error`, with the server's `error` text in the event's `message`.

| Code | Meaning |
| --- | --- |
| `missing_endpoint` | The widget has no `data-cap-api-endpoint` and no `CAP_CUSTOM_FETCH`. |
| `network_error` | No challenge arrived, or the challenge endpoint returned an `error`. A capd block on the challenge request, such as a rate limit or a rule, shows up here. |
| `challenge_parse_error` | The challenge response wasn't JSON. |
| `challenge_unsupported` | The challenge uses a protocol this widget version can't solve, has a malformed HashWX payload, or uses HashWX in a browser without WebAssembly. |
| `solve_failed` | The solver workers failed, a request couldn't reach the server, or an error had no code of its own. |
| `redeem_failed` | The `/redeem` response wasn't JSON. |
| `invalid_solution` | The server rejected the redeem. The reason code is in capd's events, or in your own `validateChallenge` result. |
| `invalid_expires` | The token's expiry isn't within the next 24 hours, which points at a wrong server clock. |

The widget also reports these browser check failures, and the server records them under the same code.

| Code | Meaning |
| --- | --- |
| `instr_csp_blocked` | The page's Content Security Policy blocked the instrumentation script. Set [`CAP_SCRIPT_NONCE`](./widget.md#give-the-widget-your-nonce). |
| `instr_natives_tampered` | An extension or a page script replaced browser functions the script relies on before it ran. |
| `instr_env_failed` | The script isn't running in a real browser page, or something changed the frame. |
| `instr_script_failed` | The script threw after its environment checks passed. |
| `instr_blocked` | The script's own automated browser checks failed. The server records `instr_automated_browser` if the key blocks automation tools, and `instr_failed` if it doesn't. |
| `instr_timeout` | The script didn't answer within 20 seconds of the widget asking for its result. |

## Challenge request

A blocked challenge request gets a `403` with `{ "error": "Blocked" }`, and a rate-limited one gets a `429`. The widget shows both as `network_error`.

| Code | Meaning |
| --- | --- |
| `rate_limited` | The client went over the key's rate limit. capd also uses this code on `/redeem`. |
| `non_browser_ua` | The key blocks non-browser user agents, and this one didn't look like a browser. |
| `missing_header` | The request is missing a header the key requires. |
| `rule:<id>` | A rule on the key blocked the request. capd also uses this code on `/redeem`. |

## Redeem request

| Code | Meaning |
| --- | --- |
| `invalid_body`, `missing_token`, `missing_solutions`, `invalid_solutions` | The `/redeem` request is malformed. |
| `invalid_token` | The challenge token is forged or malformed, or it was signed with another secret. |
| `scope_mismatch` | The token belongs to another site key or scope. |
| `expired` | The challenge expired before it was redeemed. The widget fetches and solves a fresh challenge once before it reports `invalid_solution`. |
| `invalid_solution` | The proof of work is wrong. |
| `already_redeemed` | The challenge was already used. A failed browser check also uses it up. |
| `nonce_store_error` | The `consumeNonce` function threw. The result's `error` field has the message. |

## Browser check

These come from checking the [instrumentation](./instrumentation.md) result.

| Code | Meaning |
| --- | --- |
| `instr_missing` | The request has no instrumentation result. |
| `instr_corrupted` | The server couldn't decrypt the challenge's sealed instrumentation data, usually because the secret changed. |
| `instr_expired` | The instrumentation result arrived after the challenge expired. |
| `instr_stale` | The result claims more elapsed time than the challenge allows. |
| `instr_oversized` | The collected data is over 65,536 characters. |
| `id_mismatch` | The result belongs to another challenge. |
| `failed_challenge` | The result was edited, or the browser computed the script incorrectly. |
| `invalid_state`, `missing_output`, `missing_meta`, `invalid_meta` | The result or the sealed challenge data is malformed. |
| `instr_failed` | The widget reported a failure the server doesn't recognize, or the script's own checks failed on a key that doesn't block automation tools. |
| `instr_csp_blocked`, `instr_natives_tampered`, `instr_env_failed`, `instr_script_failed`, `instr_timeout` | The widget reported the failure of the same name. See [widget errors](#widget-errors). |
| `instr_automated_browser` | The [automated browser checks](./instrumentation.md#automated-browser-detection) failed. `blockedBy` lists which ones. |
| `instr_probe_missing` | The key blocks automation tools, or the challenge is a [SHA-256 fallback](./hashwx.md#browsers-without-webassembly), but the result has no browser facts. |
| `instr_automated_interaction` | Scripts dispatched three or more clicks or key presses. See [interaction detection](./instrumentation.md#interaction-detection). |
| `instr_host_unreachable` | The script couldn't read the page around its frame, and the key's settings depend on it. |
| `instr_isolated` | The page sets [`CAP_ISOLATE`](./widget.md#pages-with-an-html-injection-bug), and this key blocks on click, behavior or agent data that an isolated frame can't collect. Turn those blocks off, or remove `CAP_ISOLATE`. |
| `instr_wasm_available` | The widget asked for the [SHA-256 fallback](./hashwx.md#browsers-without-webassembly), but WebAssembly compiled in the browser check's frame. |
| `instr_widget_outdated` | A [widget from an earlier release](./instrumentation.md#widgets-from-earlier-releases) can't meet this key's settings. Update the widget. |

## Behavior checks

These apply to keys with [behavior scoring](./instrumentation.md#behavior-scoring) or agent blocking on. The result's `behavior` field has the score and verdict.

| Code | Meaning |
| --- | --- |
| `behavior_missing` | Behavior scoring is on, and the result has no behavior trace. |
| `behavior_automated` | The behavior score reached the key's threshold. |
| `behavior_no_interaction` | Nothing pressed the widget, and the key [requires a click or key press](./instrumentation.md#require-a-click-or-key-press). |
| `behavior_agent` | An [AI agent](./instrumentation.md#ai-agent-detection) was detected, and the key blocks it. |

## capd policy

These codes only appear in capd.

| Code | Meaning |
| --- | --- |
| `signal:<flag>` | The key is set to block on that risk flag. The `/redeem` response has `reason: "signal"`. |
| `rule:<id>` | A rule on the key blocked the redeem. The `/redeem` response has `reason: "rule"`. |
| `stale_difficulty` | The visitor's network needs a harder puzzle than the one solved. The `/redeem` response says `expired`, and the widget fetches a harder one. |

## Siteverify

A failed `/siteverify` check returns `success: false` and an `error` message. The dashboard records the two token failures as events.

| `error` | Status | Event code | Meaning |
| --- | --- | --- | --- |
| `Missing required parameters` | `400` | not recorded | The request has no `secret` or `response`, or the token isn't in Cap's format. |
| `Invalid site key or secret` | `404` or `403` | not recorded | The site key doesn't exist, or the secret is wrong. |
| `Token not found` | `404` | `token_not_found` | capd has no such token. It was never issued, or it was already verified. |
| `Token expired` | `403` | `token_expired` | The token was issued, but its lifetime ran out before your backend checked it. |

A key whose secret was made by an older Cap release also gets a `403`, with an error that asks you to reset the secret.

## Renamed codes in capd responses

capd's `/redeem` response renames these codes in its `reason` field. The dashboard shows the original code.

| Code | `reason` in the response | Status |
| --- | --- | --- |
| `instr_automated_browser` | `automated_browser_detected` | `403` |
| `instr_automated_interaction` | `automated_interaction_detected` | `403` |
| `instr_corrupted` | `corrupted_instrumentation_data` | `403` |
| `instr_missing` | `missing_instrumentation_response` | `403` |
| `instr_expired` | `expired` | `403` |
| `instr_timeout` | `timeout` | `429` |
