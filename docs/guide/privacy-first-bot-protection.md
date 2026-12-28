---
title: "Privacy-First Bot Protection Without Tracking Cookies"
description: "Bot protection tools compared on cookies, fingerprinting and where visitor data goes: Cap, ALTCHA, Friendly Captcha, Turnstile, hCaptcha and reCAPTCHA."
faq:
  - q: What is the best privacy-first CAPTCHA?
    a: "A self-hosted one, because visitor data stays on your server. Cap includes a server and a dashboard, and ALTCHA is a library for your own backend. Friendly Captcha is the closest hosted option."
  - q: Is there a CAPTCHA that doesn't use cookies?
    a: "Yes. The widgets of Cap, ALTCHA and Friendly Captcha work without cookies."
  - q: Do I need a cookie banner for Cap?
    a: "Cap's widget sets no cookies. Cap Gate sets one first-party cookie that remembers that a visitor passed the check. Ask your lawyer how your country treats security cookies."
  - q: Does Cap collect personal data?
    a: "Your own Cap server stores visitor IP addresses in its event log, in full for 60 days by default. You can shorten them right away or not keep them at all."
---

# Privacy-first bot protection without tracking cookies

Cap is the best fit if you want bot protection that keeps visitor data on your own server and sets no cookies on your forms. ALTCHA suits you if you'd rather verify visitors inside your own backend, and Friendly Captcha if you want a company in the EU to host it.

::: tip Bias
Cap's maintainers wrote this comparison.
:::

## Comparison

| | Where visitor data goes | Cookies | Open source | Cost |
| :-- | :-- | :-- | :-- | :-- |
| **Cap** | Your server | None from the widget | ✅ Apache 2.0 | Free |
| ALTCHA | Your server, with the open-source version | None | ✅ MIT | Free, with paid versions |
| Friendly Captcha | Friendly Captcha | [None](https://friendlycaptcha.com/privacy/) | 🟨 Clients only | From €9 a month for commercial sites |
| Cloudflare Turnstile | Cloudflare | One, only with [pre-clearance](https://developers.cloudflare.com/cloudflare-challenges/concepts/clearance/#pre-clearance-support-in-turnstile) | ❌ | Free |
| hCaptcha | hCaptcha | See its [privacy policy](https://www.hcaptcha.com/privacy) | ❌ | Free, with paid plans |
| reCAPTCHA | Google | [`_GRECAPTCHA`](https://docs.cloud.google.com/recaptcha/docs/faq) | ❌ | Free up to 10,000 assessments a month |

## What to check in a privacy claim

"Privacy-friendly" has no fixed meaning, so ask these questions about any tool:

1. **Which servers does the visitor's browser contact?** Open the network tab on a page with the widget. A tool can be self-hosted and still load its script from a CDN. Cap loads its widget from jsDelivr until you [host the files yourself](./widget.md#self-hosting-the-widget).
2. **What does the server keep, and for how long?** An IP address is personal data in the EU, even when no cookie is involved.
3. **What decides who passes?** A tool that scores visitors by their history needs to recognize them across sites. A proof of work doesn't need to know who they are.
4. **Can you read the code?** Without the server's source, you have to take the vendor's word for the first three answers.

## Cap's own answers

- **Requests.** The widget only talks to your Cap server, apart from the files it loads from jsDelivr by default.
- **Storage.** Your server keeps IP addresses in full for 60 days, then shortens them. You can shorten them right away or not keep them. It also keeps a keyed hash of browser traits with each solve, unless you turn event storage off.
- **Decision.** Cap runs a [proof of work](./hashwx.md) and a [browser check](./instrumentation.md). On keys with the default settings it also scores pointer movement and key timing, and never records which keys were pressed.
- **Code.** The widget and the server are both under Apache 2.0.

Everything the server stores, and how to turn each item off, is listed under [compliance](./compliance.md#stored-data).

## Whole sites

A verification page in front of a site has to remember who passed, or visitors would solve it on every page. [Cap Gate](./gate/index.md) does this with one signed, first-party cookie, which lasts 7 days by default and isn't readable by scripts. Other gates are in [open-source tools to block AI scrapers](./open-source-anti-bot-tools.md).

## FAQ

### What is the best privacy-first CAPTCHA?

A self-hosted one, because visitor data stays on your server. Cap includes a server and a dashboard, and ALTCHA is a library for your own backend. Friendly Captcha is the closest hosted option.

### Is there a CAPTCHA that doesn't use cookies?

Yes. The widgets of Cap, ALTCHA and Friendly Captcha work without cookies.

### Do I need a cookie banner for Cap?

Cap's widget sets no cookies. Cap Gate sets one first-party cookie that remembers that a visitor passed the check. Ask your lawyer how your country treats security cookies.

### Does Cap collect personal data?

Your own Cap server stores visitor IP addresses in its event log, in full for 60 days by default. You can shorten them right away or not keep them at all.

## See also

- [Quickstart](./index.md)
- [Compliance](./compliance.md)
- [Best CAPTCHA alternatives in 2026](./best-captcha-alternatives.md)
