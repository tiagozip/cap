import { describe, expect, test } from "bun:test";
import { validateChallenge } from "../src/index.js";
import {
  generateInstrumentation,
  serializeBound,
  verifyInstrumentationResult,
} from "../src/instrumentation.js";
import {
  boundData,
  boundPayload,
  emptyTrace,
  issue,
  solveChallengeFromPublic,
  TEST_SECRET,
} from "./helpers.js";

describe("instrumentation-bound agent codes", () => {
  test("an honest report verifies and is returned", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const ag = ["cdp_trap", "cic_active", "genspark"];
    const r = verifyInstrumentationResult(meta, boundPayload(meta, { ag }));
    expect(r.valid).toBe(true);
    expect(r.agent).toEqual({
      all: ag,
      host: true,
      legacy: false,
      isolated: false,
      browser: null,
    });
  });

  test("the bound browser tells Brave and Chrome apart", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const browserOf = (hp) =>
      verifyInstrumentationResult(meta, boundPayload(meta, { hp })).agent
        .browser;
    expect(
      browserOf({ nav: { brands: "Brave/131,Chromium/131,Not_A Brand/24" } }),
    ).toBe("brave");
    expect(
      browserOf({
        nav: { brands: "Google Chrome/131,Chromium/131,Not_A Brand/24" },
      }),
    ).toBe("chrome");
    expect(browserOf({ nav: { brands: "Chromium/131" } })).toBe(null);
    expect(browserOf({ nav: { brands: null } })).toBe(null);
  });

  test("dropping or editing the codes fails verification", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const honest = boundPayload(meta, { ag: ["cic_active", "stagehand"] });
    for (const ag of [
      [],
      ["stagehand"],
      ["cic_active"],
      ["stagehand", "cic_active"],
      ["cic_active", "stagehand", "zz"],
      "cic_active,stagehand",
    ]) {
      const forged = {
        ...honest,
        d: serializeBound({ ...JSON.parse(honest.d), ag }),
      };
      const r = verifyInstrumentationResult(meta, forged);
      expect(r.valid).toBe(false);
      expect(r.reason).toBe("failed_challenge");
    }
  });

  test("unsorted, duplicated or malformed codes are rejected even when bound", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    for (const ag of [
      ["stagehand", "cic_active"],
      ["cic_active", "cic_active"],
      ["Cic"],
      Array.from({ length: 33 }, (_, i) => `a${"b".repeat(i % 20)}`).sort(),
    ]) {
      const r = verifyInstrumentationResult(meta, boundPayload(meta, { ag }));
      expect(r.valid).toBe(false);
    }
  });

  test("bound automation codes become risk flags", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const r = verifyInstrumentationResult(
      meta,
      boundPayload(meta, {
        ag: ["automation", "cdp_trap", "shadow_patched"],
        p: {},
      }),
    );
    expect(r.valid).toBe(true);
    expect(r.riskFlags).toContain("automation_globals");
    expect(r.riskFlags).toContain("cdp_console_trap");
    expect(r.riskFlags).toContain("attach_shadow_patched");
  });

  test("the host console trap from inside the result is used", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const r = verifyInstrumentationResult(
      meta,
      boundPayload(meta, { p: {}, hp: { cdp: true } }),
    );
    expect(r.riskFlags).toContain("cdp_console_trap");
  });
});

describe("bound agent codes through validateChallenge", () => {
  async function run({ behavior, ag, bh }) {
    const { challenge, meta } = await issue({ behavior });
    const solutions = await solveChallengeFromPublic(challenge);
    return validateChallenge(TEST_SECRET, {
      token: challenge.token,
      solutions,
      instr: boundPayload(meta, { ag, ...(bh && { bh }) }),
    });
  }

  test("with behavior off the bound agent is returned top-level", async () => {
    const r = await run({ ag: ["genspark"] });
    expect(r.success).toBe(true);
    expect(r.agent).toMatchObject({
      detected: true,
      name: "genspark",
      confidence: "medium",
    });
    expect(r.riskFlags).toContain("agent:genspark");
  });

  test("with behavior on the bound agent labels the verdict", async () => {
    const r = await run({ behavior: true, ag: ["cic_active"] });
    expect(r.success).toBe(true);
    expect(r.behavior.verdict).toBe("agent");
    expect(r.behavior.agent).toMatchObject({
      name: "claude-in-chrome",
      confidence: "high",
    });
  });

  test("identified agents are blocked from the bound codes alone", async () => {
    const r = await run({
      behavior: { blockAgents: "identified" },
      ag: ["stagehand"],
      bh: emptyTrace(),
    });
    expect(r.success).toBe(false);
    expect(r.reason).toBe("behavior_agent");
    expect(r.behavior.agent.name).toBe("stagehand");
  });

  test("boundData fills every field the server reads", async () => {
    const meta = await generateInstrumentation({
      behavior: true,
      detectAutomatedInteractions: true,
    });
    expect(Object.keys(boundData(meta)).sort()).toEqual([
      "ag",
      "bh",
      "el",
      "hp",
      "ia",
      "p",
      "v",
      "vp",
    ]);
  });
});

describe("browser traits", () => {
  const ok = (v) => ({ s: 0, v });
  const components = (over = {}) => ({
    webglRenderer: ok("ANGLE (Apple, Apple M1, OpenGL 4.1)"),
    platform: ok("MacIntel"),
    hardwareConcurrency: ok(8),
    timezone: ok("Europe/Lisbon"),
    languages: ok(["en-US"]),
    touchSupport: ok([0, false, false]),
    webgl2Limits: ok([16384, 16384, 32, 16, 16]),
    intlLocale: ok("en-US"),
    mathResults: ok([1.4473461, 0.2265, 1.0471975511965979]),
    fontList: ok(["Arial Unicode MS", "Gill Sans", "Helvetica Neue", "Menlo"]),
    vendor: ok("Google Inc."),
    vendorGlobals: ok(["chrome"]),
    monochromeDepth: ok(0),
    nanSignByte: ok(127),
    oscpu: { s: -1, v: null },
    deviceMemory: ok(8),
    pdfViewerEnabled: ok(true),
    cssTrigonometry: ok("calc(0.207912px)"),
    radioFontFamily: { s: -1, v: null },
    userAgent: ok("Mozilla/5.0"),
    ...over,
  });
  const probe = (over = {}, mainNav = {}) => ({
    mainNav: { platform: "MacIntel", ...mainNav },
    workerNav: { hc: 8 },
    maxTouchPoints: 0,
    sg: components(over),
  });
  const traitsFor = async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    return (p) =>
      verifyInstrumentationResult(meta, boundPayload(meta, { p })).traits;
  };

  test("signals outside the trait list keep the same traits", async () => {
    const traits = await traitsFor();
    const a = traits(probe());
    expect(a).toBeString();
    expect(
      traits(
        probe({
          userAgent: ok("Mozilla/5.0 (X11)"),
          mathRandom: ok([1, 2, 3, 4, 5, 6]),
          eventIsTrusted: { e: "TypeError: boom" },
          attackGlobals: { s: -3, v: null },
        }),
      ),
    ).toBe(a);
  });

  test("a different GPU gives different traits", async () => {
    const traits = await traitsFor();
    expect(traits(probe({ webglRenderer: ok("ANGLE (NVIDIA)") }))).not.toBe(
      traits(probe()),
    );
  });

  test("moving to another timezone keeps the traits", async () => {
    const traits = await traitsFor();
    expect(traits(probe({ timezone: ok("America/Los_Angeles") }))).toBe(
      traits(probe({ timezone: ok("America/New_York") })),
    );
  });

  test("a graphics driver or API version bump keeps the traits", async () => {
    const traits = await traitsFor();
    const gpu = (r) => traits(probe({ webglRenderer: ok(r) }));
    for (const [before, after] of [
      [
        "ANGLE (Intel, Mesa Intel(R) Graphics (ADL GT2), OpenGL 4.6 (Core Profile) Mesa 22.2.1)",
        "ANGLE (Intel, Mesa Intel(R) Graphics (ADL GT2), OpenGL 4.6 (Core Profile) Mesa 23.0.4-0ubuntu1~22.04.1)",
      ],
      [
        "ANGLE (NVIDIA, NVIDIA Corporation, GeForce GTX 1050 Ti/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 460.73.01)",
        "ANGLE (NVIDIA, NVIDIA Corporation, GeForce GTX 1050 Ti/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 460.80)",
      ],
      [
        "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11-27.20.100.9126)",
        "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11-30.0.101.1404)",
      ],
      [
        "ANGLE (Intel, Vulkan 1.2.238 (Intel(R) HD Graphics 4600 (HSW GT2) (0x00000416)), Intel open-source Mesa driver-23.0.4)",
        "ANGLE (Intel, Vulkan 1.3.255 (Intel(R) HD Graphics 4600 (HSW GT2) (0x00000416)), Intel open-source Mesa driver-23.2.1)",
      ],
    ])
      expect(gpu(after)).toBe(gpu(before));
    expect(
      gpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504))"),
    ).not.toBe(gpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484))"));
  });

  test("WebGL limits separate otherwise equal machines", async () => {
    const traits = await traitsFor();
    expect(
      traits(probe({ webgl2Limits: ok([8192, 8192, 80, 16, 16]) })),
    ).not.toBe(traits(probe()));
  });

  test("installed fonts and the browser vendor separate otherwise equal machines", async () => {
    const traits = await traitsFor();
    const base = traits(probe());
    expect(traits(probe({ fontList: ok(["Gill Sans", "Menlo"]) }))).not.toBe(
      base,
    );
    expect(
      traits(
        probe({ vendor: ok("Apple Computer, Inc."), vendorGlobals: ok([]) }),
      ),
    ).not.toBe(base);
  });

  test("a failed or missing signal run gives no traits", async () => {
    const traits = await traitsFor();
    expect(traits(probe({ fontList: { s: -3, v: null } }))).toBeNull();
    expect(traits(probe({ webglRenderer: { e: "Error: boom" } }))).toBeNull();
    expect(traits(probe({ cssTrigonometry: undefined }))).toBeNull();
    expect(traits(probe({ webglRenderer: { s: -1, v: null } }))).toBeNull();
    expect(traits(probe({ webgl2Limits: { s: -3, v: null } }))).toBeNull();
    expect(traits(probe({ webgl2Limits: { e: "Error: boom" } }))).toBeNull();
    expect(traits(probe({ fontList: [] }))).toBeNull();
    expect(traits({ ...probe(), workerNav: {} })).toBeNull();
    expect(traits({ mainNav: {}, maxTouchPoints: 0, sg: null })).toBeNull();
    expect(traits({ mainNav: {}, maxTouchPoints: 0 })).toBeNull();
  });

  test("a browser without WebGL2 still gets traits with a null slot", async () => {
    const traits = await traitsFor();
    const t = traits(probe({ webgl2Limits: { s: -1, v: null } }));
    expect(t).toBeString();
    expect(JSON.parse(t)[5]).toBeNull();
    expect(t).not.toBe(traits(probe()));
  });

  test("trait strings and the font list are capped", async () => {
    const traits = await traitsFor();
    const long = "x".repeat(1000);
    const t = JSON.parse(
      traits(
        probe({
          vendor: ok(long),
          languages: ok([long]),
          fontList: ok(Array.from({ length: 500 }, (_, i) => `f${i}`)),
        }),
      ),
    );
    expect(t[9]).toHaveLength(256);
    expect(t[3][0]).toHaveLength(256);
    expect(t[8]).toHaveLength(200);
  });

  test("an invalid or oversized timezone gives no zone", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const zone = (tz) =>
      verifyInstrumentationResult(
        meta,
        boundPayload(meta, { p: probe({ timezone: ok(tz) }) }),
      ).zone;
    expect(zone("America/Argentina/Buenos_Aires")).toBe(
      "America/Argentina/Buenos_Aires",
    );
    expect(zone("Etc/GMT+3")).toBe("Etc/GMT+3");
    expect(zone("UTC")).toBe("UTC");
    expect(zone(`A/${"b".repeat(70)}`)).toBeNull();
    expect(zone("<script>")).toBeNull();
    expect(zone("Europe/Lisbon\n")).toBeNull();
    expect(zone(5)).toBeNull();
  });

  test("hostile signal entries do not throw", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const r = verifyInstrumentationResult(
      meta,
      boundPayload(meta, {
        p: {
          ...probe(),
          sg: { ...components(), webglRenderer: 5, fontList: "x" },
        },
      }),
    );
    expect(r.valid).toBe(true);
    expect(r.traits).toBeNull();
  });

  test("a core count that differs from the worker's stays out", async () => {
    const traits = await traitsFor();
    const p = (hc) => ({
      ...probe({ hardwareConcurrency: ok(hc) }),
      workerNav: { hc: 8 },
    });
    expect(traits(p(6))).toBe(traits(p(4)));
    expect(traits(p(8))).not.toBe(traits(p(6)));
  });

  test("Brave's per-session noise stays out of the traits", async () => {
    const traits = await traitsFor();
    const brave = (over) => traits(probe(over, { brave: true }));
    expect(
      brave({
        hardwareConcurrency: ok(4),
        fontList: ok(["Menlo"]),
        webgl2Limits: ok([1]),
      }),
    ).toBe(
      brave({
        hardwareConcurrency: ok(8),
        fontList: ok(["Gill Sans"]),
        webgl2Limits: ok([2]),
      }),
    );
  });

  test("touch support is reported so capd keeps the network for phones", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    const touch = (p) =>
      verifyInstrumentationResult(meta, boundPayload(meta, { p })).touch;
    expect(touch(probe())).toBe(false);
    expect(touch({ ...probe(), maxTouchPoints: 5 })).toBe(true);
    expect(touch({ ...probe(), maxTouchPoints: "x" })).toBe(false);
  });

  test("validateChallenge passes touch along with the traits", async () => {
    const { challenge, meta } = await issue({});
    const solutions = await solveChallengeFromPublic(challenge);
    const r = await validateChallenge(TEST_SECRET, {
      token: challenge.token,
      solutions,
      instr: boundPayload(meta, { p: { ...probe(), maxTouchPoints: 5 } }),
    });
    expect(r.success).toBe(true);
    expect(r.traits).toBeString();
    expect(r.touch).toBe(true);
  });

  test("validateChallenge passes the browser's timezone along", async () => {
    const { challenge, meta } = await issue({});
    const solutions = await solveChallengeFromPublic(challenge);
    const r = await validateChallenge(TEST_SECRET, {
      token: challenge.token,
      solutions,
      instr: boundPayload(meta, {
        p: probe({ timezone: ok("Europe/Lisbon") }),
      }),
    });
    expect(r.success).toBe(true);
    expect(r.zone).toBe("Europe/Lisbon");
  });

  test("no probe data gives no traits", async () => {
    const meta = await generateInstrumentation({ obfuscationLevel: 1 });
    expect(
      verifyInstrumentationResult(meta, boundPayload(meta)).traits,
    ).toBeUndefined();
  });
});
