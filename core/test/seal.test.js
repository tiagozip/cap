import { describe, expect, test } from "bun:test";
import { deflateSync, inflateRawSync } from "node:zlib";
import {
  boundValues,
  generateInstrumentation,
  serializeBound,
  verifyInstrumentationResult,
} from "../src/instrumentation.js";
import {
  layoutSlots,
  makeLayout,
  openText,
  packLayout,
  sealText,
  unpackLayout,
} from "../src/seal.js";
import { SIGNALS } from "../src/signals.js";
import { boundData, boundPayload } from "./helpers.js";

const MAX = 65_536;

const payloadFor = (meta, text, d) => {
  const vals = boundValues(meta.binding, text);
  return {
    i: meta.id,
    state: Object.fromEntries(meta.vars.map((v, i) => [v, vals[i]])),
    d,
  };
};

const signalNames = () => {
  const map = SIGNALS.match(/=\{(attackGlobals:[^}]+)\}/)[1];
  return map.split(",").map((pair) => pair.split(":")[0]);
};

const nav = { ua: "meow", hc: 8, webdriver: false };
const full = () => ({
  v: 1,
  el: 5,
  p: {
    ua: "meow",
    webdriver: false,
    screen: { width: 1, height: 2, dpr: 3 },
    mainNav: { ua: "meow", brave: false, brands: null },
    workerNav: null,
    sg: Object.fromEntries(
      signalNames().map((k, i) => [
        k,
        i % 2 ? { e: "Error: meow" } : { s: 0, v: ["x", i] },
      ]),
    ),
  },
  vp: [1, 2],
  hp: { nav, doc: true },
  ag: [],
  ia: null,
  bh: null,
  ce: 0,
});

describe("packed payloads", () => {
  test("every field comes back, with missing ones still missing", () => {
    for (let i = 0; i < 50; i++) {
      const ly = makeLayout();
      const packed = JSON.parse(serializeBound(packLayout(ly, full())));
      expect(unpackLayout(ly, packed)).toEqual(full());
      expect("lw" in unpackLayout(ly, packed)).toBe(false);
    }
  });

  test("no field or signal name is on the wire", () => {
    const text = serializeBound(packLayout(makeLayout(), full()));
    for (const name of ["mainNav", "webdriver", "screen", "nav", '"ua"'])
      expect(text).not.toContain(name);
    expect(text.match(/"\w+":/g)).toBeNull();
  });

  test("the slots move between challenges", () => {
    const seen = new Set(
      Array.from({ length: 20 }, () =>
        serializeBound(packLayout(makeLayout(), full())),
      ),
    );
    expect(seen.size).toBe(20);
  });

  test("an unlisted field survives", () => {
    const ly = makeLayout();
    const data = { ...full(), hp: { brandNew: 1 } };
    expect(unpackLayout(ly, packLayout(ly, data))).toEqual(data);
  });

  test("malformed packs are refused", () => {
    const ly = makeLayout();
    const packed = packLayout(ly, full());
    for (const bad of [
      null,
      {},
      [],
      packed.slice(1),
      [...packed, {}, {}],
      [...packed, 1],
      [...packed, { v: 1 }],
      packed.map((x) => (Array.isArray(x) && x.length > 20 ? [] : x)),
      packed.map((x) => (Array.isArray(x) && x.length > 20 ? { ua: 1 } : x)),
    ])
      expect(unpackLayout(ly, bad)).toBeNull();
  });
});

describe("sealed payloads", () => {
  test("matches the published 128-bit ChaCha20 test vector", () => {
    const stream = Buffer.from(
      "89670952608364fd00b2f90936f031c8e756e15dba04b8493d00429259b20f46cc04f111246b6c2ce066be3bfb32d9aa0fddfbc12123d4b9e44f34dca05a103f",
      "hex",
    );
    const text = "meow ".repeat(12);
    const plain = Buffer.from(`\0${text}`);
    const d = Buffer.concat([
      Buffer.alloc(12),
      plain.map((b, i) => b ^ stream[i]),
    ]).toString("base64");
    expect(openText([1, "0".repeat(32)], d, MAX)).toBe(text);
  });

  test("opens plain and compressed text, and only with its own key", () => {
    const ly = makeLayout();
    const text = `${"meow ".repeat(500)}é🐱`;
    expect(openText(ly, sealText(ly, text), MAX)).toBe(text);
    const small = sealText(ly, text, deflateSync(text));
    expect(small.length).toBeLessThan(200);
    expect(openText(ly, small, MAX)).toBe(text);
    let other = null;
    try {
      other = openText(makeLayout(), small, MAX);
    } catch {}
    expect(other).not.toBe(text);
  });

  test("the same text never seals to the same bytes", () => {
    const ly = makeLayout();
    expect(sealText(ly, "meow")).not.toBe(sealText(ly, "meow"));
  });

  test("a compressed payload verifies", async () => {
    const meta = await generateInstrumentation();
    const { ly } = meta.binding;
    const text = serializeBound(packLayout(ly, boundData(meta)));
    const d = sealText(ly, text, deflateSync(text));
    expect(
      verifyInstrumentationResult(meta, payloadFor(meta, text, d)).valid,
    ).toBe(true);
  });

  test("a zip bomb is refused without being unpacked", async () => {
    const meta = await generateInstrumentation();
    const bomb = deflateSync(Buffer.alloc(50_000_000));
    const d = sealText(meta.binding.ly, "", bomb);
    expect(d.length).toBeLessThan(80_000);
    const before = performance.now();
    const r = verifyInstrumentationResult(meta, payloadFor(meta, "", d));
    expect(r).toEqual({ valid: false, reason: "instr_oversized" });
    expect(performance.now() - before).toBeLessThan(25);
  });

  test("broken bytes fail cleanly", async () => {
    const meta = await generateInstrumentation();
    const { ly } = meta.binding;
    const good = boundPayload(meta);
    for (const d of [
      "",
      "A",
      "AAAA",
      "A".repeat(16),
      "A".repeat(400),
      "not base64!",
      good.d.slice(4),
      sealText(ly, "", Buffer.from("not deflate")),
      sealText(ly, "", deflateSync("meow ".repeat(99)).subarray(0, 12)),
    ])
      expect(verifyInstrumentationResult(meta, { ...good, d }).valid).toBe(
        false,
      );
  });

  test("the script leaves compression out when asked", async () => {
    const js = async (opts) =>
      inflateRawSync(
        Buffer.from(
          (await generateInstrumentation(opts)).instrumentation,
          "base64",
        ),
      ).toString();
    expect(await js({})).toContain("CompressionStream");
    expect(await js({ compress: false })).not.toContain("CompressionStream");
  });
});

describe("challenges issued before the packed format", () => {
  const hash = (seed, s) => {
    let h = seed >>> 0;
    for (let i = 0; i < s.length; i++)
      h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return `k${(h >>> 0).toString(36)}`;
  };
  const rename = (seed, ns, o) =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => [hash(seed, ns + k), v]),
    );
  const scramble = ([, seed, first], text) => {
    let x = seed | 0;
    let c = first;
    return Buffer.from(
      Buffer.from(text).map((b) => {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        c = b ^ (x & 255) ^ c;
        return c;
      }),
    ).toString("base64");
  };

  test("still verify, and still catch a bot", async () => {
    const meta = await generateInstrumentation({
      blockAutomatedBrowsers: true,
    });
    meta.binding.ly = [12345, 379076578, 18];
    const run = (p) => {
      const data = rename(12345, "t:", {
        ...boundData(meta),
        p: rename(12345, "p:", p),
      });
      const text = serializeBound(data);
      return verifyInstrumentationResult(
        meta,
        payloadFor(meta, text, scramble(meta.binding.ly, text)),
      );
    };
    const bot = run({ webdriver: true });
    expect(bot.reason).toBe("instr_automated_browser");
    expect(bot.blockedBy).toContain("webdriver_true");
    expect(run({ webdriver: false }).blockedBy ?? []).not.toContain(
      "webdriver_true",
    );
  });
});

describe("signals in the script", () => {
  const scriptOf = async (opts) => {
    const meta = await generateInstrumentation({ behavior: true, ...opts });
    return {
      meta,
      src: inflateRawSync(
        Buffer.from(meta.instrumentation, "base64"),
      ).toString(),
    };
  };
  const listIn = (src) => /=\[((?:[\w$]{1,3},){20,}[\w$]{1,3})\]/.exec(src)[1];

  test("their names never appear in it", async () => {
    const { src } = await scriptOf();
    const browserOwn = new Set(
      "deviceMemory hardwareConcurrency languages oscpu pdfViewerEnabled platform userAgent vendor".split(
        " ",
      ),
    );
    const ours = signalNames().filter((name) => !browserOwn.has(name));
    expect(ours).toHaveLength(28);
    expect(ours.filter((name) => src.includes(`${name}:`))).toEqual([]);
    expect(
      ours.filter((name) => new RegExp(`["'.]${name}\\b`).test(src)),
    ).toEqual([]);
    expect(src).not.toContain("capSignals");
    expect(src).not.toMatch(
      /[{,](hasMozInnerScreenX|hasChrome|getParameterWebGL|toDataURL|getImageData|permissionsQuery|fnToString):/,
    );
  });

  test("every signal runs, in the order the server expects", async () => {
    const runner = Object.fromEntries(
      SIGNALS.match(/=\{(attackGlobals:[^}]+)\}/)[1]
        .split(",")
        .map((pair) => pair.split(":")),
    );
    const orders = new Set();
    for (let i = 0; i < 5; i++) {
      const { meta, src } = await scriptOf();
      const list = listIn(src);
      expect(list.split(",")).toEqual(
        layoutSlots(meta.binding.ly).signals.map((name) => runner[name]),
      );
      expect(list.split(",").toSorted()).toEqual(
        Object.values(runner).toSorted(),
      );
      orders.add(list);
    }
    expect(orders.size).toBe(5);
  });
});
