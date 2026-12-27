---
outline: [2, 3]
description: "How Cap's instrumentation check confirms a real browser, and how its automation, scripted click, behavior and AI agent checks work."
---

# Instrumentation

Instrumentation is Cap's browser check. For each challenge your server writes a new script, and only a real browser page works out the right answer. The script can also look for automation tools and AI agents, and score how the pointer and keyboard were used.

A wrong or missing answer always fails the solve. Signs of automation only add a flag until you turn blocking on. Instrumentation is on by default for new keys in capd, and in the [core library](./capjs-core.md#instrumentation) you turn it on yourself.

<InstrumentationFlow />

## Browser check

The script is a short JavaScript program with random arithmetic that the server has never sent before. The widget runs it in an iframe while the browser does the [computation](./hashwx.md) part of the challenge. The program confirms that it runs in a real page rather than in Node, Bun or Deno, collects facts about the browser and, depending on the key's settings, about clicks, key presses and pointer movement, and hashes them into its answer. If a client edits the collected data, the answer no longer matches and the solve fails with `failed_challenge`.

By default the frame shares your page's origin, so it can see clicks and key presses on your form. On pages with a strict Content Security Policy, set [`CAP_SCRIPT_NONCE`](./widget.md#give-the-widget-your-nonce). On pages with an HTML injection bug, or when the endpoint is a server you don't control, [isolate the frame](./widget.md#pages-with-an-html-injection-bug) with `CAP_ISOLATE`.

## capd settings

Each check has a setting on the key's **Protection** page in capd, and an option in the [core library](./capjs-core.md#instrumentation-options). **Flag** lets the solve through and adds a risk flag, a short label that your backend gets from `/siteverify` in `riskFlags` and that you can see in the dashboard. **Block** fails the solve. To read the code behind a check, open its **…** menu and pick **Details**.

| Check | capd setting | New keys | Failure code |
| --- | --- | --- | --- |
| [Obvious bots](#automated-browser-detection) | **Obvious bots**: Flag or Block | Block | `instr_automated_browser` |
| [Disguised bots](#automated-browser-detection) | **Disguised bots**: Flag or Block | Flag | `instr_automated_browser` |
| [Scripted clicks](#interaction-detection) | **Scripted clicks**: Allow, Flag or Block | Allow | `instr_automated_interaction` |
| [Behavior](#behavior-scoring) | **Robotic movement**: Allow, Flag or Block | Flag | `behavior_automated` |
| [AI agents](#ai-agent-detection) | **AI agents**: Flag or Block | Flag | `behavior_agent` |

The defaults are those of the Balanced level in the dashboard. A key made through the API starts with **Robotic movement** on **Allow** and **Obvious bots** on **Flag**.

## Automated browser detection

The program collects browser signals with a script in [`core/signals`](https://github.com/tiagozip/cap/tree/main/core/signals). It writes nothing to the visitor's storage and makes no network requests.

| Signal | Result |
| --- | --- |
| A Node `process` object, `navigator.webdriver` in a fresh frame, globals from Selenium, PhantomJS, Nightmare or another automation framework, six identical `Math.random` values, no signal result, or required signals that are missing or malformed | `signals_bot`, which fails the solve when the key blocks automation tools. The check's detail starts with `missing:` when signals were absent. |
| An embedded browser such as CefSharp, a browser missing most modern APIs, or globals from attack tools such as BeEF | `signals_bot_hints` risk flag |
| Patched navigator values, forged plugin prototypes, or a user agent that changed during the check | `signals_tamper` risk flag |

The signals script doesn't use `eval` or `new Function`, so it runs under a strict Content Security Policy.

The program also runs checks of its own that fail the solve when the key blocks automation tools:

| Group | Checks |
| --- | --- |
| Automation flags | `webdriver_true`, `webdriver_stripped`, `headless_token`, `juggler_package`, `stealth_patches`, `devtools_globals`, `chromedriver_globals`, `driver_flash` |
| A browser that contradicts itself | `gecko_contradiction`, `chrome_object_missing`, `worker_mismatch`, `arch_mismatch`, `webgl_render_mismatch`, `plugin_list_forged`, `request_init_engine` |
| A window or viewport that doesn't fit the screen | `window_exceeds_screen`, `viewport_override`, `gecko_window_geometry` |
| Text measurement and missing data | `geometry_quantized`, `geometry_unmeasured`, `probe_incomplete` |

`blockedBy` lists the checks that failed. It can also name `automation_globals`, `stealth_descriptors`, `html_automation_attr`, `software_renderer`, `native_tamper` or `signals_tamper` when a stricter check in the page found the same sign. The other checks only add risk flags. In the core library, set `blockAutomatedBrowsers: true` to block. In capd, `blockAutomatedBrowsers` is the **Disguised bots** setting.

capd also has a separate **Obvious bots** setting for browsers that openly say they're automated, which are the solves with `webdriver_true`, `headless_token`, `juggler_package`, `automation_globals`, `driver_flash` or `chromedriver_globals`. In the API it's `obviousBots`, set to `off`, `report`, `harder`, `block` or `allow`. While it's `null`, those browsers follow **Disguised bots**.

Blocking also stops your own Puppeteer, Playwright or Selenium tests, so use a separate key for them or flag instead.

## Interaction detection

Interaction detection is experimental. It counts clicks and key presses that a script dispatched instead of the visitor, and three or more of either trigger the check. The program never reads field values, and it ignores events in password, one-time code and payment card fields.

A flagged solve gets `interaction_synthetic_clicks` or `interaction_synthetic_keydowns` in its risk flags, and a blocked one fails with `instr_automated_interaction`.

## Behavior scoring

Behavior scoring records how the pointer reached the widget and the rhythm of key presses. It records when keys were pressed, never which keys. The server turns that trace into a score from 0 to 1 and a verdict.

| Verdict | When |
| --- | --- |
| `ok` | The score is below 0.4. |
| `suspicious` | The score is 0.4 or higher, and below the threshold. |
| `automated` | The score reached the threshold, which is 0.75 by default. |
| `no_interaction` | Nothing pressed the widget, and the score is below 0.4. |
| `agent` | An [AI agent](#ai-agent-detection) was detected. |
| `missing` | The result has no behavior trace. |

When **Robotic movement** is on, click its name to open these controls:

| Control | What it does |
| --- | --- |
| **Block when Cap is this sure**, or **Flag when Cap is this sure** | Sets the threshold, from 40% to 100%. |
| **Count weak signals** | Turns on strict mode. Scores made only of weak signals are otherwise capped at 0.6, below the default threshold. Strict mode catches more bots, and it also flags some people who use voice control. |
| **Require a click or key press** | Fails `no_interaction` verdicts with `behavior_no_interaction`. It only appears with **Block**, and new keys leave it off. |

### Click or key press requirement {#require-a-click-or-key-press}

[Invisible](./invisible.md) and [floating](./floating.md) widgets call `solve()` without a press on the widget, so leave **Require a click or key press** off on keys that use them. In the core library, `requireInteraction` defaults to `true`, so set `requireInteraction: false` in the `behavior` policy for routes that serve invisible or floating widgets.

## AI agent detection

Cap names AI agents from marks their tools leave in the page, from click and typing patterns, and from the `User-Agent` and signed `Signature-Agent` headers on the redeem request. A detected agent adds `agent:<name>` to the risk flags. In capd, set **AI agents** to **Flag** to let them through with that risk flag, or to **Block** to stop the ones identified with high confidence. Click **AI agents** to open two more controls. **Block unconfirmed agents too** also stops the less certain matches, and **Allow agents that sign their requests** lets agents with a verified [Web Bot Auth](https://datatracker.ietf.org/doc/draft-meunier-web-bot-auth-architecture/) signature through. A blocked agent fails with `behavior_agent`.

## Limits

The program runs on a machine the attacker controls. Cap makes faking it cost more than running it, and a failed check can never be turned into a pass. Cap still can't tell why a person is at the keyboard. It doesn't stop paid human solvers, agents whose input arrives as ordinary operating system events, or browsers rebuilt from source to hide automation. The computation still charges each of those solves, and capd's rate limits and rules stop the ones that keep coming back. You can also read [what else gets past Cap](./workings.md#what-cap-can-t-stop), or look up a failure in [error codes](./error-codes.md).

## Earlier widget releases {#widgets-from-earlier-releases}

Widgets from earlier releases keep solving against a new server, and their solves carry the `legacy_widget` risk flag. They fail with `instr_widget_outdated` on keys that block automation tools, block scripted clicks, block on the behavior score, or block AI agents, until you update the widget. A widget in an isolated frame fails the same way with `instr_isolated`.
