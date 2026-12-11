---
outline: deep
description: "How Cap fits GDPR, CCPA and WCAG 2.2 when you self-host it: what data it handles, where that data stays, and which third parties are involved."
---

# Compliance

Cap runs on your own infrastructure, so the data it handles stays with you and you remain the only controller. It sets no cookies on your visitors, and verification data never leaves your servers.

The widget files are the exception. By default, the widget script and its WebAssembly files load from jsDelivr, and browsers without `DecompressionStream` also load a small decompression library from there. [Self-hosting the widget](./widget.md#self-hosting-the-widget) removes those requests.

<Compliance />
