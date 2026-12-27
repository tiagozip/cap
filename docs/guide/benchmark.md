---
description: "Run HashWX proof of work in your own browser and see how long a Cap solve takes on your device at a difficulty you choose."
aside: false
---

# Benchmark

The benchmark below runs HashWX proof of work in your browser and shows how long a solve takes on your device. The defaults match a new key in capd: a difficulty of 1,000,000 split into 4 sub-challenges.

The benchmark answers its own challenge and redeem requests inside the page and doesn't run the browser check, so it measures solving alone. A real solve against your server adds two network round trips and the instrumentation check. There are [measurements across desktop browsers and phones](./hashwx.md#cost) too.

<LiveBenchmark />
