---
description: "Floating mode keeps the Cap widget hidden until a button is pressed, then shows it next to the button and solves."
---

# Floating mode

Floating mode keeps the widget hidden until someone presses a button. The widget then appears next to the button and solves, and once it has a token, it hides again and presses the button for the visitor. On a submit button, that means the form goes on to submit with the token in it.

## Setup

1. Load the floating script after the widget:

   ```html
   <script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
   <script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>/cap-floating.min.js"></script>
   ```

   With a bundler, import `cap-widget/cap-floating.min.js` after `cap-widget`. If you serve the widget from capd's [widget files](./capd/options.md#asset-server), the floating script is at `/assets/floating.js`.

2. Give the button a `data-cap-floating` attribute with a CSS selector for the widget:

   ```html
   <form action="/submit" method="POST">
     <cap-widget id="cap" data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
     <button type="submit" data-cap-floating="#cap">Submit</button>
   </form>
   ```

The script also picks up buttons that you add to the page later. If the selector matches nothing, it throws an error that names the selector.

## Click behavior

The script holds back the visitor's first click, so the form doesn't submit yet and the button's other click handlers don't run. After the solve, it sets `data-cap-token` on the button to the token and `data-cap-progress` to `done`, then clicks the button again and lets that click through. The token is also in the widget's hidden `cap-token` field, so a form submits it like any other.

A token only works once, so clicking the button again resets the widget and solves for a new one.

If the solve fails, the widget stays open and shows the reason, and the button's click stays held back. The visitor can retry by clicking the widget or the button.

## Attributes

These go on the button:

| Attribute | Default | What it does |
| --- | --- | --- |
| `data-cap-floating` | None | Selector of the widget to show. Required. |
| `data-cap-floating-position` | `top` | Shows the widget above (`top`) or below (`bottom`) the button. The widget never leaves the window, so it covers the button when there's no room on that side. |
| `data-cap-floating-offset` | `8` | Gap between the button and the widget, in whole pixels. `0` counts as `8`. |

## Behavior scoring

The widget starts solving as soon as it appears, so the visitor never clicks it. On keys that [score behavior](./instrumentation.md#behavior-scoring) and [require a click or key press](./instrumentation.md#require-a-click-or-key-press), floating solves fail the same way [invisible](./invisible.md#keys-with-behavior-scoring) ones do.
