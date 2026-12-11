---
outline: [2, 3]
description: "Install the Cap widget, use it in a form or a framework, and configure its events, attributes, labels, styling and Content Security Policy."
---

# Widget

The widget is a `<cap-widget>` custom element that you place in your page. It fetches a challenge from your Cap server, solves it in Web Workers with WebAssembly, and hands you a token that your backend checks with `/siteverify`.

Because it's a standard web component, the same element works in plain HTML and in every framework. To solve without showing anything, use [invisible mode](./invisible.md). To show the widget only when someone presses a button, use [floating mode](./floating.md).

## Install

Install the package from npm, or load the script from jsDelivr on a page without a build step:

::: code-group

```sh [npm]
npm i cap-widget
```

```html [cdn]
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
```

:::

The CDN snippets on this page pin the latest release. Check [what changed since](https://github.com/tiagozip/cap/releases) before you upgrade. The same code is also published as `@cap.js/widget`.

jsDelivr is blocked in parts of China. If your visitors are there, install from npm or [self-host the widget](#self-hosting-the-widget).

## Usage

Point `data-cap-api-endpoint` at your Cap server. With capd, the endpoint is your instance's URL followed by the site key, for example `https://cap.example.com/<site-key>/`.

Put the widget inside a form:

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>

<form action="/submit" method="POST">
  <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Submit</button>
</form>
```

When the visitor solves the widget, it writes the token into a hidden input named `cap-token`, and the browser submits it with the other fields. Your server reads `cap-token` from the request and [verifies it](./index.md#_3-verify-the-token).

The `required` attribute stops the form from submitting before the widget is solved. If the visitor presses **Submit** too early, the browser scrolls to the widget and shows "Please verify you're human".

### Token in JavaScript {#get-the-token-in-javascript}

If you send the form with `fetch`, or the widget isn't in a form at all, listen for the `solve` event instead:

```js
const widget = document.querySelector("cap-widget");

widget.addEventListener("solve", (e) => {
  const { token } = e.detail;
});
```

You can also drive the widget yourself with these members:

| Member | What it does |
| --- | --- |
| `solve()` | Starts a solve, the same as a click, and returns a promise for `{ success, token }`. If the widget already holds a token, it resolves to that token. |
| `reset()` | Clears the token and the hidden input, and fires `reset`. |
| `token` | The current token until it expires, or `null`. |

### Frameworks

Import `cap-widget` once in your client code to register the element, then render `<cap-widget>` like any other tag. Only the way you listen for the `solve` event differs between frameworks.

<Tabs labels="React, Vue, Svelte, Other">
<template #react>

```jsx
import "cap-widget";

export default function Form() {
  return (
    <cap-widget
      data-cap-api-endpoint="https://cap.example.com/<site-key>/"
      onsolve={(e) => console.log(e.detail.token)}
    />
  );
}
```

This works in React 19 and Preact. React 18 and earlier don't attach events to custom elements, so use a ref and call `addEventListener` in an effect.

</template>
<template #vue>

```vue
<script setup>
import "cap-widget";
</script>

<template>
  <cap-widget
    data-cap-api-endpoint="https://cap.example.com/<site-key>/"
    @solve="(e) => console.log(e.detail.token)"
  />
</template>
```

If Vue warns that it failed to resolve the `cap-widget` component, tell its compiler that tags starting with `cap-` are custom elements. In `vite.config.js`:

```js
vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("cap-") } } })
```

</template>
<template #svelte>

```svelte
<script>
  import "cap-widget";
</script>

<cap-widget
  data-cap-api-endpoint="https://cap.example.com/<site-key>/"
  onsolve={(e) => console.log(e.detail.token)}
></cap-widget>
```

This is Svelte 5 syntax. On Svelte 4, use `on:solve={handler}`.

</template>
<template #other>

| Framework | Listen for `solve` with |
| --- | --- |
| Solid | `on:solve={handler}` |
| Qwik | `on:solve$={handler}` |
| Astro | `addEventListener` in a `<script>` tag that also imports `cap-widget` |

</template>
</Tabs>

## Solve timing {#when-it-fetches-and-solves}

The widget starts working before the visitor clicks it, so for most visitors the click finishes at once.

| Proof of work | Fetches the challenge | Starts solving |
| --- | --- | --- |
| SHA-256 | When the widget becomes visible | On the first mouse move, touch or key press anywhere on the page |
| [HashWX](./hashwx.md) | When the widget becomes visible, along with the solver | On the click |

A widget hidden with `display: none` or `visibility: hidden` does nothing until you call `solve()`. If the key checks interactions or scores behavior, the widget waits for the click before it redeems.

## Events

Each event is a `CustomEvent` that bubbles and crosses the shadow DOM boundary.

| Event | Fires when | `detail` |
| --- | --- | --- |
| `solve` | The challenge is solved and redeemed | `{ token }` |
| `progress` | Solving progresses | `{ progress }`, from 0 to 100 |
| `error` | Something fails | `{ isCap, code, message }`. See [error codes](./error-codes.md). |
| `reset` | The widget resets, including when its token expires | `{}` |

A token from capd is valid for 2 hours. When it expires, the widget empties the hidden input and fires `reset`.

## Attributes

| Attribute | Default | What it does |
| --- | --- | --- |
| `data-cap-api-endpoint` | None | Your server's endpoint. Required unless you set [`CAP_CUSTOM_FETCH`](#options). |
| `data-cap-worker-count` | The number of CPU cores, or 8 if the browser doesn't report it | Number of Web Workers that solve in parallel. Values above the number of cores or above 16 are ignored. |
| `data-cap-hidden-field-name` | `cap-token` | Name of the hidden form input. |
| `data-cap-lang` | The browser's language | Forces a [language](#languages), such as `de`. |
| `data-cap-i18n-<key>` | | Replaces one [label](#labels). |
| `data-cap-troubleshooting-url` | Cap's troubleshooting page | Where the **Troubleshoot** link points when a solve is blocked or rejected. |
| `data-cap-disable-haptics` | Off | Turns off vibration on phones. |
| `required` | Off | Blocks form submission until the widget is solved. |

The default **Troubleshoot** link passes Cap's troubleshooting page a diagnostic report in the URL fragment, with the widget version, page address, browser, attributes and failure reason. A custom URL gets no report.

## Languages

The widget ships with translations for Arabic `ar`, German `de`, Spanish `es`, French `fr`, Hindi `hi`, Japanese `ja`, Portuguese `pt`, Russian `ru` and Simplified Chinese `zh-cn`.

By default it uses the browser's first preferred language. A regional variant falls back to its base language, so `pt-BR` uses `pt`. Chinese is the exception, where only `zh-CN` matches and `zh-TW` gets English. Any other language also gets English.

To choose the language yourself, set `data-cap-lang` on one widget or `window.CAP_LANG` for every widget on the page. When both are set, `CAP_LANG` wins.

### Labels

To change a label, set its `data-cap-i18n-<key>` attribute. The attribute replaces both the English text and any translation:

```html
<cap-widget
  data-cap-api-endpoint="https://cap.example.com/<site-key>/"
  data-cap-i18n-initial-state="I'm not a robot"
  data-cap-i18n-solved-label="Done"
></cap-widget>
```

| Key | English text | Where it appears |
| --- | --- | --- |
| `initial-state` | Verify you're human | Before the visitor clicks |
| `verifying-label` | Verifying... | While solving |
| `solved-label` | You're a human | After a solve |
| `error-label` | Error. Try again. | After a failed solve |
| `csp-error-label` | Blocked by this page | When the page's [policy](#content-security-policy) blocks the instrumentation frame |
| `required-label` | Please verify you're human | The browser's message when `required` blocks a submit |
| `troubleshooting-label` | Troubleshoot | The link under a blocked solve |
| `wasm-disabled` | Enable WASM for significantly faster solving | Banner shown when the browser has WebAssembly turned off. It has no translations. |
| `group-aria-label` | Cap verification | Screen readers, the widget as a whole |
| `verify-aria-label` | Click to verify you're a human | Screen readers, before the click |
| `verifying-aria-label` | Verifying you're a human, please wait | Screen readers, while solving |
| `verified-aria-label` | We have verified you're a human, you may now continue | Screen readers, after a solve |
| `error-aria-label` | An error occurred, please try again | Screen readers, after a failed solve |

## Styling

The widget draws itself in a shadow root, and you style it with CSS variables on `cap-widget`. It has no dark theme of its own. This example switches to dark colors when the visitor's system is in dark mode:

```css
@media (prefers-color-scheme: dark) {
  cap-widget {
    --cap-background: #1c1c1e;
    --cap-border-color: #3a3a3c;
    --cap-color: #f2f2f7;
    --cap-checkbox-background: #2c2c2e;
    --cap-spinner-color: #f2f2f7;
    --cap-spinner-background-color: #3a3a3c;
  }
}
```

| Variable | Default | What it styles |
| --- | --- | --- |
| `--cap-background`, `--cap-color` | `#fdfdfd`, `#212121` | Background and text |
| `--cap-border-color`, `--cap-border-radius` | `#dddddd8f`, `14px` | Widget border |
| `--cap-widget-width`, `--cap-widget-height` | `260px`, `58px` | Widget size |
| `--cap-widget-padding`, `--cap-gap` | `14px`, `15px` | Space inside the widget, and between the checkbox and the label |
| `--cap-font` | The system font | Text |
| `--cap-font-size`, `--cap-font-weight` | `15px`, `500` | Label text |
| `--cap-checkbox-size`, `--cap-checkbox-margin` | `25px`, `2px` | Checkbox size and the space above and below it |
| `--cap-checkbox-border`, `--cap-checkbox-border-radius` | `1px solid #aaaaaad1`, `6px` | Checkbox border |
| `--cap-checkbox-background` | `#fafafa91` | Checkbox background |
| `--cap-spinner-color`, `--cap-spinner-background-color` | `#000`, `#eee` | Progress ring and the track behind it |
| `--cap-spinner-thickness` | `3` | Stroke width of the progress ring, without a unit |
| `--cap-focus-ring` | `#0066cc` | Keyboard focus outline |
| `--cap-troubleshoot-color` | `#0050a0` | **Troubleshoot** link |
| `--cap-invalid-border-color`, `--cap-invalid-ring-color` | `#f55b50`, `rgba(245, 91, 80, 0.2)` | Border and ring when `required` blocks a submit |

For anything the variables don't cover, select one of the four shadow parts with `::part()`: `trigger`, `checkbox`, `label` and `troubleshoot`.

## Page-wide options {#options}

These options apply to every widget on the page. Set them on `window` in a script that runs before the widget loads.

| Option | What it does |
| --- | --- |
| `CAP_LANG` | Forces a [language](#languages) on every widget. |
| `CAP_DISABLE_HAPTICS` | Turns off vibration on every widget. |
| `CAP_CUSTOM_FETCH` | Replaces `fetch` for the challenge and redeem requests. With it set, `data-cap-api-endpoint` is optional and defaults to `/`. |
| `CAP_CSS_NONCE` | Nonce for the widget's `<style>` tag. Also used for scripts when `CAP_SCRIPT_NONCE` isn't set. |
| `CAP_SCRIPT_NONCE` | Nonce for the scripts the widget injects, which are the instrumentation frame and the decompression fallback. |
| `CAP_ISOLATE` | Runs the instrumentation frame without your page's origin. See [frame isolation](#pages-with-an-html-injection-bug). |
| `CAP_CUSTOM_WASM_URL` | URL of `cap_wasm_bg.wasm`, the SHA-256 solver. |
| `CAP_CUSTOM_HASHWX_URL` | URL of `hashwx.wasm`, the HashWX solver. |
| `CAP_PAKO_URL` | URL of `pako_inflate.min.js`, which the widget loads only in browsers without `DecompressionStream`. |
| `CAP_DISABLE_WIDGET_REF` | Leaves your page's address out of the link behind the widget's Cap credit. |
| `CAP_DEBUG` | Logs each step of fetching and solving to the console. |
| `CAP_SILENT` | Turns off all of the widget's console output. |

## Content Security Policy

The widget works under a strict Content Security Policy without `'unsafe-eval'` or `'unsafe-inline'`. Your policy needs these sources:

| Directive | Source | Why |
| --- | --- | --- |
| `script-src` | `'nonce-...'` or the widget's host | Widget script and instrumentation frame |
| `script-src` | `'wasm-unsafe-eval'` | WebAssembly solver |
| `worker-src` | `blob:` | Solver workers |
| `connect-src` | Your Cap server, and `cdn.jsdelivr.net` unless you [self-host](#self-hosting-the-widget) | Challenges and WASM downloads |
| `style-src` | `'nonce-...'` | The widget's `<style>` tag |

### Nonce setup {#give-the-widget-your-nonce}

The [instrumentation](./instrumentation.md) frame inherits your page's policy and needs your nonce to run. Set `CAP_SCRIPT_NONCE` and `CAP_CSS_NONCE` before the widget loads:

```html
<script nonce="r4nd0m">
  window.CAP_SCRIPT_NONCE = "r4nd0m";
  window.CAP_CSS_NONCE = "r4nd0m";
</script>
<script nonce="r4nd0m" src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
```

The matching header looks like this:

```
Content-Security-Policy: script-src 'nonce-r4nd0m' 'wasm-unsafe-eval'; worker-src blob:; style-src 'nonce-r4nd0m'; connect-src 'self' https://cdn.jsdelivr.net
```

Generate a new nonce for every response. If you serve the widget from capd's `/assets`, allow your Cap server in `script-src` and `connect-src` and drop jsDelivr. If you load pako from a host other than jsDelivr, set `CAP_PAKO_URL` and allow that host in `script-src`.

Without the nonce, the solve fails with "Blocked by this page" and the error code `instr_csp_blocked`. Without `'unsafe-eval'`, the solve still works and gets the `csp_eval_blocked` risk flag, which never counts in the visitor's favor.

### Frame isolation {#pages-with-an-html-injection-bug}

By default the instrumentation script from the server in `data-cap-api-endpoint` runs with your page's origin and, once you set `CAP_SCRIPT_NONCE`, your nonce. Set `window.CAP_ISOLATE = true` in either of these cases:

| Case | Risk |
| --- | --- |
| The page relies on a nonce-based policy to contain HTML injection | An attacker who can inject HTML adds a `<cap-widget>` pointing at their own server, and that server's script runs with your origin and nonce. The injection bug becomes cross-site scripting. |
| The endpoint is a server you don't control | Whoever runs that server, or takes it over, can run script with your page's origin. |

Set it from a script next to your nonce, not as an attribute, since injected HTML can set attributes but can't run script. An isolated frame can't read or change your page, cookies or storage. It still runs the [automated browser checks](./instrumentation.md#automated-browser-detection), but it can't record interactions, a behavior trace or AI agent markers, which affects the solve like this:

| Key setting | Result |
| --- | --- |
| Reports those signals only | Accepted with the `isolated_frame` risk flag |
| Blocks automated interactions, blocks agents, or blocks on behavior score | Rejected with `instr_isolated` |

## Self-hosting the widget

By default the widget script and its two WASM solver files come from jsDelivr. To serve them from your own domain:

1. Serve the script yourself. Either import `cap-widget` through your bundler, or turn on capd's [widget files](./capd/options.md#asset-server) and load `/assets/widget.js` from your Cap server.
2. Point the solver at your copies of the WASM files before the widget solves anything. capd serves them at `/assets/cap_wasm_bg.wasm` and `/assets/hashwx.wasm`.

```html
<script>
  window.CAP_CUSTOM_WASM_URL = "https://cap.example.com/assets/cap_wasm_bg.wasm";
  window.CAP_CUSTOM_HASHWX_URL = "https://cap.example.com/assets/hashwx.wasm";
</script>
<script src="https://cap.example.com/assets/widget.js"></script>
```

With a bundler, set the two globals before `import "cap-widget"` runs.

Browsers without `DecompressionStream` still load pako from jsDelivr. To remove that request too, host `pako_inflate.min.js` from [pako 2.1.0](https://www.npmjs.com/package/pako) yourself and set `CAP_PAKO_URL`.
