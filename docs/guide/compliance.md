---
outline: deep
description: "How Cap fits GDPR, CCPA and WCAG 2.2 when you self-host it: what data it handles, where that data stays, and which third parties are involved."
---

# Compliance

Cap runs on your own infrastructure, so the data it handles stays with you and you remain the only controller. It sets no cookies on your visitors, and verification data never leaves your servers.

The widget files are the exception. By default, the widget script and its WebAssembly files load from jsDelivr, and browsers without `DecompressionStream` also load a small decompression library from there. [Self-hosting the widget](./widget.md#self-hosting-the-widget) removes those requests.

## Data capd stores {#stored-data}

capd is the Cap server. Everything in this table stays in your own database.

| Data | Default | How to change it |
| :-- | :-- | :-- |
| Visitor IP addresses, in the event log | Kept in full for 60 days, then shortened to the /24 for IPv4 or the /48 for IPv6 | Set **Visitor IP addresses** to **Shorten right away** or **Don't keep** |
| Events, with the country, network, browser and result of each attempt | Kept until you set a limit | [Set a retention period](./capd/index.md#retention), or store no events with `ANALYTICS=off` |
| A [pawprint](./capd/account-signals.md#device-pawprints), which is a keyed hash of browser traits such as the graphics card and fonts, and the time zone | Kept with each solve's event | Set a retention period, or store no events with `ANALYTICS=off` |
| Pointer movement and key timing, never which keys | Collected on keys made with the Balanced or Strict level, and Balanced is the default | Set [**Robotic movement**](./instrumentation.md#behavior-scoring) to **Allow** for a key |
| Dashboard sign-ins, failed attempts and changes, with the IP address and browser they came from | Kept for 90 days in the audit log | Not configurable |
| Accounts, by a keyed hash of the email or username | Not collected | Send [account data](./capd/accounts.md) from your backend, and [export or erase it](./capd/account-settings.md#data-requests) on request |

The first two settings are under **Instance settings > Data > Event storage**. In many places, including the EU, an IP address is personal data, so your privacy policy should mention it if you keep it.

capd also asks `updates.trycap.dev` for new versions once a day and sends anonymous usage counts and scrubbed crash reports with it. No visitor data is included, and you can [turn it off](./capd/options.md#update-checks).

When you open an event in the dashboard, your browser loads a map of the visitor's area from OpenFreeMap. The request doesn't include the visitor's IP address, and you can [turn the map off or use your own map server](./capd/options.md#event-map).

<Compliance />
