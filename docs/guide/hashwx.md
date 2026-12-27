---
outline: [2, 3]
description: "How HashWX, the computation behind Cap's default challenge, keeps graphics cards from getting ahead, and what it costs on servers, browsers and phones."
---

# HashWX

HashWX is the computation a visitor's browser does to pass a Cap challenge. With SHA-256, a common choice for this, a GPU is about 150 times faster than a CPU. On [HashWX](https://github.com/tevador/hashwx), designed by tevador, it's only about 2 times faster, so an attacker with graphics cards pays close to the same per solve as a visitor with a laptop.

A solve takes about 0.5 seconds in desktop Chrome and 1 to 2.5 seconds at the median on the [phones tested](#phones).

## Algorithm

A challenge is a random value and a difficulty `d`. The browser tries one number after another, called nonces, until the hash of one of them is low enough, which takes `d` tries on average. The server then checks the winning number with a single hash. This is known as proof of work.

SHA-256 is one fixed function, which a GPU runs on thousands of lanes at once. HashWX generates a new hash function for every 65,536 nonces by default. Each one is a short program of integer operations and branches, which a CPU runs well and a GPU runs poorly.

<HashwxBlocks />

## Comparison with SHA-256

These are hash rates on a desktop CPU and a consumer GPU, in millions of hashes per second (MH/s). An attacker's rate decides how many challenges they clear per hour:

| Algorithm | CPU, Ryzen 3700X, 16 threads | GPU, RTX 5060 Ti | GPU advantage |
| --------- | ---------------------------: | ---------------: | ------------: |
| SHA-256   |                      41 MH/s |        6150 MH/s |         ~150x |
| HashWX    |                     2.8 MH/s |         5.8 MH/s |           ~2x |

SHA-256 is still available, and it is the only option in [browsers without WebAssembly](#browsers-without-webassembly).

## Cost

### On your server

Minting is creating a challenge. These are server times per challenge on one Apple M3 core, the median of 200 mints and 40 verifications:

| Protocol                               |  Mint | Verify |  Total |
| -------------------------------------- | ----: | -----: | -----: |
| HashWX, 1 challenge                    | 14 µs |  40 µs |  54 µs |
| HashWX, 4 sub-challenges (default)     | 20 µs | 129 µs | 149 µs |
| SHA-256, 50 challenges at difficulty 4 |  4 µs |  83 µs |  87 µs |

Difficulty doesn't change these numbers, because the server verifies each sub-challenge with one hash. Cap splits a challenge into [4 sub-challenges](#on-the-visitor-s-device) by default.

### On the visitor's device

The time to solve one challenge is random. At the same difficulty, one visitor might find a passing nonce in 30 ms and the next in 3 seconds. Cap splits the difficulty into 4 sub-challenges by default, because four smaller searches vary less than one large one, and an attacker pays the same either way.

This table compares the two, measured through the widget in Chrome on an 8-core M3 with 72 solves each, at difficulties set so the medians come out about the same:

|               | 1 challenge, d = 1,330,000 | 4 sub-challenges, d = 1,000,000 |
| ------------- | -------------------------: | ------------------------------: |
| Median        |                     536 ms |                          490 ms |
| 9 in 10 finish within |                    1447 ms |                          778 ms |
| Slowest of 72 |                    2378 ms |                         1490 ms |

The right column is the default. Against a capd key, which adds network round trips and instrumentation, the median was 578 ms, and 9 in 10 solves finished within 0.9 seconds.

### Desktop browsers

The WebAssembly build runs at about 60% of native speed. Measured on the same M3:

| Browser     | 1 worker | 8 workers | Interpreted fallback |
| ----------- | -------: | --------: | -------------------: |
| Chrome 153  | 440 KH/s | 2050 KH/s |              94 KH/s |
| Firefox 156 | 420 KH/s | 1850 KH/s |             105 KH/s |
| Safari 27.2 | 410 KH/s | 1480 KH/s |             105 KH/s |

Safari reaches about 70% of Chrome's speed with all cores in use, so tune difficulty against Safari. At the default difficulty, a solve takes about 0.5 seconds in Chrome and 0.7 seconds in Safari.

If you measure this yourself, use release builds and keep the tab in front. Playwright's build of Firefox runs all WebAssembly 3 to 6 times slower than the Firefox people install.

### Phones

These are default-difficulty solves on real phones through BrowserStack, 15 solves each, each starting from a freshly loaded page:

| Device         | OS         |    All cores | Median | Slowest |
| -------------- | ---------- | -----------: | -----: | ------: |
| Galaxy S24     | Android 14 |    1238 KH/s |  1.1 s |   1.8 s |
| Pixel 9        | Android 15 |     837 KH/s |  1.4 s |   2.0 s |
| Pixel 6        | Android 12 |     746 KH/s |  1.9 s |   2.4 s |
| iPhone 15      | iOS 17     | not measured |  1.9 s |   4.3 s |
| iPhone 12      | iOS 17     |     620 KH/s |  2.0 s |   3.3 s |
| iPhone 13      | iOS 15     |     678 KH/s |  2.2 s |   4.1 s |
| iPhone SE 2022 | iOS 15     |     588 KH/s |  2.4 s |   4.0 s |
| Redmi Note 11  | Android 11 |     456 KH/s |  2.4 s |   4.8 s |

Each solve includes two round trips to the test server, which took 80 to 190 ms each. A page that had already been running HashWX for a minute solved 24% to 29% faster, so a benchmark that warms up first looks better than what visitors get. You can [run the same solve on your device](./benchmark.md).

HashWX needs WebAssembly, and on iPhones it needs iOS 15 or newer.

## Difficulty

Solve time scales linearly with difficulty. The default is 1,000,000, and 500,000 roughly halves the solving part of the times above. If most of your traffic comes from phones, start lower than the default.

In capd, set the difficulty per key on the **Protection** page, between 50,000 and 22,500,000. The highest setting takes about 15 seconds on a laptop and 40 seconds on a phone. In the core library, pass `hashwxDifficulty` to `generateChallenge`, as shown in the [core library reference](./capjs-core.md#format-2-hashwx).

## Browsers without WebAssembly

Safari in Lockdown Mode has no WebAssembly, Tor Browser turns it off at its Safer and Safest levels, and a page whose Content Security Policy leaves out `'wasm-unsafe-eval'` can't compile it. Those browsers can't solve HashWX. You can let them in two ways:

| Option | Effect |
| --- | --- |
| Switch the key to SHA-256 | Every browser gets SHA-256, which the widget can solve in plain JavaScript. |
| Turn on **Allow SHA-256 when WebAssembly is off** in the key's puzzle settings | Browsers without WebAssembly get a SHA-256 challenge built from the key's SHA-256 difficulty and puzzle count. Every other browser still gets HashWX. The Relaxed preset turns this on. |

The setting is off by default because a bot can ask for SHA-256 too, where a GPU gains about 150 times over a CPU. The SHA-256 challenge always carries a browser check. If WebAssembly compiles in the browser, the solve fails with `instr_wasm_available`, and otherwise it gets the `wasm_fallback` risk flag, which you can block or report like any other flag. This doesn't catch a browser launched with WebAssembly turned off.

## Limits

An FPGA or ASIC built for HashWX would beat a CPU, but designing one costs millions, which solving CAPTCHAs can't earn back. This rests on cost alone, since HashWX has no cryptographic guarantee against custom hardware.

A botnet spreads the work across many machines. Botnets built from cameras and routers solve HashWX slowly.

A server can solve HashWX as well as a browser can. Pair it with the [browser check](./instrumentation.md) so that each solve also needs a real browser.

<script setup>
import HashwxBlocks from "../.vitepress/diagrams/HashwxBlocks.vue";
</script>
