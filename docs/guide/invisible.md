---
description: "Run a Cap solve from your own JavaScript with new Cap() and solve(), without showing a widget on the page."
---

# Invisible mode

Invisible mode solves a challenge from your own code without showing anything on the page. Use it for actions that have no form, such as a like button, a search box or a background request.

## Usage

[Install the widget package](./widget.md#install), then create a `Cap` instance with your endpoint and call `solve()`:

```js
import Cap from "cap-widget";

const cap = new Cap({ apiEndpoint: "https://cap.example.com/<site-key>/" });
const { token } = await cap.solve();
```

With the CDN script, `Cap` is a global and needs no import. In an app that renders on the server, [load the package after the page mounts](./widget.md#server-rendering) and create the instance there. Send the token along with your request, and have your server [verify it](./index.md#_3-verify-the-token) the same way it would a form submission.

An invisible widget does all of its work when you call `solve()`, so the call takes as long as the whole solve. If you know the visitor will need a token soon, call `solve()` early and keep the promise. Calling it again during a solve returns the same result, and calling it while the instance holds a token resolves to that token.

## Errors

A failed solve fires an `error` event and rejects the promise with an `Error` whose `code` is one of the [error codes](./error-codes.md). For example, a page whose policy blocks the instrumentation frame fails with [`instr_csp_blocked`](./widget.md#content-security-policy):

```js
try {
  const { token } = await cap.solve();
} catch (err) {
  console.error(err.code, err.message);
}
```

## Behavior scoring {#keys-with-behavior-scoring}

Invisible solves have no click on a widget, so [behavior scoring](./instrumentation.md#behavior-scoring) gives them the verdict `no_interaction`. On a key that blocks on behavior and [requires a click or key press](./instrumentation.md#require-a-click-or-key-press), `solve()` rejects with `invalid_solution`, and capd records the event as `behavior_no_interaction`.

## API

### `new Cap(config, element?)`

`config` takes your endpoint and any [widget attribute](./widget.md#attributes):

| Key | What it does |
| --- | --- |
| `apiEndpoint` | Your server's endpoint. Required unless you set [`CAP_CUSTOM_FETCH`](./widget.md#options), even when you pass an `element`. Without either, the constructor throws. |
| `action` | The default [action](./capd/index.md#actions) for `solve()`. |
| Any `data-cap-*` attribute | Set on the widget as an attribute. |

For example, this limits the solve to 4 workers:

```js
const cap = new Cap({
  apiEndpoint: "https://cap.example.com/<site-key>/",
  "data-cap-worker-count": "4",
});
```

Without `element`, Cap creates a hidden `<cap-widget>`, adds it to the page and turns its haptics off. The hidden widget stays on the page until you call `cap.widget.remove()`, so create one instance and reuse it. Pass an existing `<cap-widget>` as `element` to drive that one instead.

### Methods and properties

| Member | What it does |
| --- | --- |
| `cap.solve(options?)` | Fetches and solves a challenge. Resolves to `{ success, token }`. `options.action` overrides the [action](./capd/index.md#actions) for this call only, so one instance can serve several forms. A held token is only reused for the same action. |
| `cap.token` | The token from the last solve, or `null`. |
| `cap.reset()` | Clears the token and cancels a solve that's still running. The canceled `solve()` promise rejects. |
| `cap.widget` | The `<cap-widget>` element behind the instance. |
| `cap.addEventListener(type, listener)` | Listens for the widget's [events](./widget.md#events). |

To show your own progress indicator, listen for the `progress` event:

```js
cap.addEventListener("progress", (e) => {
  console.log(`${e.detail.progress}%`);
});
```
