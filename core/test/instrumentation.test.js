import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import {
  generateInstrumentation,
  verifyInstrumentationResult,
} from "../src/instrumentation.js";
import { layoutSlots } from "../src/seal.js";
import { boundPayload } from "./helpers.js";

test("two scripts put the same checks in a different order", async () => {
  const landmarks = [
    "zxqv cap missing",
    "lastModified",
    "requestAdapter",
    "getVoices",
    "getLayoutMap",
    "applyConstraints",
    "decodingInfo",
    "getHighEntropyValues",
    "pointermove",
    "keyup",
    "show-pointer-ani",
    "__TAURI__",
    "crypto.getRandomValues",
    "Cascadia Code",
    "bezierCurveTo",
    "modelContextTesting",
  ];
  const orders = new Set();
  for (let i = 0; i < 20; i++) {
    const meta = await generateInstrumentation({
      behavior: true,
      detectAutomatedInteractions: true,
      obfuscationLevel: 1,
    });
    const script = inflateRawSync(
      Buffer.from(meta.instrumentation, "base64"),
    ).toString();
    const spots = landmarks.map((mark) => script.indexOf(mark));
    expect(Math.min(...spots)).toBeGreaterThan(-1);
    orders.add(
      landmarks
        .map((_, k) => k)
        .sort((a, b) => spots[a] - spots[b])
        .join(),
    );
  }
  expect(orders.size).toBe(20);
});

describe("generateInstrumentation", () => {
  test("returns expected shape", async () => {
    const r = await generateInstrumentation();
    expect(typeof r.id).toBe("string");
    expect(r.id).toHaveLength(32);
    expect(typeof r.expires).toBe("number");
    expect(r.expires).toBeGreaterThan(Date.now());
    expect(r.binding.pv).toHaveLength(4);
    expect(r.binding.pv.every((v) => Number.isInteger(v))).toBe(true);
    expect(r.binding.j[0]).not.toBe(r.binding.j[1]);
    expect(Array.isArray(r.vars)).toBe(true);
    expect(r.vars).toHaveLength(4);
    expect(typeof r.blockAutomatedBrowsers).toBe("boolean");
    expect(typeof r.instrumentation).toBe("string");
  });

  test("variable names are valid JS identifiers", async () => {
    const r = await generateInstrumentation();
    for (const v of r.vars) {
      expect(v).toMatch(/^[a-z][a-z0-9]*$/);
    }
  });

  test("bound values are within the expected range", async () => {
    const r = await generateInstrumentation();
    for (const v of Object.values(boundPayload(r).state)) {
      expect(v).toBeGreaterThanOrEqual(100_000);
      expect(v).toBeLessThan(1_000_000);
    }
  });

  test("each call produces unique ids", async () => {
    const a = await generateInstrumentation();
    const b = await generateInstrumentation();
    expect(a.id).not.toBe(b.id);
    expect(a.instrumentation).not.toBe(b.instrumentation);
  });

  test("blockAutomatedBrowsers flag flows through", async () => {
    const a = await generateInstrumentation({ blockAutomatedBrowsers: false });
    const b = await generateInstrumentation({ blockAutomatedBrowsers: true });
    expect(a.blockAutomatedBrowsers).toBe(false);
    expect(b.blockAutomatedBrowsers).toBe(true);

    const aDecompressed = inflateRawSync(
      Buffer.from(a.instrumentation, "base64"),
    ).toString("utf8");
    const bDecompressed = inflateRawSync(
      Buffer.from(b.instrumentation, "base64"),
    ).toString("utf8");
    expect(bDecompressed.length).toBeGreaterThan(aDecompressed.length);
  });

  test("custom ttlMs respected", async () => {
    const before = Date.now();
    const r = await generateInstrumentation({ ttlMs: 60_000 });
    const after = Date.now();
    expect(r.expires).toBeGreaterThanOrEqual(before + 60_000);
    expect(r.expires).toBeLessThanOrEqual(after + 60_000);
  });

  test("obfuscation level 1 produces decompressible JS", async () => {
    const r = await generateInstrumentation({ obfuscationLevel: 1 });
    const decompressed = inflateRawSync(
      Buffer.from(r.instrumentation, "base64"),
    ).toString("utf8");
    expect(decompressed).toContain("postMessage");
    expect(decompressed).toContain("cap:instr");
  });

  test("strings in the bundle are escaped to ASCII", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    const src = inflateRawSync(
      Buffer.from(r.instrumentation, "base64"),
    ).toString("utf8");
    expect(src).not.toMatch(/[\u0080-\uffff]/);
    expect(src).toContain("\\ud83d\\ude00");
    expect(() => new Function(src)).not.toThrow();
  });

  test("obfuscation levels 1-10 all generate working bundles", async () => {
    for (const level of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const r = await generateInstrumentation({ obfuscationLevel: level });
      expect(r.instrumentation.length).toBeGreaterThan(0);
      const decompressed = inflateRawSync(
        Buffer.from(r.instrumentation, "base64"),
      ).toString("utf8");
      expect(decompressed.length).toBeGreaterThan(0);
    }
  }, 30_000);

  test("levels above 10 are clamped", async () => {
    const r = await generateInstrumentation({ obfuscationLevel: 50 });
    expect(r.instrumentation.length).toBeGreaterThan(0);
  }, 15_000);

  test("levels below 1 are clamped", async () => {
    const r = await generateInstrumentation({ obfuscationLevel: -5 });
    expect(r.instrumentation.length).toBeGreaterThan(0);
  });
});

describe("verifyInstrumentationResult", () => {
  test("returns valid for matching state", async () => {
    const r = await generateInstrumentation();
    const result = verifyInstrumentationResult(r, boundPayload(r));
    expect(result.valid).toBe(true);
  });

  test("verifies sealed payloads in a browser without Buffer", async () => {
    const r = await generateInstrumentation();
    const payload = boundPayload(r, { el: 120 });
    const { Buffer: saved } = globalThis;
    delete globalThis.Buffer;
    try {
      expect(verifyInstrumentationResult(r, payload).valid).toBe(true);
      expect(
        verifyInstrumentationResult(r, { ...payload, d: `${payload.d}A` })
          .valid,
      ).toBe(false);
    } finally {
      globalThis.Buffer = saved;
    }
  });

  test("rejects wrong id", async () => {
    const r = await generateInstrumentation();
    const result = verifyInstrumentationResult(r, {
      ...boundPayload(r),
      i: "wrong-id",
    });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("id_mismatch");
  });

  test("rejects missing state", async () => {
    const r = await generateInstrumentation();
    const result = verifyInstrumentationResult(r, { i: r.id });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("invalid_state");
  });

  test("rejects state with mismatched values", async () => {
    const r = await generateInstrumentation();
    const payload = boundPayload(r);
    payload.state[r.vars[0]] = 0;
    const result = verifyInstrumentationResult(r, payload);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("failed_challenge");
  });

  test("rejects state missing a variable", async () => {
    const r = await generateInstrumentation();
    const payload = boundPayload(r);
    delete payload.state[r.vars[3]];
    const result = verifyInstrumentationResult(r, payload);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("failed_challenge");
  });

  test("rejects null payload", async () => {
    const r = await generateInstrumentation();
    expect(verifyInstrumentationResult(r, null).valid).toBe(false);
    expect(verifyInstrumentationResult(r, undefined).valid).toBe(false);
    expect(verifyInstrumentationResult(r, "string").valid).toBe(false);
  });

  test("rejects null challenge meta", () => {
    expect(verifyInstrumentationResult(null, { i: "x", state: {} }).valid).toBe(
      false,
    );
  });

  test("regression: navigator.plugins check should be removed (#235)", async () => {
    const r = await generateInstrumentation({
      blockAutomatedBrowsers: true,
      obfuscationLevel: 1,
    });
    const decompressed = inflateRawSync(
      Buffer.from(r.instrumentation, "base64"),
    ).toString("utf8");
    expect(decompressed).not.toContain("navigator.plugins.length === 0");
    expect(decompressed).not.toContain("navigator.languages.length === 0");
  });

  test("regression: any navigator own property must not block (#294)", async () => {
    for (let i = 0; i < 25; i++) {
      const r = await generateInstrumentation({
        blockAutomatedBrowsers: true,
        obfuscationLevel: 1,
      });
      const decompressed = inflateRawSync(
        Buffer.from(r.instrumentation, "base64"),
      ).toString("utf8");
      expect(decompressed).not.toContain(
        "Object.getOwnPropertyNames(navigator).length !== 0",
      );
    }
  });

  test("window marker check covers the automation globals from Castle", async () => {
    const globals = [
      "__playwright__binding__controller__",
      "__playwright_builtins__",
      "__pwWebSocketDispatch",
      "__playwright_mark_target__",
      "callPuppeteer",
      "callSelenium",
      "__phantomas",
      "__stagehandV3__",
      "__stagehandV3Injected",
    ];
    for (let i = 0; i < 200; i++) {
      const r = await generateInstrumentation({
        blockAutomatedBrowsers: true,
        obfuscationLevel: 1,
      });
      const src = inflateRawSync(
        Buffer.from(r.instrumentation, "base64"),
      ).toString("utf8");
      const list = /if\(!\w+\)\w+=\w+\((\[[\d,]+\]),/.exec(src);
      if (!list) continue;
      const [, s1, s2] =
        /\(s\)\{return \w+\(s,(\d+)\)\*2097152\+\(\w+\(s,(\d+)\)&2097151\)\}/.exec(
          src,
        );
      const fnv = (seed, s) => {
        let h = seed >>> 0;
        for (let j = 0; j < s.length; j++) {
          h ^= s.charCodeAt(j);
          h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
        }
        return h >>> 0;
      };
      const hash = (s) =>
        fnv(Number(s1), s) * 2097152 + (fnv(Number(s2), s) & 2097151);
      const hashes = JSON.parse(list[1]);
      for (const g of globals) expect(hashes).toContain(hash(g));
      return;
    }
    throw new Error("window marker check was never sampled");
  });
});

describe("check runs", () => {
  const runsOf = async (p) => {
    const { instrumentation, ...meta } = await generateInstrumentation({});
    const { probe } = layoutSlots(meta.binding.ly);
    const tm = p.tm?.map?.((run) =>
      Array.isArray(run) ? [probe[run[0]] ?? run[0], ...run.slice(1)] : run,
    );
    const r = verifyInstrumentationResult(
      meta,
      boundPayload(meta, { p: { ...p, tm: tm ?? p.tm } }),
    );
    expect(r.valid).toBe(true);
    return r.runs;
  };
  const present = {
    gpu: {},
    voices: [1, 0],
    lc: [null, null],
    nl: 0,
    mc: [1, 1],
    kbd: ["q", "z"],
    hev: {},
    workerNav: {},
  };

  test("says whether a check timed out, failed or isn't available", async () => {
    const runs = await runsOf({
      ...present,
      voices: null,
      gpu: null,
      kbd: null,
      mc: [null, 1],
      tm: [
        ["cv", 0, 48],
        ["voices", 1, 901],
        ["gpu", 2, 3],
        ["kbd", 0, 30],
      ],
    });
    expect(runs).toEqual([
      { check: "voices", ms: 901, issue: "timeout" },
      { check: "cv", ms: 48 },
      { check: "gpu", ms: 3, issue: "error" },
      { check: "mc", issue: "unavailable" },
      { check: "kbd", issue: "unavailable" },
    ]);
  });

  test("ignores malformed entries without failing the check", async () => {
    for (const tm of [
      null,
      "x",
      { a: 1 },
      [1, null, [], [999, 0, 5], ["cv", 9, 5], ["cv", 0, -1], ["cv", 0, "5"]],
    ]) {
      expect(await runsOf({ ...present, tm })).toEqual([]);
    }
  });
});

describe("chromedriver trap", () => {
  const source = readFileSync(
    new URL("../src/instrumentation.js", import.meta.url),
    "utf8",
  );
  const trap = source.match(/^try\{\["Array","Promise".*$/m)[0];
  const plant = new Function(
    "$W",
    "window",
    `var $ap=Reflect.apply,$gopd=Object.getOwnPropertyDescriptor,$au=0,$offs=[];${trap};return {caught:function(){return $au===2},stop:function(){$offs.forEach(function(off){off()})}}`,
  );
  const name = "cdc_adoQpoasnfa76pfcZLmcfl_Array";

  test("two widgets on one page don't flag each other", () => {
    const win = {};
    const first = plant(win);
    const second = plant(win);
    expect([first.caught(), second.caught()]).toEqual([false, false]);
    first.stop();
    second.stop();
    expect(Object.getOwnPropertyNames(win)).toEqual([]);
  });

  test("every running widget catches a read", () => {
    const win = {};
    const first = plant(win);
    const second = plant(win);
    void win[name];
    expect([first.caught(), second.caught()]).toEqual([true, true]);
  });

  test("a widget keeps its trap when an earlier one stops", () => {
    const win = {};
    const first = plant(win);
    const second = plant(win);
    first.stop();
    void win[name];
    expect(second.caught()).toBe(true);
  });

  test("globals chromedriver already left are caught", () => {
    expect(plant({ [name]: Array }).caught()).toBe(true);
    const locked = Object.defineProperty({}, name, { get: () => Array });
    expect(plant(locked).caught()).toBe(true);
  });

  test("isolated frame doesn't plant getters on its own window", () => {
    const win = {};
    const probe = plant(win, win);
    expect(probe.caught()).toBe(false);
    expect(Object.getOwnPropertyNames(win)).toEqual([]);
    const dirty = { [name]: Array };
    expect(plant(dirty, dirty).caught()).toBe(true);
  });
});
