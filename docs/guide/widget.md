---
outline: [2, 3]
description: "Install the Cap widget, use it in a form or a framework, and configure its events, attributes, labels, styling and Content Security Policy."
---

# Widget

The widget is a `<cap-widget>` custom element that you place in your page. It fetches a challenge from your Cap server, solves it in Web Workers with WebAssembly, and hands you a token that your backend checks with `/siteverify`.

Because it's a standard web component, the same element works in plain HTML and in every framework. To solve without showing anything, use [invisible mode](./invisible.md). To show the widget only when someone presses a button, use [floating mode](./floating.md). If it fails for you or your visitors, [find the cause from what the widget shows](./error-codes.md#what-the-visitor-sees).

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

If you send the form with `fetch`, the token is already in the form data. A token can only be verified once, so reset the widget when your server turns the form down for another reason, such as a wrong password:

```html
<form id="signup">
  <input name="email" type="email" required>
  <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Sign up</button>
</form>

<script>
  const form = document.querySelector("#signup");
  const widget = form.querySelector("cap-widget");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await fetch("/signup", { method: "POST", body: new FormData(form) });
    if (!res.ok) widget.reset();
  });
</script>
```

If the widget isn't in a form, listen for the `solve` event:

```js
const widget = document.querySelector("cap-widget");

widget.addEventListener("solve", (e) => {
  const { token } = e.detail;
});
```

### Methods and properties {#methods}

| Member | What it does |
| --- | --- |
| `solve(options?)` | Starts a solve, the same as a click, and returns a promise for `{ success, token }`. If the widget already holds a token, it resolves to that token. `options.action` replaces [`data-cap-action`](#attributes) for this call only, and a token held for another action is solved again. |
| `reset()` | Clears the token and the hidden input, cancels a solve that's still running, and fires `reset`. The canceled `solve()` promise rejects with the code `solve_failed`, and no `error` event fires. |
| `token` | The current token until it expires, or `null`. `tokenValue` returns the same value. |
| `setWorkersCount(n)` | Changes the number of solver workers, with the same limits as `data-cap-worker-count`. |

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

This works in Preact and in React 19 apps that render only in the browser. For Next.js, other server rendering or React 18, use the [ref version](#server-rendering). In TypeScript, [declare the element](#typescript) first.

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

### Server rendering {#server-rendering}

The widget only runs in the browser, and importing `cap-widget` on the server does nothing. Load it after the page has mounted. In React, an earlier import causes a hydration mismatch, because the widget adds its hidden input before React takes over the page. React doesn't attach `onsolve` to server-rendered elements either, so listen through a ref:

```jsx
"use client";

import { useEffect, useRef } from "react";

export default function Captcha({ onToken }) {
  const widget = useRef(null);

  useEffect(() => {
    import("cap-widget");
    const { current } = widget;
    const onSolve = (e) => onToken(e.detail.token);
    current.addEventListener("solve", onSolve);
    return () => current.removeEventListener("solve", onSolve);
  }, [onToken]);

  return <cap-widget ref={widget} data-cap-api-endpoint="https://cap.example.com/<site-key>/" />;
}
```

In Nuxt, call `import("cap-widget")` inside `onMounted`, and set `isCustomElement` from the Vue tab under `vue.compilerOptions` in `nuxt.config`. In SvelteKit, call the import inside `onMount`. Both keep the event syntax from the tabs above.

### TypeScript {#typescript}

The package has types for the element and its events, so `document.querySelector("cap-widget")` is typed. React's JSX doesn't know the tag until you declare it. Save this as `cap-widget.d.ts` in your project:

```ts
import type { DetailedHTMLProps, HTMLAttributes } from "react";
import type { CapErrorEvent, CapProgressEvent, CapResetEvent, CapSolveEvent, CapWidget } from "cap-widget";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "cap-widget": DetailedHTMLProps<HTMLAttributes<CapWidget>, CapWidget> & {
        [attribute: `data-cap-${string}`]: string | undefined;
        required?: boolean;
        onsolve?: (event: CapSolveEvent) => void;
        onprogress?: (event: CapProgressEvent) => void;
        onerror?: (event: CapErrorEvent) => void;
        onreset?: (event: CapResetEvent) => void;
      };
    }
  }
}
```

## Events

Each event is a `CustomEvent` that bubbles and crosses the shadow DOM boundary.

| Event | Fires when | `detail` |
| --- | --- | --- |
| `solve` | The challenge is solved and redeemed | `{ token }` |
| `progress` | Solving progresses | `{ progress }`, from 0 to 100 |
| `error` | Something fails | `{ isCap, code, message, reference? }`, with one of the [error codes](./error-codes.md) |
| `reset` | The widget resets, including when its token expires | `{}` |

A token from capd is valid for 2 hours. When it expires, the widget empties the hidden input and fires `reset`.

In plain HTML, you can put the name of a global function in the `onsolve`, `onprogress`, `onerror` or `onreset` attribute instead of calling `addEventListener`:

```html
<script>
  function onVerified(e) {
    console.log(e.detail.token);
  }
</script>
<cap-widget onsolve="onVerified" data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
```

## Attributes

| Attribute | Default | What it does |
| --- | --- | --- |
| `data-cap-api-endpoint` | None | Your server's endpoint. Required unless you set [`CAP_CUSTOM_FETCH`](#options). |
| `data-cap-worker-count` | The number of CPU cores, or 8 if the browser doesn't report it | Number of Web Workers that solve in parallel. Values above the number of cores or above 16 are ignored. |
| `data-cap-hidden-field-name` | `cap-token` | Name of the hidden form input. |
| `data-cap-action` | None | Names the form, such as `login` or `signup`. capd signs it into the token, so `/siteverify` can [reject a token solved on another form](./index.md#actions). Letters, digits, `_`, `.`, `/` and `-`, up to 64 characters. |
| `data-cap-lang` | The browser's language | Forces a [language](#languages), such as `de`. |
| `data-cap-i18n-<key>` | | Replaces one [label](#labels). |
| `data-cap-troubleshooting-url` | Cap's troubleshooting page | Where the **Get help** link points when a solve is blocked or rejected. Your own page can show the visitor `reference` from the `error` event when the server rejected them. Failures with an `instr_` code have no `reference`. |
| `data-cap-disable-haptics` | Off | Turns off vibration on phones. |
| `data-cap-theme` | Your page's `color-scheme` | Pins the [theme](#styling) to `light` or `dark`. |
| `required` | Off | Blocks form submission until the widget is solved. |

The default **Get help** link passes Cap's troubleshooting page a diagnostic report in the URL fragment, with the widget version, page address, browser, attributes and failure reason. A custom URL gets no report.

## Styling

The widget draws itself in a shadow root, so the page's own CSS doesn't reach it. It's light unless your page opts into dark with the CSS `color-scheme` property or a `color-scheme` meta tag. With `color-scheme: light dark`, it follows the visitor's system setting. With `color-scheme: dark`, it's always dark. If your site has its own theme switch, pin the widget to match with `data-cap-theme="light"` or `data-cap-theme="dark"`.

To restyle it, set CSS variables on `cap-widget`. A variable set this way applies to both themes, so put dark colors under a selector that matches only your dark theme:

```css
cap-widget {
  --cap-border-radius: 8px;
  --cap-spinner-color: #4f46e5;
}

.dark cap-widget {
  --cap-spinner-color: #a5b4fc;
}
```

| Variable | Default, light / dark | What it styles |
| --- | --- | --- |
| `--cap-background`, `--cap-color` | `#fdfdfd`, `#212121` / `#1c1c1f`, `#ececef` | Background and text |
| `--cap-border-color`, `--cap-border-radius` | `#dddddd8f` / `#34343a`, radius `14px` | Widget border |
| `--cap-widget-width`, `--cap-widget-height` | `260px`, `58px` | Widget size |
| `--cap-widget-padding`, `--cap-gap` | `14px`, `15px` | Space inside the widget, and between the checkbox and the label |
| `--cap-font` | The system font | Text |
| `--cap-font-size`, `--cap-font-weight` | `15px`, `500` | Label text. A label too long for one line wraps onto a second. |
| `--cap-checkbox-size`, `--cap-checkbox-margin` | `25px`, `2px` | Checkbox size and the space above and below it |
| `--cap-checkbox-border`, `--cap-checkbox-border-radius` | `1.5px solid`, in the text color mixed 45% into the background, radius `7px` | Checkbox border |
| `--cap-checkbox-background` | `transparent` | Checkbox background |
| `--cap-spinner-color`, `--cap-spinner-background-color` | The text color, `#ececef` / `#2f2f35` | Progress ring and the track behind it |
| `--cap-spinner-thickness` | `3` | Stroke width of the progress ring, without a unit |
| `--cap-checkmark`, `--cap-error-cross` | Built-in animated marks | Images shown after a solve and after a failure without a **Get help** link, as CSS `url()` values |
| `--cap-focus-ring` | `#0066cc` / `#5aa2ff` | Keyboard focus outline |
| `--cap-troubleshoot-color` | `#0b5cad` / `#7db3ff` | **Get help** link, and the outline when `required` blocks a submit |
| `--cap-invalid-border-color`, `--cap-invalid-ring-color` | The link color, and the link color at 22% | Border and ring when `required` blocks a submit |

For anything the variables don't cover, select one of the four shadow parts with `::part()`: `trigger`, `checkbox`, `label` and `troubleshoot`.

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
| `slow-label` | Still working on it… | While solving, after 5 seconds |
| `solved-label` | You're a human | After a solve |
| `failed-label` | Something went wrong | After a failed solve. `error-label` also sets it. |
| `offline-label` | No connection | After a request can't reach its server, because the visitor is offline or the browser blocked it |
| `timeout-label` | Took too long | After the instrumentation check times out |
| `retry-label` | Retry | After a failed solve, next to the reason |
| `expired-label` | Expired | After the token expires |
| `verify-again-label` | Verify again | After the token expires, next to **Expired** |
| `blocked-label` | Couldn't verify this browser | When the server rejects the solve and gives a reason |
| `instr-error-label` | Couldn't start verification | When the instrumentation check fails to run |
| `unavailable-label` | Verification unavailable | When the endpoint is missing or refuses the challenge request, or the widget can't solve that type of challenge |
| `csp-error-label` | Blocked by this website | When the page's [policy](#content-security-policy) blocks the instrumentation frame |
| `required-label` | Please verify you're human | The browser's message and the tip above the checkbox when `required` blocks a submit |
| `troubleshooting-label` | Get help | The link under a blocked solve |
| `wasm-disabled` | Enable WASM for significantly faster solving | Banner shown when the browser has WebAssembly turned off. It has no translations. |
| `group-aria-label` | Cap verification | Screen readers, the widget as a whole |
| `verify-aria-label` | None | Screen readers, before the click. The button is named by its visible label unless you set this. |
| `verifying-aria-label` | Verifying you're a human, please wait | Announced to screen readers, while solving |
| `verified-aria-label` | We have verified you're a human, you may now continue | Announced to screen readers, after a solve |
| `error-aria-label` | The visible reason | Announced to screen readers, after a failed solve |
| `expired-aria-label` | Verification expired, click to verify again | Announced to screen readers, after the token expires |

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
| `CAP_DONT_SKIP_REDEFINE` | Defines `cap-widget` even if another script already did. Without it, a second copy of the widget keeps the first definition and logs a warning. Browsers refuse to define an element twice, so this only helps with a custom element registry that allows it. |
| `CAP_DEBUG` | Logs each step of fetching and solving to the console. |
| `CAP_SILENT` | Turns off all of the widget's console output. |

## Content Security Policy

The widget works under a strict Content Security Policy without `'unsafe-eval'` or `'unsafe-inline'`. Your policy needs these sources:

| Directive | Source | Why |
| --- | --- | --- |
| `script-src` | `'nonce-...'`, or the widget's host if you don't use instrumentation | Widget script and instrumentation frame |
| `script-src` | `'wasm-unsafe-eval'` | WebAssembly solver |
| `worker-src` | `blob:` | Solver workers |
| `connect-src` | Your Cap server, and `cdn.jsdelivr.net` unless you [self-host](#self-hosting-the-widget) | Challenges and WASM downloads |
| `style-src` | `'nonce-...'` | The widget's `<style>` tag |

<CspFixer />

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
Content-Security-Policy: script-src 'nonce-r4nd0m' 'wasm-unsafe-eval'; worker-src blob:; style-src 'nonce-r4nd0m'; connect-src 'self' https://cap.example.com https://cdn.jsdelivr.net
```

Generate a new nonce for every response. If you serve the widget from capd's `/assets`, set the URLs from [self-hosting](#self-hosting-the-widget), allow your Cap server in `script-src` and `connect-src`, and drop jsDelivr.

Without `'wasm-unsafe-eval'`, HashWX can't run and SHA-256 falls back to a slower JavaScript solver. Without the nonce, the solve fails with "Blocked by this website" and the error code `instr_csp_blocked`. Without `'unsafe-eval'`, the solve still works and gets the `csp_eval_blocked` risk flag, which never counts in the visitor's favor.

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

By default the widget script, its two WASM solver files and pako, which only browsers without `DecompressionStream` load, come from jsDelivr. To serve them from your own domain:

1. Serve the script yourself. Either import `cap-widget` through your bundler, or turn on capd's [widget files](./capd/options.md#asset-server) and load `/assets/widget.js` from your Cap server.
2. Point the widget at your copies of the other files before it solves anything. capd serves them at `/assets/cap_wasm_bg.wasm`, `/assets/hashwx.wasm` and `/assets/pako_inflate.min.js`.

```html
<script>
  window.CAP_CUSTOM_WASM_URL = "https://cap.example.com/assets/cap_wasm_bg.wasm";
  window.CAP_CUSTOM_HASHWX_URL = "https://cap.example.com/assets/hashwx.wasm";
  window.CAP_PAKO_URL = "https://cap.example.com/assets/pako_inflate.min.js";
</script>
<script src="https://cap.example.com/assets/widget.js"></script>
```

With a bundler, set the three globals before `import "cap-widget"` runs.

If you don't use capd's widget files, host `pako_inflate.min.js` from [pako 2.1.0](https://www.npmjs.com/package/pako) yourself and allow its host in `script-src`.

## States

| State | What the visitor sees |
| --- | --- |
| Ready | An empty checkbox and **Verify you're human**. |
| Verifying | The checkbox turns into a ring that fills as solving progresses, next to **Verifying...**. After 5 seconds the label changes to **Still working on it…**. |
| Verified | The ring closes into a green check, next to **You're a human**. |
| Failed | A red cross and the reason, such as **Something went wrong. Retry** or **No connection. Retry**. Clicking the widget starts a new attempt. |
| Expired | **Expired. Verify again**, once the token runs out. |
| Blocked | The reason, such as **Couldn't verify this browser**, with a **Get help** link to the [troubleshooting page](#attributes). |
| Submitted without verifying | When `required` blocks a submit, the widget gets a blue outline. If it's the first unfinished field, it also scrolls into view, takes focus and shows **Please verify you're human** above it. Both last 4 seconds or until verification starts. A script that calls `checkValidity()` never moves focus. |

When the visitor's system asks for reduced motion, the widget switches between states without any animation.

## Solve timing {#when-it-fetches-and-solves}

The widget starts working before the visitor clicks it, so for most visitors the click finishes at once.

| Proof of work | Fetches the challenge | Starts solving |
| --- | --- | --- |
| SHA-256 | When the page loads | 2.5 seconds after the first mouse move, touch or key press anywhere on the page, or on the click if that comes first |
| [HashWX](./hashwx.md) | When the page loads | 2.5 seconds after the first mouse move, touch or key press anywhere on the page, or on the click if that comes first. Before the click it uses one worker at reduced speed. |

A widget that is hidden when the page loads fetches its challenge on the first mouse move, touch or key press after you show it. While it's hidden with `display: none`, `visibility: hidden` or `opacity: 0`, it does nothing until you call `solve()`. If the key checks interactions or scores behavior, the widget waits for the click before it redeems.
