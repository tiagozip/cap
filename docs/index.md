---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
  name: "Cap"
  text: "A modern, lightning-quick PoW captcha"
  tagline: "Cap is the modern open-source ReCAPTCHA alternative designed for speed. FOSS, lightweight, private and secure."
  image:
    src: /logo.png
    alt: VitePress
  actions:
    - theme: brand
      text: Quickstart & docs
      link: /guide
    - theme: alt
      text: Demo
      link: https://cap-starter.glitch.me/
    - theme: alt
      text: GitHub
      link: https://github.com/tiagozip/cap

features:
  - icon: ⚡️
    title: 250x smaller than hCaptcha
    details: Cap is lightning fast, so your pages load instantly and users don't wait around
  - icon: 🔒️
    title: Private & GDPR compliant
    details: No more tracking or data collection. Cap is GDPR compliant and keeps your users' data private
  - icon: 🌈
    title: Fully customizable
    details: Cap is self-hostable so you can customize both the backend & frontend — or you can just use CSS variables
  - icon: 🤖
    title: PoW-based
    details: Cap uses PoW instead of frustrating image puzzles, making it easier for humans and harder for bots
  - icon: 💨
    title: Headless mode
    details: Need silent protection? Cap can run invisibly in the background without any user interface
  - icon: ☁️
    title: Floating mode
    details: The floating mode keeps your CAPTCHA hidden until it's needed, creating a smoother experience
  - icon: 🌳
    title: Truly free
    details: Completely open source under AGPL-3.0. No hidden costs, no premium features, no surprises and completely FOSS
  - icon: 🧑
    title: Made for humans, not bots
    details: Cap's web component & server-side library are super easy to integrate into your website

---