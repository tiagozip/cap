---
title: "CAPTCHA Conversion Rate: The Cost of Puzzles"
description: "How CAPTCHAs affect conversion on signup, login and checkout forms, what studies measured, and how Cap protects forms without image puzzles."
faq:
  - q: Does CAPTCHA reduce conversion rates?
    a: "It can. Studies have measured image challenges taking people 15 to 32 seconds on average, and people abandoning tasks when a CAPTCHA appears. The cost depends on how often visitors see a challenge and how hard it is."
  - q: What CAPTCHA is best for conversions?
    a: "One that rarely interrupts real visitors and never sends them to an image puzzle. Cap's widget is a single checkbox, or nothing visible at all in floating and invisible modes."
  - q: Is invisible CAPTCHA better for conversion rates?
    a: "Only when it rarely gets people wrong. An invisible check that sends some visitors to hard puzzles or blocks them can cost more than a visible checkbox that real visitors always pass."
  - q: How does Cap avoid annoying users?
    a: "Cap doesn't use image selection, distorted text or audio challenges. Visitors click a checkbox and watch a progress percentage for about a second on a desktop."
  - q: What is the best CAPTCHA for signup forms?
    a: "One without puzzles, with a difficulty you control. Cap uses proof of work and instrumentation challenges, and its siteverify endpoint takes the same fields as reCAPTCHA's, so moving an existing signup form is a small change."
---

# CAPTCHA conversion rate: how puzzles hurt signups

A CAPTCHA can lower conversion when it adds visible work in front of the submit button. Image puzzles take people tens of seconds, some people fail them and try again, and score-based systems show them more often to visitors on VPNs and privacy browsers. Cap is a free, open-source, self-hosted CAPTCHA that runs a proof of work behind a single checkbox instead of showing puzzles.

## Conversion impact

A CAPTCHA sits directly in front of the submit button, and it costs you visitors in three ways:

1. **Time and effort.** Image puzzles, like "select all traffic lights", can take several rounds. Some people fail, retry and give up.
2. **False positives.** Score-based systems like reCAPTCHA v3, and fingerprint-based systems like Turnstile, can treat visitors on VPNs, Brave, Librewolf, Tor Browser or hardened Firefox as suspicious. Those visitors get harder puzzles, loops or rejections, and you can't override the vendor's decision.
3. **Accessibility.** Visual puzzles are hard for people with low vision, and the audio fallbacks take longer than the image versions.

Automated solvers now solve many puzzle types better than people do. [Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf) collected published attacks and found that bots solved them with 85 to 100 percent accuracy, mostly above 96 percent, while the people in their study got 50 to 85 percent right.

## Research

- A [2010 Stanford study by Bursztein et al.](https://web.stanford.edu/~jurafsky/burszstein_2010_captcha.pdf) had people solve more than 318,000 CAPTCHAs. Distorted-text CAPTCHAs took 9.8 seconds on average, and audio CAPTCHAs took 28.4 seconds.
- A [2023 UC Irvine study by Searles et al.](https://www.usenix.org/system/files/usenixsecurity23-searles.pdf) had 1,400 people solve 14,000 CAPTCHAs from popular websites. Image challenges took 15 to 32 seconds on average, and people answered 71 to 81 percent of them correctly.
- In a separate part of the same study, 174 of the 574 people who started abandoned it before finishing, a 30 percent abandonment rate.
- Drop-off on hCaptcha challenges can reach 5 to 15 percent, depending on difficulty.
- [Baymard Institute](https://baymard.com/blog/captchas-in-checkout) found that 8.66 percent of 1,027 test subjects mistyped a CAPTCHA on the first try, and 29.45 percent did when it was case-sensitive. A further 1.47 percent abandoned the survey when the CAPTCHA appeared.

## Abandonment points

- **The first puzzle screen.** Some people leave as soon as a grid of images appears, especially on a low-commitment form like a newsletter signup or a contact form.
- **The retry loop.** "Please try again" after a real attempt makes people give up, and visitors on privacy browsers see it more often.
- **Mobile.** Tap targets are small, image grids need zooming, and puzzles interrupt autofill. Read about [bot protection for mobile forms](./mobile-form-bot-protection.md).
- **Checkout.** Visitors who are about to pay have the most to lose from a delay, and in Baymard's testing people who got two CAPTCHAs wrong in a row were very likely to abandon the site.

## Low-friction CAPTCHA

A CAPTCHA that keeps conversion high has two properties:

- **Few false positives.** Real visitors pass regardless of their network, extensions or privacy settings.
- **Little visible effort.** At most one click, with clear progress if there's a wait.

Behavioral and fingerprint-based invisible systems have the second property but not always the first. Their models sometimes guess wrong, and the wrong guesses tend to land on visitors who look unusual, like people on privacy browsers. A proof of work is the same computation on every device, so a slow or unusual browser takes longer instead of failing.

## Cap and conversion

Cap checks visitors in two ways, and neither involves a puzzle:

- **Proof of work.** The browser runs a short computation. At the default difficulty, a solve takes [about a second on a desktop and 1 to 2 seconds on recent phones](./hashwx.md#cost). That's cheap for one visitor and expensive for a bot that repeats it thousands of times. The visitor sees a checkbox and a progress percentage. You can read more about [how Cap works](./workings.md).
- **[Instrumentation challenges](./instrumentation.md).** The browser runs a generated JavaScript program that checks it is a real browser. The idea comes from the custom challenges YouTube and X use.

For forms where conversion matters, this means:

- Cap never shows an image puzzle.
- By default, Cap doesn't score visitors. [Behavior scoring](./instrumentation.md#behavior-scoring) is optional, and you choose whether it flags or blocks.
- You set the difficulty per site key, for example higher on signup than on checkout.
- [Floating](./floating.md) and [invisible](./invisible.md) modes keep the widget hidden until the form is submitted.
- The widget script is about 20 KB gzipped, and the [benchmark](./benchmark.md) measures solving in your own browser.

## Use cases

| Flow | What matters | Suggested setup |
| :-- | :-- | :-- |
| Signup forms | Few false positives, because this is where new users arrive | Cap at the default difficulty, with instrumentation on |
| Login forms | Slowing credential stuffing without blocking real users | Cap with [account checks](./capd/accounts.md), which raise difficulty during an attack |
| Checkout | Speed, because visitors are about to pay | Cap in [floating mode](./floating.md) at a low difficulty |
| Contact forms | Spam volume on a low-commitment form | Cap at the default difficulty, where a visible checkbox is fine |
| Mobile forms | No puzzles, a small script and working autofill | The setup in the [mobile guide](./mobile-form-bot-protection.md) |

## Alternatives compared

- **reCAPTCHA v2** shows image puzzles to anyone Google's score distrusts. More detail is in [Cap vs reCAPTCHA](./alternatives/recaptcha.md).
- **reCAPTCHA v3** is invisible and returns a score. Visitors with low scores can be blocked without you seeing why.
- **hCaptcha** resists bots well, but it shows image puzzles more often than reCAPTCHA, especially on the free tier. More detail is in [Cap vs hCaptcha](./alternatives/hcaptcha.md).
- **Turnstile** is invisible and free, but it can fail on privacy browsers, and you can't override its verdicts. More detail is in [Cap vs Turnstile](./alternatives/turnstile.md).
- **FriendlyCaptcha** uses proof of work too, but it is hosted, priced by request quota and has no second check. More detail is in [Cap vs FriendlyCaptcha](./alternatives/friendlycaptcha.md).
- **SilentShield** scores behavior invisibly, so visitors don't notice it when the model is right. When it's wrong, you can't change the outcome. Its free tier allows 500 requests a month, and paid tiers start at €9 a month for 5,000. More detail is in [Cap vs SilentShield](./alternatives/silentshield.md).

## FAQ

### Does CAPTCHA reduce conversion rates?

It can. Studies have measured image challenges taking people 15 to 32 seconds on average, and people abandoning tasks when a CAPTCHA appears. The cost depends on how often visitors see a challenge and how hard it is.

### What CAPTCHA is best for conversions?

One that rarely interrupts real visitors and never sends them to an image puzzle. Cap's widget is a single checkbox, or nothing visible at all in floating and invisible modes.

### Is invisible CAPTCHA better for conversion rates?

Only when it rarely gets people wrong. An invisible check that sends some visitors to hard puzzles or blocks them can cost more than a visible checkbox that real visitors always pass.

### How does Cap avoid annoying users?

Cap doesn't use image selection, distorted text or audio challenges. Visitors click a checkbox and watch a progress percentage for about a second on a desktop.

### What is the best CAPTCHA for signup forms?

One without puzzles, with a difficulty you control. Cap uses proof of work and instrumentation challenges, and its `/siteverify` endpoint takes the same fields as reCAPTCHA's, so moving an existing signup form is a small change.

## See also

- [Best CAPTCHA alternatives in 2026](./best-captcha-alternatives.md)
- [Bot protection for mobile forms](./mobile-form-bot-protection.md)
- [Effectiveness](./effectiveness.md)
- [Live demo](./demo.md)
