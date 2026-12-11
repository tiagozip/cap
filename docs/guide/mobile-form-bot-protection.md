---
title: "CAPTCHA for Mobile Forms Without the Puzzles"
description: "How to stop bots on mobile forms without image puzzles: what mobile bot protection needs and how Cap's one-tap proof of work works on phones."
faq:
  - q: What is the best CAPTCHA for mobile forms?
    a: "One that never shows an image puzzle and doesn't depend on fingerprint signals that phones and in-app browsers lack. Cap is a single tap on a checkbox, followed by a proof of work that takes 1 to 2 seconds on recent phones."
  - q: How do I stop spam on mobile forms?
    a: "Make each submission cost the sender something. A proof of work is one tap for a person, but a bot sending thousands of submissions has to pay for every one of them in CPU time."
  - q: Is invisible CAPTCHA better on mobile?
    a: "Only if it rarely gets people wrong. Fingerprint and behavioral signals are weaker on phones, which gives invisible systems that rely on them less to go on."
  - q: Does Cap work on mobile?
    a: "Yes. It works in mobile Safari, Chrome and Firefox and in in-app browsers. You can lower the difficulty if your visitors use slower phones."
  - q: What CAPTCHA has the least user friction?
    a: "The ones without visual puzzles: Cap, Turnstile, FriendlyCaptcha, ALTCHA and SilentShield. Cap is the open-source, self-hosted one, and it doesn't depend on a classifier to let people through."
---

# CAPTCHA for mobile forms: bot protection without the puzzles

Bot protection for mobile forms should never show image puzzles, should load a small script, and should work in in-app browsers and privacy browsers without penalizing visitors for missing fingerprint signals. Cap is a free, open-source, self-hosted CAPTCHA that protects forms with a one-tap checkbox, a proof of work and [instrumentation challenges](./instrumentation.md).

## CAPTCHA problems on mobile

Several things that are minor on a desktop get worse on a phone:

- **Image grids don't fit.** "Select all traffic lights" on a 6-inch screen means zooming and mis-taps, and a retry loop takes longer to get through.
- **Keyboards and autofill get interrupted.** A challenge that appears in the middle of a form closes the keyboard, breaks autofill and loses the visitor's place.
- **Invisible systems have less to go on.** Fingerprint and behavioral systems rely on mouse movement and a stable network identity. Phones have no mouse, carriers put many users behind one IP address with carrier-grade NAT, and Safari limits tracking. With less signal it's harder for them to tell people from bots, and a wrong guess becomes a puzzle or a block.
- **In-app browsers.** In-app browsers like Instagram's and Gmail's can look suspicious to fingerprint-based systems.
- **Download size.** In December 2026, reCAPTCHA's main script was about 360 KB gzipped, which a phone on a cellular connection downloads before the visitor has typed anything.

## Mobile requirements

1. **No visual puzzles**, in any fallback.
2. **A pass for real visitors** that doesn't depend on a risk score, which drops for carrier IP addresses and in-app browsers.
3. **A small script**, so protecting the form doesn't slow it down.
4. **Touch-friendly design.** At most one tap, clear progress and no interruption of the keyboard.
5. **A difficulty you control**, so visitors on slower phones don't wait long.

## Cap on mobile forms

- **One tap, then progress.** The visitor taps a checkbox, and a progress percentage fills while the proof of work runs in the browser. There are no images and no typing, and the keyboard stays open. In [floating](./floating.md) or [invisible](./invisible.md) mode nothing is visible until the form is submitted.
- **A small widget.** The widget is one web component with no framework dependency, and its script is about 20 KB gzipped. The [benchmark](./benchmark.md) measures solving on your own device.
- **No privacy penalty.** Cap doesn't treat carrier NAT, an Instagram in-app browser or Safari's tracking prevention as suspicious. The proof of work is the same computation for everyone.
- **A difficulty you set.** You set it per site key in [capd](./capd/options.md), for example lower on checkout and higher on signup.
- **Instrumentation.** [Instrumentation challenges](./instrumentation.md) check for a real browser and catch headless automation that the proof of work alone wouldn't, without profiling the visitor.

Proof of work costs CPU time, and low-end phones solve it more slowly than desktops. At the default difficulty, a solve takes [about a second on a desktop and 1 to 2 seconds on recent phones](./hashwx.md#cost). You can lower the difficulty for slower devices, the widget shows progress while it works, and the visitor solves once per form rather than once per page.

## Mobile comparison

- **reCAPTCHA v2 and hCaptcha** fall back to image grids, which are hardest to use on a phone. More detail is in [Cap vs reCAPTCHA](./alternatives/recaptcha.md) and [Cap vs hCaptcha](./alternatives/hcaptcha.md).
- **reCAPTCHA v3** is invisible but score-based, and the weaker signals on phones, such as shared carrier IP addresses and in-app browsers, can lower scores without you seeing why.
- **Turnstile** is invisible and light, but it relies on fingerprinting, so privacy features in mobile Safari and in-app browsers can cause errors, and you can't override its verdict. More detail is in [Cap vs Turnstile](./alternatives/turnstile.md).
- **FriendlyCaptcha** uses proof of work like Cap, so it behaves similarly on phones, but it is hosted, priced by request quota and has no second check. More detail is in [Cap vs FriendlyCaptcha](./alternatives/friendlycaptcha.md).
- **SilentShield** analyzes mouse, keyboard and scroll patterns, and on touch devices those signals are fewer and different. It is also a closed, quota-priced service. More detail is in [Cap vs SilentShield](./alternatives/silentshield.md).

## Implementation notes

- Put the widget inside your `<form>`, and Cap adds the `cap-token` field to the form without any JavaScript, as in the [quickstart](./index.md).
- In single-page apps and in-app browsers, use the `solve` event or [invisible mode](./invisible.md) to control the flow yourself.
- Test on a real mid-range Android phone over a cellular connection, not only on a flagship phone on Wi-Fi, and set the difficulty from what you measure there.
- To protect a native app's API rather than a web form, run the challenge in a webview. [capd](./capd/index.md) verifies the token the same way as for a web form.

## FAQ

### What is the best CAPTCHA for mobile forms?

One that never shows an image puzzle and doesn't depend on fingerprint signals that phones and in-app browsers lack. Cap is a single tap on a checkbox, followed by a proof of work that takes 1 to 2 seconds on recent phones.

### How do I stop spam on mobile forms?

Make each submission cost the sender something. A proof of work is one tap for a person, but a bot sending thousands of submissions has to pay for every one of them in CPU time.

### Is invisible CAPTCHA better on mobile?

Only if it rarely gets people wrong. Fingerprint and behavioral signals are weaker on phones, which gives invisible systems that rely on them less to go on.

### Does Cap work on mobile?

Yes. It works in mobile Safari, Chrome and Firefox and in in-app browsers. You can lower the difficulty if your visitors use slower phones.

### What CAPTCHA has the least user friction?

The ones without visual puzzles: Cap, Turnstile, FriendlyCaptcha, ALTCHA and SilentShield. Cap is the open-source, self-hosted one, and it doesn't depend on a classifier to let people through.

## See also

- [CAPTCHA and conversion rate](./captcha-conversion-rate.md)
- [Best CAPTCHA alternatives in 2026](./best-captcha-alternatives.md)
- [Live demo](./demo.md)
- [Effectiveness](./effectiveness.md)
