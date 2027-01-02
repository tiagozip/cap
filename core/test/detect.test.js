import { describe, expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { detectAutomation, geometryStats } from "../src/detect.js";
import { validateChallenge } from "../src/index.js";
import {
  generateInstrumentation,
  verifyInstrumentationResult,
} from "../src/instrumentation.js";
import {
  answered,
  boundPayload,
  issue,
  solveChallengeFromPublic,
  TEST_SECRET,
} from "./helpers.js";

const frac = (n) => Array.from({ length: n }, (_, i) => 1200.88 + i * 3.17);
const ints = (n) => Array.from({ length: n }, (_, i) => 1200 + i * 3);

const nav = (over = {}) => ({
  ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36",
  platform: "MacIntel",
  languages: "en-US,en",
  hc: 8,
  tz: "Europe/Lisbon",
  brands: "Google Chrome/151,Chromium/151,Not.A/Brand/99",
  brave: false,
  ...over,
});

const ok = (v) => ({ s: 0, v });
const cleanSignals = () => ({
  mathRandom: ok([125537910, 1315302895, 829928704, 1285, 77, 9]),
  strippedBrowser: ok(false),
  pluginPrototypes: ok(true),
  mimeTypePrototypes: ok(true),
  nodeProcess: { s: -1, v: null },
  attackGlobals: ok([]),
  automationMarkers: ok([]),
  frameWebdriver: ok(false),
  getterToStringTrap: ok(false),
  languagesWritable: ok(false),
});

const chromeHuman = () => ({
  ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36",
  productSub: "20030107",
  webdriver: false,
  oscpu: "__undefined",
  deviceMemory: 8,
  uaDataPresent: true,
  uaData: {
    mobile: false,
    brands: ["Google Chrome/151", "Chromium/151", "Not.A/Brand/99"],
  },
  plugins: { length: 5 },
  pdfViewerEnabled: true,
  engine: { hasMozInnerScreenX: false, hasChrome: true },
  maxTouchPoints: 0,
  juggler: null,
  mainNav: nav(),
  workerNav: nav({ brands: null }),
  screen: { width: 1920, height: 1080 },
  innerWH: [945, 868],
  outerWH: [945, 1060],
  isExtended: false,
  fontWidths: frac(17),
  tamper: {
    getParameterWebGL: true,
    toDataURL: true,
    getImageData: true,
    permissionsQuery: true,
    fnToString: true,
  },
  sg: cleanSignals(),
});

const firefoxHuman = () => ({
  ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:154.0) Gecko/20100101 Firefox/154.0",
  productSub: "20100101",
  webdriver: false,
  oscpu: "Intel Mac OS X 10.15",
  deviceMemory: undefined,
  uaDataPresent: false,
  uaData: null,
  plugins: { length: 5 },
  pdfViewerEnabled: true,
  engine: { hasMozInnerScreenX: true, hasChrome: false },
  maxTouchPoints: 0,
  juggler: false,
  mainNav: nav(),
  screen: { width: 1920, height: 1080 },
  innerWH: [1200, 900],
  outerWH: [1200, 985],
  isExtended: false,
  fontWidths: frac(17),
  tamper: {
    getParameterWebGL: true,
    toDataURL: true,
    getImageData: true,
    permissionsQuery: true,
    fnToString: true,
  },
  sg: cleanSignals(),
});

const safariHuman = () => ({
  ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15",
  productSub: "20030107",
  webdriver: false,
  oscpu: "__undefined",
  deviceMemory: undefined,
  uaDataPresent: false,
  uaData: null,
  plugins: { length: 2 },
  pdfViewerEnabled: true,
  engine: { hasMozInnerScreenX: false, hasChrome: false },
  maxTouchPoints: 0,
  mainNav: nav(),
  screen: { width: 1728, height: 1117 },
  innerWH: [1200, 900],
  outerWH: [1200, 980],
  isExtended: false,
  fontWidths: frac(17),
  tamper: {
    getParameterWebGL: true,
    toDataURL: true,
    getImageData: true,
    permissionsQuery: true,
    fnToString: true,
  },
  sg: cleanSignals(),
});

describe("geometryStats", () => {
  test("null under 6 samples", () => {
    expect(geometryStats([1, 2, 3])).toBeNull();
    expect(geometryStats(null)).toBeNull();
  });
  test("counts whole-pixel widths and distinct values", () => {
    expect(geometryStats([1200, 1200, 1200, 1300, 1.5, 2.5])).toEqual({
      count: 4,
      blank: 0,
      distinct: 2,
      n: 6,
    });
  });
});

describe("detectAutomation humans", () => {
  test("desktop chrome passes", () => {
    const r = detectAutomation(chromeHuman());
    expect(r.pass).toBe(true);
    expect(r.blockedBy).toEqual([]);
    expect(r.riskFlags).toEqual([]);
  });

  test("firefox passes", () => {
    expect(detectAutomation(firefoxHuman()).pass).toBe(true);
  });

  test("ungoogled chromium (no brand, chrome-for-testing) passes", () => {
    const S = chromeHuman();
    S.uaData.brands = ["Chromium/141", "Not.A/Brand/99"];
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("android webview with zero plugins and no window.chrome passes", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/151.0.0.0 Mobile Safari/537.36";
    S.uaData = { mobile: true, brands: ["Chromium/151"] };
    S.plugins = { length: 0 };
    S.pdfViewerEnabled = false;
    S.engine.hasChrome = false;
    S.screen = { width: 412, height: 915 };
    S.innerWH = [412, 915];
    S.outerWH = [412, 915];
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("single-font system with many identical integer widths passes", () => {
    const S = chromeHuman();
    S.fontWidths = Array(17).fill(1200);
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("multi-monitor window taller than current screen passes", () => {
    const S = chromeHuman();
    S.isExtended = true;
    S.outerWH = [1600, 1400];
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("safari without navigator.webdriver passes", () => {
    const S = safariHuman();
    S.webdriver = undefined;
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(r.pass).toBe(true);
    expect(r.blockedBy).toEqual([]);
  });

  test("edge on ios passes (reported broken by kramli.de)", () => {
    const S = {
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/120.0.0.0 Mobile/15E148 Safari/604.1",
      productSub: "20030107",
      webdriver: undefined,
      oscpu: "__undefined",
      deviceMemory: undefined,
      uaDataPresent: false,
      uaData: null,
      plugins: { length: 0 },
      pdfViewerEnabled: true,
      engine: { hasMozInnerScreenX: false, hasChrome: false },
      maxTouchPoints: 5,
      mainNav: nav(),
      screen: { width: 390, height: 844 },
      innerWH: [390, 664],
      outerWH: [390, 844],
      isExtended: null,
      fontWidths: frac(17),
      tamper: {
        getParameterWebGL: true,
        toDataURL: true,
        getImageData: true,
        permissionsQuery: true,
        fnToString: true,
      },
      sg: cleanSignals(),
    };
    const wire = JSON.parse(JSON.stringify(S));
    const r = detectAutomation(wire, { fontStackCount: 17 });
    expect(r.pass).toBe(true);
    expect(r.blockedBy).toEqual([]);
  });

  test("ios browsers with an overshooting outerHeight pass", () => {
    const S = safariHuman();
    S.ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/120.0.0.0 Mobile/15E148 Safari/604.1";
    S.webdriver = undefined;
    S.isExtended = null;
    S.screen = { width: 390, height: 844 };
    S.outerWH = [390, 900];
    expect(detectAutomation(S, { fontStackCount: 17 }).pass).toBe(true);
  });

  test("old webkit webview without navigator.webdriver passes", () => {
    const S = safariHuman();
    S.ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
    S.webdriver = undefined;
    expect(detectAutomation(S, { fontStackCount: 17 }).pass).toBe(true);
  });

  test("firefox on a taller second monitor passes", () => {
    const S = firefoxHuman();
    S.isExtended = null;
    S.screen = { width: 1920, height: 1080 };
    S.outerWH = [1200, 1400];
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(r.pass).toBe(true);
    expect(r.blockedBy).toEqual([]);
  });

  test("safari on a taller second monitor passes", () => {
    const S = safariHuman();
    S.isExtended = null;
    S.outerWH = [1200, 1600];
    expect(detectAutomation(S, { fontStackCount: 17 }).pass).toBe(true);
  });

  test("maximized window overhanging the screen edge passes", () => {
    const S = chromeHuman();
    S.screen = { width: 1920, height: 1080 };
    S.outerWH = [1920, 1088];
    expect(detectAutomation(S, { fontStackCount: 17 }).pass).toBe(true);
  });

  test("font-poor system with two integer fallbacks passes", () => {
    const S = firefoxHuman();
    const w = frac(17);
    for (let i = 0; i < 9; i++) w[i] = i % 2 === 0 ? 1200 : 1400;
    S.fontWidths = w;
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(r.pass).toBe(true);
  });

  test("a complete probe reports no completeness failure", () => {
    for (const S of [chromeHuman(), firefoxHuman(), safariHuman()]) {
      const r = detectAutomation(S, { fontStackCount: 17 });
      expect(r.blockedBy).not.toContain("probe_incomplete");
    }
  });

  test("undefined-only fields may be dropped by JSON without failing", () => {
    const S = JSON.parse(JSON.stringify(firefoxHuman()));
    expect("deviceMemory" in S).toBe(false);
    expect(detectAutomation(S, { fontStackCount: 17 }).pass).toBe(true);
  });

  test("privacy extension patching canvas is a risk flag, not a block", () => {
    const S = chromeHuman();
    S.tamper.toDataURL = false;
    const r = detectAutomation(S);
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toEqual(["canvas_patched"]);
    S.lies = ["getParameterWebGL"];
    expect(detectAutomation(S).riskFlags).toEqual(["native_tamper"]);
  });

  test("privacy tools that change audio, text sizes, the clock or the GPU only label the visitor", () => {
    const S = chromeHuman();
    const clean = detectAutomation(S).riskFlags;
    for (const [change, flag] of [
      [{ au: [1, 1] }, "audio_altered"],
      [{ au: [0, 1] }, "audio_altered"],
      [{ lies: ["offsetWidth", "offsetHeight"] }, "font_sizes_patched"],
      [{ ck: 1 }, "clock_rounded"],
      [{ ld: true }, "lockdown_mode"],
    ]) {
      const r = detectAutomation({ ...S, ...change });
      expect(r.pass).toBe(true);
      expect(r.riskFlags).toEqual([...clean, flag]);
    }
    for (const same of [
      { au: [0, 0] },
      { au: [0, null] },
      { au: null },
      { ck: 0 },
      { ck: null },
      { ld: false },
    ])
      expect(detectAutomation({ ...S, ...same }).riskFlags).toEqual(clean);
  });

  test("a number for the GPU name is a mask unless the worker names a software one", () => {
    const S = chromeHuman();
    const ua = S.ua;
    const real = "ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified)";
    S.mainNav = { ua, gl: 4096 };
    S.workerNav = { ua, gl: real };
    const masked = detectAutomation(S);
    expect(masked.blockedBy).not.toContain("worker_mismatch");
    expect(masked.riskFlags).toContain("gpu_masked");
    S.workerNav = { ua, gl: "ANGLE (Google, Vulkan 1.3 (SwiftShader Device))" };
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
    S.mainNav = { ua, gl: "ANGLE (NVIDIA, GeForce RTX 4090)" };
    S.workerNav = { ua, gl: real };
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("Firefox's fingerprinting protection isn't called screen emulation", () => {
    const S = firefoxHuman();
    S.sm = 0;
    expect(detectAutomation(S).riskFlags).toContain("screen_override");
    S.ck = 1;
    expect(detectAutomation(S).riskFlags).not.toContain("screen_override");
    const C = chromeHuman();
    C.sm = 0;
    C.ck = 1;
    expect(detectAutomation(C).riskFlags).toContain("screen_override");
  });

  test("a masked core count gets its own flag and any other one still blocks", () => {
    const S = chromeHuman();
    const ua = S.ua;
    S.mainNav = { ua, hc: 8, ddg: true };
    S.workerNav = { ua, hc: 11 };
    const masked = detectAutomation(S);
    expect(masked.blockedBy).not.toContain("worker_mismatch");
    expect(masked.riskFlags).toContain("cores_masked");
    S.mainNav = { ua, hc: 11, ddg: true };
    expect(detectAutomation(S).riskFlags).not.toContain("cores_masked");
    S.mainNav = { ua, hc: 64 };
    const other = detectAutomation(S);
    expect(other.blockedBy).toContain("worker_mismatch");
    expect(other.riskFlags).not.toContain("cores_masked");
  });

  test("a replaced core count getter that says 4 or 8 is a mask, with or without canvas", () => {
    const S = chromeHuman();
    const ua = S.ua;
    S.mainNav = { ua, hc: 4 };
    S.workerNav = { ua, hc: 24 };
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
    S.lies = ["hardwareConcurrency"];
    const masked = detectAutomation(S);
    expect(masked.pass).toBe(true);
    expect(masked.riskFlags).toEqual(["cores_masked"]);
    S.lies = ["hardwareConcurrency", "toDataURL", "getImageData"];
    expect(detectAutomation(S).riskFlags).toEqual([
      "cores_masked",
      "canvas_patched",
    ]);
    S.lies = ["hardwareConcurrency", "webdriver"];
    const stealth = detectAutomation(S);
    expect(stealth.blockedBy).toContain("worker_mismatch");
    expect(stealth.riskFlags).toContain("native_tamper");
    expect(stealth.riskFlags).not.toContain("cores_masked");
    S.lies = ["hardwareConcurrency"];
    S.mainNav = { ua, hc: 6 };
    S.workerNav = { ua, hc: 24 };
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("privacy tools get their own flags and faked timezones and names still block", () => {
    const S = chromeHuman();
    const ua = S.ua;
    S.mainNav = { ua, tz: "Etc/GMT" };
    S.workerNav = { ua, tz: "Europe/Lisbon" };
    const zone = detectAutomation(S);
    expect(zone.blockedBy).toContain("worker_mismatch");
    expect(zone.riskFlags).toContain("timezone_faked");
    S.geoSpoof = true;
    expect(detectAutomation(S).riskFlags).not.toContain("timezone_faked");
    delete S.geoSpoof;
    S.mainNav = { ua };
    S.workerNav = { ua: ua.replace(/Chrome\/\d+/, "Chrome/1") };
    const named = detectAutomation(S);
    expect(named.blockedBy).toContain("worker_mismatch");
    expect(named.riskFlags).toContain("user_agent_faked");
    for (const gl of ["Brave", "Mozilla"]) {
      S.mainNav = { ua, gl };
      S.workerNav = { ua, gl };
      expect(detectAutomation(S).riskFlags).toContain("gpu_masked");
    }
    S.mainNav = { ua, gl: "ANGLE (Apple, Apple M3)" };
    S.workerNav = S.mainNav;
    S.cv = [1, 2486, 1];
    S.host = { loc: false };
    expect(detectAutomation(S).riskFlags).toEqual([]);
    S.cv = [1, 2486, 0];
    S.host = { loc: true };
    expect(detectAutomation(S)).toMatchObject({
      pass: true,
      riskFlags: ["location_faked", "canvas_altered"],
    });
  });

  test("CDP console trap and patched attachShadow are risk flags, not blocks", () => {
    const S = chromeHuman();
    S.cdp = { trap: true, shadow: false };
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toEqual(["cdp_console_trap", "attach_shadow_patched"]);
  });

  test("a clean or missing cdp field raises no flags", () => {
    const S = chromeHuman();
    expect(detectAutomation(S, { fontStackCount: 17 }).riskFlags).toEqual([]);
    S.cdp = { trap: false, shadow: true };
    expect(detectAutomation(S, { fontStackCount: 17 }).riskFlags).toEqual([]);
  });

  test("missing viewport (old widget) does not block", () => {
    const S = chromeHuman();
    delete S.innerWH;
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("brave farbling cores and languages differently in a worker passes", () => {
    const S = chromeHuman();
    S.mainNav = nav({ brave: true, hc: 4, languages: "en-US" });
    S.workerNav = nav({
      brave: true,
      hc: 6,
      languages: "en-US,en",
      brands: null,
    });
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("worker that failed to start does not block", () => {
    const S = chromeHuman();
    S.workerNav = null;
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("chromium on a touch device without window.chrome passes", () => {
    const S = chromeHuman();
    S.engine.hasChrome = false;
    S.maxTouchPoints = 5;
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("mobile chromium without window.chrome passes", () => {
    const S = chromeHuman();
    S.engine.hasChrome = false;
    S.uaData.mobile = true;
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("an iPad in desktop mode passes with an iPad worker platform", () => {
    const S = safariHuman();
    S.maxTouchPoints = 5;
    S.mainNav = nav({ ua: S.ua, brands: null });
    S.workerNav = nav({ ua: S.ua, platform: "iPad", brands: null });
    expect(detectAutomation(S).pass).toBe(true);
  });

  const firefoxTabletDesktopMode = (version = 160, workerVersion = version) => {
    const S = firefoxHuman();
    S.ua = `Mozilla/5.0 (X11; Linux x86_64; rv:${version}.0) Gecko/20100101 Firefox/${version}.0`;
    S.oscpu = "Linux armv81";
    S.maxTouchPoints = 5;
    S.screen = { width: 1280, height: 800 };
    S.innerWH = [1280, 720];
    S.outerWH = [1280, 720];
    S.mainNav = nav({ ua: S.ua, platform: "Linux armv81", brands: null });
    S.workerNav = nav({
      ua: `Mozilla/5.0 (Android 15; Mobile; rv:${workerVersion}.0) Gecko/${workerVersion}.0 Firefox/${workerVersion}.0`,
      platform: "Linux armv81",
      brands: null,
    });
    return S;
  };

  test("Firefox for Android in desktop mode passes with an Android worker UA", () => {
    expect(detectAutomation(firefoxTabletDesktopMode()).blockedBy).toEqual([]);
  });

  test("Firefox desktop mode with a different worker version still blocks", () => {
    expect(
      detectAutomation(firefoxTabletDesktopMode(160, 159)).blockedBy,
    ).toContain("worker_mismatch");
  });

  test("an Android Firefox worker UA on a non-gecko engine still blocks", () => {
    const S = firefoxTabletDesktopMode();
    S.engine = { hasMozInnerScreenX: false, hasChrome: false };
    S.productSub = "20030107";
    S.oscpu = "__undefined";
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("an iPad worker platform without touch still blocks", () => {
    const S = safariHuman();
    S.mainNav = nav({ ua: S.ua, brands: null });
    S.workerNav = nav({ ua: S.ua, platform: "iPad", brands: null });
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("Helium core noise passes for every value it can pick", () => {
    for (const [real, shown] of [
      [20, 16],
      [20, 14],
      [20, 12],
      [8, 4],
      [7, 6],
      [4, 2],
    ]) {
      const S = chromeHuman();
      S.mainNav = nav({ hc: shown });
      S.workerNav = nav({ hc: real });
      expect(detectAutomation(S).blockedBy).not.toContain("worker_mismatch");
    }
  });

  test("Vivo's lowered page core count passes, other phones still block", () => {
    const vivo =
      "Mozilla/5.0 (Linux; Android 16; V2307A Build/BP2A.250605.031.A3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36";
    for (const [ua, shown, blocked] of [
      [vivo, 1, false],
      [vivo, 2, false],
      [vivo, 3, true],
      [vivo.replace("V2307A", "vivo X20A"), 1, false],
      [vivo.replace("V2307A", "SM-S918B"), 1, true],
    ]) {
      const S = chromeHuman();
      S.ua = ua;
      S.mainNav = nav({ ua, hc: shown });
      S.workerNav = nav({ ua, hc: 8 });
      expect(
        detectAutomation(S).checks.find((c) => c.id === "worker_mismatch")
          .passed,
      ).toBe(!blocked);
    }
  });

  test("VivoBrowser's randomized page platform passes, other phones still block", () => {
    const vivo =
      "Mozilla/5.0 (Linux; Android 16; V2425A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36 VivoBrowser/29.8.3.0";
    const chrome =
      "Mozilla/5.0 (Linux; Android 16; V2425A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36";
    for (const [ua, shown, real, blocked] of [
      [vivo, "Linux armv6l", "Linux aarch64", false],
      [vivo, "Linux armv7l", "Linux aarch64", false],
      [vivo, "Linux arm", "Linux aarch64", false],
      [vivo, "Linux", "Linux aarch64", false],
      [vivo, "Linux armv8l", "Linux aarch64", false],
      [vivo, "Win32", "Linux aarch64", true],
      [vivo, "Linux armv7l", "Linux x86_64", true],
      [chrome, "Linux armv6l", "Linux aarch64", true],
    ]) {
      const S = chromeHuman();
      S.ua = ua;
      S.mainNav = nav({ ua, platform: shown });
      S.workerNav = nav({ ua, platform: real });
      expect(
        detectAutomation(S).checks.find((c) => c.id === "worker_mismatch")
          .passed,
      ).toBe(!blocked);
    }
  });

  test("old Opera's blank worker user agent passes", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/93.0.4577.63 Safari/537.36 OPR/79.0.4143.22";
    const brands = " Not;A Brand/99,Opera/79,Chromium/93";
    const run = (main, worker) => {
      const S = chromeHuman();
      S.ua = main.ua;
      S.mainNav = nav(main);
      S.workerNav = nav(worker);
      return detectAutomation(S).checks.find((c) => c.id === "worker_mismatch");
    };
    expect(run({ ua, brands }, { ua: "", brands }).passed).toBe(true);
    expect(
      run({ ua, brands }, { ua: ua.replace(" OPR/79.0.4143.22", ""), brands })
        .detail,
    ).toBe("differs in worker: ua");
    expect(
      run({ ua, brands }, { ua: "", brands: "Chromium/93,Not;A Brand/99" })
        .passed,
    ).toBe(false);
    const chrome = nav().ua;
    expect(run({ ua: chrome }, { ua: "" }).passed).toBe(false);
  });

  test("core counts Helium can't produce still block", () => {
    for (const [real, shown] of [
      [4, 8],
      [20, 10],
      [8, 2],
      [8, 5],
    ]) {
      const S = chromeHuman();
      S.mainNav = nav({ hc: shown });
      S.workerNav = nav({ hc: real });
      expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
    }
  });

  const ulaaHuman = (page = {}, worker = {}) => {
    const S = chromeHuman();
    const brands = "Chromium/151,Not?A_Brand/8";
    S.uaData = { mobile: false, brands: brands.split(",") };
    S.mainNav = nav({ brands, hc: 3, ulaa: true, gl: "DSFDIH65te", ...page });
    S.workerNav = nav({ brands, hc: 8, gl: "eQXKtaNmp\0", ...worker });
    S.host = { nav: nav({ brands, hc: 5 }) };
    S.glsh = { r: "dfrUXkWS0N", t: "metal" };
    return S;
  };

  test("Ulaa's scrambled core counts and GPU names pass", () => {
    const res = detectAutomation(ulaaHuman());
    expect(res.pass).toBe(true);
    for (const id of ["worker_mismatch", "frame_mismatch", "shader_mismatch"])
      expect([...res.blockedBy, ...res.riskFlags]).not.toContain(id);
  });

  test("Ulaa on a software renderer is flagged but not blocked", () => {
    const S = ulaaHuman();
    S.gp = [-957424081, 1];
    const res = detectAutomation(S);
    expect(res.pass).toBe(true);
    expect(res.checks.find((c) => c.id === "software_renderer").passed).toBe(
      false,
    );
  });

  test("scrambled values without the rest of Ulaa still block", () => {
    for (const [page, worker] of [
      [{ ulaa: false }],
      [{ ulaa: undefined }],
      [
        { brands: "Google Chrome/151,Chromium/151,Not.A/Brand/99" },
        { brands: null },
      ],
      [{ brands: "Chromium/151" }, { brands: null }],
      [{ gl: "ANGLE (Intel, Intel(R) UHD Graphics 620)" }],
      [{}, { gl: "ANGLE (Google, SwiftShader driver)" }],
      [{}, { gl: "tooLongForUlaa" }],
    ])
      expect(detectAutomation(ulaaHuman(page, worker)).blockedBy).toContain(
        "worker_mismatch",
      );
  });

  test("Ulaa can't hide other worker differences or automation", () => {
    for (const worker of [
      { platform: "Linux x86_64" },
      { ua: "Mozilla/5.0" },
      { tz: "UTC" },
      { languages: "ta-IN" },
    ])
      expect(detectAutomation(ulaaHuman({}, worker)).blockedBy).toContain(
        "worker_mismatch",
      );
    const S = ulaaHuman();
    S.webdriver = true;
    expect(detectAutomation(S).pass).toBe(false);
  });

  test("DuckDuckGo's fixed page core count passes", () => {
    const S = safariHuman();
    S.mainNav = nav({ ua: S.ua, brands: null, hc: 4, ddg: true });
    S.workerNav = nav({ ua: S.ua, brands: null, hc: 8 });
    expect(detectAutomation(S).blockedBy).not.toContain("worker_mismatch");
  });

  test("a DuckDuckGo marker with an odd core count still blocks", () => {
    const S = safariHuman();
    S.mainNav = nav({ ua: S.ua, brands: null, hc: 16, ddg: true });
    S.workerNav = nav({ ua: S.ua, brands: null, hc: 8 });
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("DuckDuckGo's extra brand on Windows passes", () => {
    const S = chromeHuman();
    const brands = "Chromium/157,Not.A/Brand/99,Microsoft Edge WebView2/157";
    S.mainNav = nav({ brands: `${brands},DuckDuckGo/157`, ddg: true });
    S.workerNav = nav({ brands });
    expect(detectAutomation(S).blockedBy).not.toContain("worker_mismatch");
  });

  test("an extra brand without the DuckDuckGo marker still blocks", () => {
    const S = chromeHuman();
    const brands = "Chromium/157,Not.A/Brand/99";
    S.mainNav = nav({ brands: `${brands},DuckDuckGo/157` });
    S.workerNav = nav({ brands });
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("a lower page core count outside Chromium still blocks", () => {
    const S = safariHuman();
    S.mainNav = nav({ ua: S.ua, brands: null, hc: 6 });
    S.workerNav = nav({ ua: S.ua, brands: null, hc: 8 });
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("Safari reporting Apple GPU and compiling Metal passes", () => {
    const S = safariHuman();
    S.glsh = { r: "Apple GPU", t: "metal" };
    expect(detectAutomation(S).riskFlags).not.toContain("shader_mismatch");
  });

  test("hinted text on ChromeOS at 1x passes", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36";
    S.screen = { width: 1366, height: 768, dpr: 1 };
    S.fontWidths = ints(17);
    expect(detectAutomation(S).blockedBy).not.toContain("geometry_quantized");
  });

  test("hinted text on Linux at 1x passes", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";
    S.screen = { width: 1920, height: 1080, dpr: 1 };
    S.fontWidths = ints(17);
    expect(detectAutomation(S).blockedBy).not.toContain("geometry_quantized");
  });

  test("device-pixel text in Chrome on Windows passes", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
    S.screen = { width: 1920, height: 1080, dpr: 1 };
    S.fontWidths = ints(17);
    expect(detectAutomation(S).blockedBy).not.toContain("geometry_quantized");
    S.screen = { width: 1536, height: 864, dpr: 1.25 };
    S.fontWidths = [
      1212, 1145.6, 980, 1212, 1145.6, 1080, 1218.4, 1145.6, 1145.6, 1145.6,
      1374.4, 1145.6, 1207.2, 1123.2, 1145.6, 1212, 1145.6,
    ];
    expect(detectAutomation(S).blockedBy).not.toContain("geometry_quantized");
  });

  test("Firefox on Windows with mostly whole widths passes", () => {
    const S = firefoxHuman();
    S.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0";
    S.oscpu = "Windows NT 10.0; Win64; x64";
    S.screen = { width: 1920, height: 1080, dpr: 1 };
    S.fontWidths = [
      1195, 1148, 1000, 1195, 1148, 1075, 1211, 1148, 1148, 1148, 1148, 1148,
      1197.27, 1126, 1148, 1148, 1148,
    ];
    expect(detectAutomation(S).blockedBy).not.toContain("geometry_quantized");
  });

  test("juggler flag on a non-gecko engine is ignored", () => {
    const S = safariHuman();
    S.juggler = true;
    expect(detectAutomation(S).pass).toBe(true);
  });
});

describe("detectAutomation bots", () => {
  test("camoufox quantized geometry", () => {
    const S = firefoxHuman();
    S.fontWidths = ints(17);
    const r = detectAutomation(S);
    expect(r.pass).toBe(false);
    expect(r.blockedBy).toEqual(["geometry_quantized"]);
  });

  test("whole-pixel text on Linux at 2x still blocks", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";
    S.screen = { width: 1920, height: 1080, dpr: 2 };
    S.fontWidths = ints(17);
    expect(detectAutomation(S).blockedBy).toContain("geometry_quantized");
  });

  test("hinted Firefox text on Linux at 2x passes, as with resistFingerprinting", () => {
    const S = firefoxHuman();
    S.ua =
      "Mozilla/5.0 (X11; Linux x86_64; rv:159.0) Gecko/20100101 Firefox/159.0";
    S.oscpu = "Linux x86_64";
    S.screen = { width: 1920, height: 1080, dpr: 2 };
    S.fontWidths = ints(17);
    expect(detectAutomation(S).blockedBy).not.toContain("geometry_quantized");
  });

  test("whole-pixel Firefox text on Linux at a fractional scale still blocks", () => {
    const S = firefoxHuman();
    S.ua =
      "Mozilla/5.0 (X11; Linux x86_64; rv:159.0) Gecko/20100101 Firefox/159.0";
    S.oscpu = "Linux x86_64";
    S.screen = { width: 1920, height: 1080, dpr: 1.5 };
    S.fontWidths = ints(17);
    expect(detectAutomation(S).blockedBy).toContain("geometry_quantized");
  });

  test("Brave's bucketed screen with a zoomed-out window passes", () => {
    const S = chromeHuman();
    S.mainNav = nav({ brave: true });
    S.workerNav = nav({ brave: true });
    S.isExtended = false;
    S.screen = { width: 3840, height: 2160, dpr: 1 };
    S.outerWH = [4268, 2400];
    S.innerWH = [4260, 2392];
    const r = detectAutomation(S);
    expect(r.blockedBy).not.toContain("window_exceeds_screen");
    expect(r.blockedBy).not.toContain("viewport_override");
  });

  test("samsung internet on android reporting a taller window is not blocked", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/148.0.0.0 Mobile Safari/537.36";
    S.uaData = { ...S.uaData, mobile: true, platform: "Android" };
    S.isExtended = false;
    S.screen = { width: 384, height: 832, dpr: 2.8125 };
    S.outerWH = [384, 870];
    expect(detectAutomation(S).blockedBy).not.toContain(
      "window_exceeds_screen",
    );
  });

  test("a maximized Windows window overhanging the screen passes", () => {
    const S = chromeHuman();
    S.isExtended = false;
    S.screen = { width: 1536, height: 864, dpr: 1.25 };
    S.outerWH = [1554, 882];
    expect(detectAutomation(S).blockedBy).not.toContain(
      "window_exceeds_screen",
    );
  });

  test("Samsung Internet in desktop mode on a phone passes", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/148.0.0.0 Safari/537.36";
    S.maxTouchPoints = 5;
    S.isExtended = false;
    S.screen = { width: 360, height: 800, dpr: 4.21875 };
    S.outerWH = [384, 832];
    expect(detectAutomation(S).blockedBy).not.toContain(
      "window_exceeds_screen",
    );
    S.maxTouchPoints = 0;
    expect(detectAutomation(S).blockedBy).toContain("window_exceeds_screen");
  });

  test("Samsung Internet in desktop mode on a rotated phone passes", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/148.0.0.0 Safari/537.36";
    S.maxTouchPoints = 5;
    S.screen = { width: 800, height: 360, dpr: 2.8125 };
    S.outerWH = [832, 384];
    expect(detectAutomation(S).blockedBy).not.toContain(
      "window_exceeds_screen",
    );
  });

  test("Samsung Internet on Windows passes with its fixed screen size", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/157.0.0.0 Safari/537.36";
    S.uaData = {
      mobile: false,
      brands: ["Samsung Browser/31.0", "Chromium/157", "Not?A_Brand/99"],
    };
    S.sm = 0;
    S.screen = { width: 1440, height: 900, dpr: 1 };
    S.innerWH = [1872, 956];
    S.outerWH = [1920, 1032];
    expect(detectAutomation(S).blockedBy).not.toContain(
      "window_exceeds_screen",
    );
    for (const over of [
      { screen: { width: 800, height: 600, dpr: 1 } },
      { sm: 1 },
      { uaData: chromeHuman().uaData },
    ])
      expect(detectAutomation({ ...S, ...over }).blockedBy).toContain(
        "window_exceeds_screen",
      );
  });

  test("Chrome on Linux with a scaled down window passes", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
    for (const [width, height, dpr, outer, inner, blocked] of [
      [1440, 900, 1.8125, [1585, 930], [1585, 809], false],
      [1920, 1080, 0.90625, [2119, 1160], [2119, 1073], false],
      [1440, 900, 1, [1870, 1058], [1870, 881], true],
      [800, 600, 0.90625, [1920, 1080], [1920, 960], true],
    ]) {
      S.screen = { width, height, dpr };
      S.outerWH = outer;
      S.innerWH = inner;
      expect(
        detectAutomation(S).blockedBy.includes("window_exceeds_screen"),
      ).toBe(blocked);
    }
  });

  test("a window taller than an odd screen still blocks outside Brave", () => {
    const S = chromeHuman();
    S.isExtended = false;
    S.screen = { width: 3840, height: 2160, dpr: 1 };
    S.outerWH = [4268, 2400];
    expect(detectAutomation(S).blockedBy).toContain("window_exceeds_screen");
  });

  test("whole-pixel text on ChromeOS at a fractional scale still blocks", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36";
    S.screen = { width: 1366, height: 768, dpr: 1.25 };
    S.fontWidths = ints(17);
    expect(detectAutomation(S).blockedBy).toContain("geometry_quantized");
  });

  test("font widths measured in an unrendered frame are all zero", () => {
    const S = chromeHuman();
    S.fontWidths = Array(17).fill(0);
    const r = detectAutomation(S);
    expect(r.pass).toBe(false);
    expect(r.blockedBy).toEqual(["geometry_unmeasured"]);
  });

  test("plain playwright: webdriver true", () => {
    const S = chromeHuman();
    S.webdriver = true;
    expect(detectAutomation(S).blockedBy).toContain("webdriver_true");
  });

  test("webdriver deleted on blink", () => {
    const S = chromeHuman();
    S.webdriver = undefined;
    expect(detectAutomation(S).blockedBy).toContain("webdriver_stripped");
  });

  test("gecko exposing chromium-only apis", () => {
    const S = firefoxHuman();
    S.deviceMemory = 8;
    expect(detectAutomation(S).blockedBy).toContain("gecko_contradiction");
  });

  test("patchright: window taller than screen and viewport override", () => {
    const S = chromeHuman();
    S.screen = { width: 1280, height: 720 };
    S.innerWH = [1280, 720];
    S.outerWH = [1288, 805];
    const r = detectAutomation(S);
    expect(r.blockedBy).toEqual(["window_exceeds_screen", "viewport_override"]);
  });

  test("headless token in brands", () => {
    const S = chromeHuman();
    S.uaData.brands = ["HeadlessChrome/151", "Chromium/151"];
    expect(detectAutomation(S).blockedBy).toContain("headless_token");
  });

  test("stripped probe is rejected, not passed", () => {
    const r = detectAutomation({}, { fontStackCount: 17 });
    expect(r.pass).toBe(false);
    expect(r.blockedBy).toContain("probe_incomplete");
  });

  test("partially stripped probe is rejected", () => {
    const S = chromeHuman();
    S.fontWidths = [1, 2, 3, 4, 5];
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(r.pass).toBe(false);
    expect(r.blockedBy).toContain("probe_incomplete");
  });

  test("dropping a single field is rejected", () => {
    for (const field of [
      "ua",
      "screen",
      "outerWH",
      "fontWidths",
      "isExtended",
      "uaDataPresent",
    ]) {
      const S = chromeHuman();
      delete S[field];
      const r = detectAutomation(S, { fontStackCount: 17 });
      expect(r.blockedBy).toContain("probe_incomplete");
    }
  });

  test("wrong field types are rejected", () => {
    const S = chromeHuman();
    S.screen = [];
    S.fontWidths = "abc";
    S.isExtended = "no";
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(r.pass).toBe(false);
    expect(r.blockedBy).toContain("probe_incomplete");
  });

  test("array vector is rejected", () => {
    const r = detectAutomation([], { fontStackCount: 17 });
    expect(r.pass).toBe(false);
    expect(r.blockedBy).toContain("probe_incomplete");
  });

  test("headless chromium hiding webdriver is still caught", () => {
    const S = chromeHuman();
    S.webdriver = undefined;
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(r.blockedBy).toContain("webdriver_stripped");
  });

  test("window taller than a known single screen is still caught", () => {
    const S = chromeHuman();
    S.isExtended = false;
    S.screen = { width: 1280, height: 720 };
    S.outerWH = [1288, 805];
    expect(detectAutomation(S, { fontStackCount: 17 }).blockedBy).toContain(
      "window_exceeds_screen",
    );
  });

  test("hostile key names and lengths are bounded in detail output", () => {
    const S = chromeHuman();
    S.tamper = {};
    for (let i = 0; i < 2000; i++) S.tamper[`k${i}`.repeat(50)] = false;
    const r = detectAutomation(S, { fontStackCount: 17 });
    const native = r.checks.find((c) => c.id === "native_tamper");
    expect(native.detail.length).toBeLessThan(400);
  });

  test("oversized fontWidths is bounded", () => {
    const S = chromeHuman();
    S.fontWidths = Array.from({ length: 200000 }, () => 1200);
    const t0 = performance.now();
    const r = detectAutomation(S, { fontStackCount: 17 });
    expect(performance.now() - t0).toBeLessThan(200);
    expect(r.blockedBy).toContain("probe_incomplete");
  });

  test("missing vector fails closed", () => {
    expect(detectAutomation(null).pass).toBe(false);
    expect(detectAutomation(null).blockedBy).toEqual(["probe_missing"]);
  });

  test("playwright firefox: juggler package registered", () => {
    const S = firefoxHuman();
    S.juggler = true;
    expect(detectAutomation(S).blockedBy).toEqual(["juggler_package"]);
  });

  test("headless shell with a spoofed ua: no window.chrome", () => {
    const S = chromeHuman();
    S.engine.hasChrome = false;
    expect(detectAutomation(S).blockedBy).toEqual(["chrome_object_missing"]);
  });

  test("WeChat's built-in XWeb browser has no window.chrome and passes", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36 NetType/WIFI MicroMessenger/7.0.20.1781(0x6700143B) WindowsWechat(0x63090a13) UnifiedPCWindowsWechat(0xf2541022) XWEB/16467 NT/6.1 Flue";
    const S = chromeHuman();
    S.ua = ua;
    S.uaData = { mobile: false, brands: [] };
    S.engine.hasChrome = false;
    S.mainNav = nav({ ua, brands: "" });
    S.workerNav = nav({ ua, brands: "" });
    const r = detectAutomation(S);
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toContain("ua_hints_blank");
  });

  test("playwright locale option leaks through the worker", () => {
    const S = chromeHuman();
    S.mainNav = nav({ languages: "de-DE" });
    S.workerNav = nav({ languages: "en-US", brands: null });
    const r = detectAutomation(S);
    expect(r.blockedBy).toEqual(["worker_mismatch"]);
    expect(r.checks.find((c) => c.id === "worker_mismatch").detail).toBe(
      "differs in worker: languages",
    );
  });

  test("init script spoofing ua and cores leaks through the worker", () => {
    const S = chromeHuman();
    S.mainNav = nav({
      ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/156.0.0.0",
      hc: 16,
    });
    S.workerNav = nav({ brands: null });
    expect(
      detectAutomation(S).checks.find((c) => c.id === "worker_mismatch").detail,
    ).toBe("differs in worker: ua, hc");
  });
});

describe("verifyInstrumentationResult with probe", () => {
  test("generated script collects the probe", async () => {
    const r = await generateInstrumentation({ obfuscationLevel: 1 });
    const js = inflateRawSync(
      Buffer.from(r.instrumentation, "base64"),
    ).toString("utf8");
    expect(js).not.toContain("fontWidths");
    expect(js).toContain("outerWidth");
    expect(js).toContain("native code");
  });

  test("blocking mode rejects a detected vector with blockedBy", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    const S = chromeHuman();
    S.webdriver = true;
    const v = verifyInstrumentationResult(
      r,
      boundPayload(r, { p: answered(r, S) }),
    );
    expect(v.valid).toBe(false);
    expect(v.reason).toBe("instr_automated_browser");
    expect(v.blockedBy).toEqual(["webdriver_true"]);
  });

  test("a quick block still reports what the probe saw", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    const S = chromeHuman();
    S.webdriver = true;
    const v = verifyInstrumentationResult(
      r,
      boundPayload(r, { p: answered(r, S), ag: ["a_webdriver_true"] }),
    );
    expect(v.valid).toBe(false);
    expect(v.reason).toBe("instr_automated_browser");
    expect(v.blockedBy).toEqual(["webdriver_true"]);
    expect(v.riskFlags.filter((id) => id === "webdriver_true")).toHaveLength(1);
    expect(v.traits).toBeDefined();
  });

  test("a quick block names its check when the probe looks clean or is missing", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    for (const p of [answered(r, chromeHuman()), null]) {
      const v = verifyInstrumentationResult(
        r,
        boundPayload(r, { p, ag: ["a_automation_globals"] }),
      );
      expect(v.valid).toBe(false);
      expect(v.reason).toBe("instr_automated_browser");
      expect(v.blockedBy).toEqual(["automation_globals"]);
    }
  });

  test("gecko claiming to be chrome is flagged, not called automation", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    const S = firefoxHuman();
    S.ua =
      "Mozilla/5.0 (Linux; Android 17; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
    const v = verifyInstrumentationResult(
      r,
      boundPayload(r, { p: answered(r, S) }),
    );
    expect(v.valid).toBe(true);
    expect(v.riskFlags).toContain("engine_mismatch");
    S.juggler = true;
    const bot = verifyInstrumentationResult(
      r,
      boundPayload(r, { p: answered(r, S) }),
    );
    expect(bot.valid).toBe(false);
    expect(bot.blockedBy).toEqual(["juggler_package"]);
  });

  test("blocking mode requires the probe", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    const v = verifyInstrumentationResult(r, boundPayload(r));
    expect(v.valid).toBe(false);
    expect(v.reason).toBe("instr_probe_missing");
  });

  test("a result without the probe is flagged when blocking is off", async () => {
    const r = await generateInstrumentation({});
    const v = verifyInstrumentationResult(r, boundPayload(r, { p: null }));
    expect(v.valid).toBe(true);
    expect(v.riskFlags).toContain("probe_incomplete");
    expect(v.traits).toBeUndefined();
  });

  test("widget-supplied viewport feeds the override check", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    const S = chromeHuman();
    delete S.innerWH;
    S.screen = { width: 1280, height: 720 };
    S.outerWH = [1288, 805];
    const v = verifyInstrumentationResult(
      r,
      boundPayload(r, { p: answered(r, S), vp: [1280, 720] }),
    );
    expect(v.valid).toBe(false);
    expect(v.blockedBy).toContain("viewport_override");
  });

  test("non-blocking mode passes a detected vector but reports flags", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: false });
    const S = chromeHuman();
    S.webdriver = true;
    S.tamper.toDataURL = false;
    const v = verifyInstrumentationResult(
      r,
      boundPayload(r, { p: answered(r, S) }),
    );
    expect(v.valid).toBe(true);
    expect(v.riskFlags).toEqual(["webdriver_true", "canvas_patched"]);
    expect(v.blockedBy).toEqual(["webdriver_true"]);
  });

  test("human vector passes in blocking mode", async () => {
    const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
    const v = verifyInstrumentationResult(
      r,
      boundPayload(r, { p: answered(r, chromeHuman()) }),
    );
    expect(v.valid).toBe(true);
  });

  describe("missing answers", () => {
    const check = async (change, human = chromeHuman) => {
      const r = await generateInstrumentation({ blockAutomatedBrowsers: true });
      const p = answered(r, human());
      change(p);
      return verifyInstrumentationResult(r, boundPayload(r, { p }));
    };

    test("leaving out an answer every browser has fails the solve", async () => {
      for (const field of [
        "evalLen",
        "tzo",
        "fm",
        "na",
        "urlq",
        "langs",
        "activeText",
        "lies",
        "sd",
        "no",
        "stealth",
        "mct",
        "ld",
        "nl",
        "sm",
      ]) {
        const v = await check((p) => {
          p[field] = null;
        });
        expect(v.blockedBy).toEqual(["answers_missing"]);
        expect(v.flagDetails.answers_missing).toBe(`missing: ${field}`);
      }
    });

    test("a made-up value doesn't count as an answer", async () => {
      for (const [field, value] of [
        ["na", 0],
        ["nl", "x"],
        ["sm", 2],
        ["tzo", "0"],
      ]) {
        const v = await check((p) => {
          p[field] = value;
        });
        expect(v.blockedBy).toContain("answers_missing");
      }
    });

    test("signals can't be left out or called unsupported", async () => {
      for (const change of [
        (sg) => delete sg.vendorGlobals,
        (sg) => delete sg.requestInitReads,
        (sg) => {
          sg.pluginIntegrity = { s: -1, v: null };
        },
      ]) {
        const v = await check((p) => change(p.sg));
        expect(v.blockedBy).toEqual(["answers_missing"]);
      }
    });

    test("a worker that answers has to answer in full", async () => {
      const v = await check((p) => {
        p.workerNav = { ...p.workerNav, platform: null };
      });
      expect(v.blockedBy).toEqual(["answers_missing"]);
    });

    test("one missing optional answer is fine, most of them are flagged", async () => {
      const one = await check((p) => {
        p.workerNav = null;
      }, safariHuman);
      expect(one.valid).toBe(true);
      expect(one.riskFlags).not.toContain("many_answers_missing");
      const all = await check((p) => {
        for (const k of ["workerNav", "gp", "cv", "au", "mc"]) p[k] = null;
      }, safariHuman);
      expect(all.valid).toBe(true);
      expect(all.riskFlags).toContain("many_answers_missing");
    });

    test("only browsers older than CSS mod() can skip the CSS program", async () => {
      const skip = (ua) =>
        check((p) => {
          p.ua = ua;
          p.css = null;
        }, safariHuman);
      for (const ua of [
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.3 Safari/605.1.15",
        "Mozilla/5.0 (iPhone; CPU iPhone OS 15_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
        "Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Windows NT 6.1; rv:115.0) Gecko/20100101 Firefox/115.0",
        "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Goanna/20250101 Firefox/128.0 PaleMoon/33.7",
        "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0 SeaMonkey/2.53.26",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_6) AppleWebKit/605.1.15 (KHTML, like Gecko)",
      ])
        expect((await skip(ua)).riskFlags).not.toContain(
          "css_program_mismatch",
        );
      for (const ua of [
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.4 Safari/605.1.15",
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        "Mozilla/5.0",
      ])
        expect((await skip(ua)).blockedBy).toContain("css_program_mismatch");
    });
  });
});

describe("detectAutomation headless research checks", () => {
  const human = () => ({
    ...chromeHuman(),
    hev: {
      pv: "15.1.0",
      ar: "arm",
      fv: "151.0.7000.1",
      bi: "64",
      fl: "Google Chrome,Chromium,Not.A/Brand",
    },
    lies: [],
    stealth: { iframe: false, runtime: false },
    activeText: ["rgb(255, 0, 0)", false],
    evalLen: 33,
    langs: [2, true],
    host: {
      nav: { ...nav(), webdriver: false },
      doc: false,
      cdp: false,
      ec: [3, 1, 12],
      dm: false,
    },
    urlq: "q:/",
    sm: 1,
    mct: false,
    nl: 0,
    mc: [1, 1],
    kbd: ["q", "z"],
    cv: [1, 2000],
    bhn: [0, 0, 0, 0, 40, 10, 3, 0, 0, 0, 0],
    bha: { k: 0, tr: 1 },
  });

  test("a desktop chrome with every new field passes with no flags", () => {
    const r = detectAutomation(human());
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toEqual([]);
  });

  test("blank client hints on desktop are a risk flag, not a block", () => {
    const S = human();
    S.uaData.brands = [];
    S.hev = { pv: "", ar: "", fv: "", bi: "", fl: "" };
    const r = detectAutomation(S);
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toContain("ua_hints_blank");
  });

  test("a --user-agent flag that only blanks high-entropy hints passes", () => {
    const S = human();
    S.hev = { pv: "", ar: "", fv: "", bi: "", fl: "" };
    expect(detectAutomation(S).blockedBy).not.toContain("ua_hints_blank");
  });

  test("empty brands on android is not a block", () => {
    const S = human();
    S.ua =
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36";
    S.uaData = { mobile: true, brands: [] };
    expect(detectAutomation(S).blockedBy).not.toContain("ua_hints_blank");
  });

  test("a fake chrome.runtime or attached iframe proxy blocks", () => {
    const S = human();
    S.stealth = { iframe: true, runtime: true };
    expect(detectAutomation(S).blockedBy).toEqual([
      "iframe_patched",
      "chrome_runtime_forged",
    ]);
  });

  test("proxied getters join native_tamper as a risk flag", () => {
    const S = human();
    S.lies = ["languages", "webdriver"];
    const r = detectAutomation(S);
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toEqual(["native_tamper"]);
  });

  test("a V8 engine claiming Firefox is flagged", () => {
    const S = firefoxHuman();
    S.evalLen = 33;
    expect(detectAutomation(S).riskFlags).toContain("engine_mismatch");
  });

  test("windows claim rendering ActiveText red is flagged", () => {
    const S = human();
    S.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
    expect(detectAutomation(S).riskFlags).toContain("os_mismatch");
    S.activeText = ["rgb(0, 102, 204)", false];
    expect(detectAutomation(S).riskFlags).not.toContain("os_mismatch");
  });

  test("GeoSpoof gets its own flag instead of blocking", () => {
    const S = human();
    S.mainNav = nav({ ua: S.ua, tz: "Europe/Berlin" });
    S.workerNav = nav({ ua: S.ua, tz: "Asia/Kolkata" });
    S.tamper.fnToString = false;
    S.tzo = 210;
    const plain = detectAutomation(S);
    expect(plain.blockedBy).toContain("worker_mismatch");
    expect(plain.riskFlags).toContain("native_tamper");
    S.geoSpoof = true;
    const spoofed = detectAutomation(S);
    expect(spoofed.pass).toBe(true);
    expect(spoofed.riskFlags).toEqual(["geo_spoofed"]);
    S.tamper.getParameterWebGL = false;
    expect(detectAutomation(S).riskFlags).toContain("native_tamper");
    S.workerNav = nav({ ua: "Mozilla/5.0 other", tz: "Asia/Kolkata" });
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });

  test("a DevTools timezone override is flagged", () => {
    const S = human();
    S.tzo = -540;
    expect(detectAutomation(S).riskFlags).toContain("timezone_override");
    S.tzo = 0;
    expect(detectAutomation(S).riskFlags).not.toContain("timezone_override");
    S.tzo = 7;
    expect(detectAutomation(S).riskFlags).not.toContain("timezone_override");
  });

  test("a windows claim with a unix C library is flagged", () => {
    const S = human();
    S.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
    S.lc = [1215752191, true];
    expect(detectAutomation(S).riskFlags).toContain("libc_mismatch");
    S.lc = [2147483647, false];
    expect(detectAutomation(S).riskFlags).not.toContain("libc_mismatch");
  });

  test("a mac claim with the windows C library is flagged", () => {
    const S = human();
    S.lc = [2147483647, false];
    expect(detectAutomation(S).riskFlags).toContain("libc_mismatch");
    S.lc = [1215752191, true];
    expect(detectAutomation(S).riskFlags).not.toContain("libc_mismatch");
    S.lc = null;
    expect(detectAutomation(S).riskFlags).not.toContain("libc_mismatch");
  });

  test("a word step that contradicts the OS is flagged", () => {
    const S = human();
    S.ws = 4;
    expect(detectAutomation(S).riskFlags).toContain("editing_mismatch");
    S.ws = 3;
    expect(detectAutomation(S).riskFlags).not.toContain("editing_mismatch");
    S.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
    expect(detectAutomation(S).riskFlags).toContain("editing_mismatch");
    S.ws = 4;
    expect(detectAutomation(S).riskFlags).not.toContain("editing_mismatch");
  });

  test("word steps from gecko and webkit are not flagged", () => {
    const firefox = human();
    firefox.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0";
    firefox.uaDataPresent = false;
    firefox.engine = {
      ...firefox.engine,
      hasChrome: false,
      hasMozInnerScreenX: true,
    };
    firefox.ws = 3;
    expect(detectAutomation(firefox).riskFlags).not.toContain(
      "editing_mismatch",
    );
    const safari = human();
    safari.ua =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15";
    safari.uaDataPresent = false;
    safari.engine = { ...safari.engine, hasChrome: false };
    safari.ws = 4;
    expect(detectAutomation(safari).riskFlags).not.toContain(
      "editing_mismatch",
    );
  });

  test("forced colors on windows is not flagged", () => {
    const S = human();
    S.ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
    S.activeText = ["rgb(255, 0, 0)", true];
    expect(detectAutomation(S).riskFlags).not.toContain("os_mismatch");
  });

  test("empty languages are flagged", () => {
    const S = human();
    S.langs = [0, false];
    expect(detectAutomation(S).riskFlags).toContain("languages_inconsistent");
  });

  test("host page values that differ from Cap's frame are flagged", () => {
    const S = human();
    S.host.nav = { ...S.host.nav, languages: "de-DE", webdriver: true };
    expect(detectAutomation(S).riskFlags).toContain("frame_mismatch");
  });

  test("a host user agent rewritten by an embedding app is not flagged", () => {
    const S = human();
    S.host.nav = { ...S.host.nav, ua: "Mozilla/5.0 Something/1.0" };
    expect(detectAutomation(S).riskFlags).not.toContain("frame_mismatch");
  });

  test("an intercepted document and host cdp are risk flags", () => {
    const S = human();
    S.host.doc = true;
    S.cdp = { trap: true, shadow: true };
    const r = detectAutomation(S);
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toEqual(["document_intercepted", "cdp_console_trap"]);
  });

  test("driver click markers and chromedriver globals fail", () => {
    for (const [au, id] of [
      [1, "driver_flash"],
      [2, "chromedriver_globals"],
    ]) {
      const S = human();
      S.host.au = au;
      const r = detectAutomation(S);
      expect(r.pass).toBe(false);
      expect(r.blockedBy).toEqual([id]);
    }
  });

  test("a clean or missing driver bitmask passes", () => {
    for (const au of [0, undefined, "1", null]) {
      const S = human();
      S.host.au = au;
      expect(detectAutomation(S).pass).toBe(true);
    }
  });

  test("a worker reporting another webgl renderer is a mismatch", () => {
    const S = human();
    S.mainNav = nav({ gl: "Intel Iris OpenGL Engine" });
    S.workerNav = nav({ brands: null, gl: "ANGLE (Apple, M3)" });
    expect(detectAutomation(S).blockedBy).toContain("worker_mismatch");
  });
});

describe("malformed probe values", () => {
  const evil = { toString: 1 };
  const cases = {
    "host brands": (d) => {
      d.hp = { nav: { brands: evil } };
    },
    "main brands": (d) => {
      d.p.mainNav.brands = evil;
    },
    webdriver: (d) => {
      d.p.webdriver = evil;
    },
    ua: (d) => {
      d.p.ua = evil;
    },
    "uaData brand": (d) => {
      d.p.uaData.brands[0] = evil;
    },
    "first language": (d) => {
      d.p.langs = [evil, true];
    },
  };

  for (const [name, mutate] of Object.entries(cases)) {
    for (const block of [false, true]) {
      test(`${name} fails without throwing (block ${block})`, async () => {
        const { challenge, meta } = await issue({
          instrumentation: { blockAutomatedBrowsers: block },
        });
        const S = chromeHuman();
        const d = { p: S };
        mutate(d);
        const r = await validateChallenge(TEST_SECRET, {
          token: challenge.token,
          solutions: await solveChallengeFromPublic(challenge),
          instr: boundPayload(meta, d),
        });
        expect(r.success).toBe(false);
        expect(r.reason).toBe("failed_challenge");
        expect(() => detectAutomation({ ...S, host: d.hp })).not.toThrow();
      });
    }
  }

  test("a throw inside verification is a failure", () => {
    const meta = { id: "x", vars: [] };
    const payload = { i: "x", state: {} };
    Object.defineProperty(meta, "binding", {
      get() {
        throw new Error("boom");
      },
    });
    expect(verifyInstrumentationResult(meta, payload)).toEqual({
      valid: false,
      reason: "failed_challenge",
    });
  });
});

describe("software_renderer", () => {
  test("SwiftShader WebGL is a risk flag, not a block", () => {
    const S = chromeHuman();
    S.mainNav = {
      ...(S.mainNav ?? {}),
      gl: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)",
    };
    const r = detectAutomation(S);
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toContain("software_renderer");
  });

  test("a hardware renderer is clean", () => {
    const S = chromeHuman();
    S.mainNav = {
      ...(S.mainNav ?? {}),
      gl: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
    };
    expect(detectAutomation(S).riskFlags).not.toContain("software_renderer");
  });
});

describe("fingerprint consistency checks", () => {
  const real = () => ({
    ...chromeHuman(),
    hev: {
      pv: "27.2.0",
      ar: "arm",
      fv: "151.0.0.0",
      bi: "64",
      fl: "Google Chrome,Chromium",
    },
    cv: [1, 2486],
    na: 127,
    ig: [],
    sd: [],
    no: [],
    glsh: {
      r: "ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)",
      t: "metal",
    },
    gpu: { v: "apple", a: "metal-3", f: false, n: false },
    voices: [180, 12],
    fm: 1156.99,
    fontWidths: [
      1200.87, 1156.99, 1083.7, 1200.87, 1156.96, 1080.18, 1156.99, 1244.6,
      1198.23, 1156.99, 1156.99, 1156.99, 1203.86, 1156.99, 1156.99, 1156.99,
      1156.99,
    ],
    host: { nav: {}, ha: ["lang", "class"] },
  });
  const failed = (S) =>
    detectAutomation(S)
      .checks.filter((c) => !c.passed)
      .map((c) => c.id);

  test("a real Chrome on Apple Silicon passes all of them", () => {
    const r = detectAutomation(real());
    expect(r.pass).toBe(true);
    expect(failed(real())).toEqual([]);
  });

  test("canvas noise flags without blocking", () => {
    const S = { ...real(), cv: [0, 2486] };
    const r = detectAutomation(S);
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toContain("canvas_noise");
  });

  test("x86 client hints on an ARM CPU block", () => {
    const S = real();
    S.hev = { ...S.hev, ar: "x86" };
    expect(detectAutomation(S).blockedBy).toContain("arch_mismatch");
  });

  test("Android in desktop mode passes with x86 client hints", () => {
    const S = real();
    S.hev = { ...S.hev, ar: "x86" };
    S.mainNav = { ...S.mainNav, platform: "Linux armv81" };
    expect(failed(S)).not.toContain("arch_mismatch");
  });

  test("x86 client hints on ARM still block on a desktop platform", () => {
    const S = real();
    S.hev = { ...S.hev, ar: "x86" };
    S.mainNav = { ...S.mainNav, platform: "Win32" };
    expect(detectAutomation(S).blockedBy).toContain("arch_mismatch");
  });

  test("x86 client hints on an x86 CPU pass", () => {
    const S = { ...real(), na: 255 };
    S.hev = { ...S.hev, ar: "x86" };
    expect(failed(S)).not.toContain("arch_mismatch");
  });

  test("init script globals flag", () => {
    const S = { ...real(), ig: ["__pwInitScripts"] };
    expect(detectAutomation(S).riskFlags).toContain("injected_globals");
  });

  test("forged isTrusted blocks, redefined descriptors flag", () => {
    const S = { ...real(), sd: ["isTrusted", "screen", "toStringProxy"] };
    const r = detectAutomation(S);
    expect(r.blockedBy).toContain("event_trust_forged");
    expect(r.riskFlags).toContain("stealth_descriptors");
  });

  test("navigator properties added back flag", () => {
    const S = { ...real(), no: ["languages"] };
    expect(detectAutomation(S).riskFlags).toContain("navigator_order");
  });

  test("privacy extensions that add their own navigator properties pass", () => {
    const S = {
      ...real(),
      sd: [
        "navigator.globalPrivacyControl",
        "navigator.doNotTrack",
        "navigator.credentials",
        "navigator.duckduckgo",
      ],
    };
    expect(detectAutomation(S).riskFlags).not.toContain("stealth_descriptors");
  });

  test("redefined identity properties flag by name", () => {
    const S = {
      ...real(),
      sd: [
        "navigator.globalPrivacyControl",
        "navigator.webdriver",
        "screen.width",
      ],
    };
    const r = detectAutomation(S);
    expect(r.riskFlags).toContain("stealth_descriptors");
    expect(r.checks.find((c) => c.id === "stealth_descriptors").detail).toBe(
      "redefined: navigator.webdriver, screen.width",
    );
  });

  test("a Direct3D renderer compiling Metal shaders flags", () => {
    const S = real();
    S.glsh = {
      r: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
      t: "metal",
    };
    const r = detectAutomation(S);
    expect(r.riskFlags).toContain("shader_mismatch");
    expect(r.blockedBy ?? []).not.toContain("shader_mismatch");
  });

  test("a Metal renderer compiling GLSL flags", () => {
    const S = real();
    S.glsh = { ...S.glsh, t: "glsl" };
    expect(detectAutomation(S).riskFlags).toContain("shader_mismatch");
  });

  test("Firefox on Apple Silicon passes with its sanitized Metal renderer", () => {
    const S = firefoxHuman();
    S.glsh = {
      r: "ANGLE (Apple, ANGLE Metal Renderer: Apple M1), or similar",
      t: "glsl",
    };
    const r = detectAutomation(S);
    expect(r.riskFlags).not.toContain("shader_mismatch");
    expect(r.pass).toBe(true);
  });

  test("Direct3D compiling GLSL passes, as Chrome 157 on Windows does", () => {
    const S = real();
    S.glsh = {
      r: "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A78B) Direct3D11 vs_5_0 ps_5_0, D3D11)",
      t: "glsl",
    };
    expect(detectAutomation(S).riskFlags).not.toContain("shader_mismatch");
  });

  test("WebGL and WebGPU vendors disagreeing flags", () => {
    const S = { ...real(), gpu: { v: "nvidia", a: "", f: false, n: false } };
    expect(detectAutomation(S).riskFlags).toContain("webgpu_mismatch");
  });

  test("a WebGPU fallback adapter counts as a software renderer", () => {
    const S = { ...real(), gpu: { v: "apple", a: "", f: true, n: false } };
    expect(detectAutomation(S).riskFlags).toContain("software_renderer");
  });

  test("Google Chrome with no Google voices flags", () => {
    const S = { ...real(), voices: [40, 0] };
    expect(detectAutomation(S).riskFlags).toContain("voices_missing");
  });

  test("Chromium without Google voices is fine", () => {
    const S = { ...real(), voices: [180, 0] };
    S.uaData = { mobile: false, brands: ["Chromium/151", "Not.A/Brand/99"] };
    expect(failed(S)).not.toContain("voices_missing");
  });

  test("claiming Windows without Segoe UI flags", () => {
    const S = real();
    S.ua = S.ua.replace(
      "Macintosh; Intel Mac OS X 10_15_7",
      "Windows NT 10.0; Win64; x64",
    );
    expect(detectAutomation(S).riskFlags).toContain("os_fonts_mismatch");
  });

  test("automation attributes on the root element flag", () => {
    const S = real();
    S.host = { nav: {}, ha: ["lang", "data-playwright-id"] };
    expect(detectAutomation(S).riskFlags).toContain("html_automation_attr");
  });
});

describe("detectAutomation browser signal checks", () => {
  const withSignals = (over) => {
    const S = chromeHuman();
    S.sg = { ...S.sg, ...over };
    return detectAutomation(S);
  };

  test("a Node process, iframe webdriver, constant Math.random or automation framework blocks", () => {
    for (const [over, id] of [
      [{ nodeProcess: ok(true) }, "node_process"],
      [{ frameWebdriver: ok(true) }, "frame_webdriver"],
      [{ mathRandom: ok([5, 5, 5, 5, 5, 5]) }, "math_random_fixed"],
      [{ automationMarkers: ok(["selenium"]) }, "framework_globals"],
    ])
      expect(withSignals(over).blockedBy).toEqual([id]);
    expect(withSignals({ nodeProcess: ok(false) }).pass).toBe(true);
    const r = withSignals({ automationMarkers: ok(["selenium"]) });
    expect(r.checks.find((c) => c.id === "framework_globals").detail).toBe(
      "found: selenium",
    );
  });

  test("embedded browsers, stripped APIs and known bad globals are risk flags only", () => {
    for (const [over, id] of [
      [{ automationMarkers: ok(["cefsharp"]) }, "embedded_browser"],
      [{ strippedBrowser: ok(true) }, "stripped_browser"],
      [{ attackGlobals: ok(["beef_init"]) }, "attack_tool_globals"],
    ]) {
      const r = withSignals(over);
      expect(r.pass).toBe(true);
      expect(r.riskFlags).toEqual([id]);
    }
  });

  test("unknown names in the attack globals list raise nothing", () => {
    const r = withSignals({ attackGlobals: ok(["chrome", "loadTimes"]) });
    expect(r.riskFlags).toEqual([]);
  });

  test("tampering reasons are risk flags", () => {
    const cases = [
      [{ languagesWritable: ok(true) }, "navigator_patched"],
      [{ getterToStringTrap: ok(true) }, "navigator_patched"],
      [
        { navigatorMethodNames: ok([["javaEnabled", "patched"]]) },
        "navigator_patched",
      ],
      [{ userAgent: ok("Mozilla/5.0 spoofed") }, "user_agent_changed"],
      [{ pluginPrototypes: ok(false) }, "plugin_prototypes_forged"],
      [{ mimeTypePrototypes: ok(false) }, "plugin_prototypes_forged"],
      [
        { navigatorMethodNames: { e: "TypeError: boom" } },
        "signal_check_threw",
      ],
    ];
    for (const [over, id] of cases) {
      const r = withSignals(over);
      expect(r.pass).toBe(true);
      expect(r.riskFlags).toEqual([id]);
    }
  });

  test("a missing or malformed signal result blocks", () => {
    for (const sg of [undefined, null, {}, [], "x", new Map()]) {
      const S = chromeHuman();
      S.sg = sg;
      const r = detectAutomation(S);
      expect(r.blockedBy).toEqual(["signals_missing"]);
      expect(r.riskFlags).toEqual([]);
    }
  });

  test("skip markers on required signals block", () => {
    for (const over of [
      { mathRandom: { s: -1, v: null } },
      { mathRandom: { s: -3, v: null } },
      { mathRandom: { e: "Error: boom" } },
      { automationMarkers: { s: -1, v: null } },
      { automationMarkers: { e: "Error: boom" } },
      { nodeProcess: { s: -3, v: null } },
      { nodeProcess: { e: "Error: boom" } },
      { nodeProcess: undefined },
      { frameWebdriver: { s: -3, v: null } },
      { frameWebdriver: { e: "Error: boom" } },
      { frameWebdriver: [] },
      { frameWebdriver: "ok" },
    ]) {
      const r = withSignals(over);
      expect(r.blockedBy).toEqual(["signals_missing"]);
      expect(
        r.checks.find((c) => c.id === "signals_missing").detail,
      ).toStartWith("missing: ");
    }
  });

  test("absent APIs on nodeProcess and frameWebdriver pass", () => {
    const r = withSignals({
      nodeProcess: { s: -1, v: null },
      frameWebdriver: { s: -1, v: null },
    });
    expect(r.pass).toBe(true);
    expect(r.riskFlags).toEqual([]);
  });

  test("hostile signal entries do not throw", () => {
    const S = chromeHuman();
    S.sg = { ...S.sg, navigatorMethodNames: 5, vendorGlobals: "x" };
    expect(() => detectAutomation(S)).not.toThrow();
    S.sg = Object.assign(Object.create(null), cleanSignals(), {
      eventIsTrusted: null,
    });
    expect(detectAutomation(S).pass).toBe(true);
  });
});

describe("detectAutomation platform and build checks", () => {
  const base = () => ({
    ...chromeHuman(),
    host: {
      nav: { ...nav(), webdriver: false },
      doc: false,
      cdp: false,
      ec: [3, 1, 12],
      dm: false,
    },
    urlq: "q:/",
    sm: 1,
    mct: false,
    nl: 0,
    mc: [1, 1],
    kbd: ["q", "z"],
    bhn: [0, 0, 0, 0, 40, 10, 3, 0, 0, 0, 0],
    bha: { k: 0, tr: 1 },
  });
  const flags = (S) => detectAutomation(S).riskFlags;
  const win = (S) => {
    S.ua = S.ua.replace(
      "Macintosh; Intel Mac OS X 10_15_7",
      "Windows NT 10.0; Win64; x64",
    );
    return S;
  };

  test("the clean fixture raises none of the new flags", () => {
    const r = detectAutomation(base());
    expect(r.pass).toBe(true);
    for (const id of [
      "os_platform_mismatch",
      "chrome_build_mismatch",
      "screen_override",
      "keyboard_language_mismatch",
      "event_counts_mismatch",
      "webmcp_testing",
      "desktop_app",
    ])
      expect(r.riskFlags).not.toContain(id);
  });

  test("new checks never gate", () => {
    const S = win(base());
    Object.assign(S, { nl: 0, sm: 0, mct: true, urlq: "q:/" });
    S.host.app = "electron";
    expect(detectAutomation(S).pass).toBe(true);
  });

  test("Windows with LF native line endings flags", () => {
    expect(flags(win(base()))).toContain("os_platform_mismatch");
    expect(flags({ ...win(base()), nl: 1, urlq: "file:///Q:/" })).not.toContain(
      "os_platform_mismatch",
    );
  });

  test("macOS with CRLF native line endings flags", () => {
    expect(flags({ ...base(), nl: 1 })).toContain("os_platform_mismatch");
  });

  test("macOS Chromium resolving drive letters like Windows flags", () => {
    expect(flags({ ...base(), urlq: "file:///Q:/" })).toContain(
      "os_platform_mismatch",
    );
  });

  test("missing platform fields count as not measured", () => {
    const S = base();
    delete S.nl;
    delete S.urlq;
    const c = detectAutomation(S).checks.find(
      (x) => x.id === "os_platform_mismatch",
    );
    expect(c.passed).toBe(true);
    expect(c.detail).toBe("not measured");
  });

  test("Google Chrome without H.264 flags", () => {
    expect(flags({ ...base(), mc: [0, 1] })).toContain("chrome_build_mismatch");
  });

  test("plain Chromium without H.264 is fine", () => {
    const S = { ...base(), mc: [0, 0] };
    S.uaData = { mobile: false, brands: ["Chromium/151", "Not.A/Brand/99"] };
    S.mainNav = nav({ brands: "Chromium/151,Not.A/Brand/99" });
    S.host.nav.brands = "Chromium/151,Not.A/Brand/99";
    expect(flags(S)).not.toContain("chrome_build_mismatch");
  });

  test("CSS device size disagreeing with screen flags", () => {
    expect(flags({ ...base(), sm: 0 })).toContain("screen_override");
  });

  test("Brave's screen farbling does not count as an override", () => {
    const S = { ...base(), sm: 0 };
    S.mainNav = nav({ brave: true });
    expect(flags(S)).not.toContain("screen_override");
  });

  test("German languages with a QWERTY keyboard flag", () => {
    const S = base();
    S.mainNav = nav({ languages: "de-DE,de" });
    expect(flags(S)).toContain("keyboard_language_mismatch");
    expect(flags({ ...S, kbd: ["q", "y"] })).not.toContain(
      "keyboard_language_mismatch",
    );
  });

  test("French with AZERTY is fine, English QWERTY is fine", () => {
    const S = base();
    S.mainNav = nav({ languages: "fr-FR,fr" });
    expect(flags({ ...S, kbd: ["a", "w"] })).not.toContain(
      "keyboard_language_mismatch",
    );
    expect(flags(base())).not.toContain("keyboard_language_mismatch");
  });

  test("a trace with more trusted presses than the browser counted flags", () => {
    const S = base();
    S.host.ec = [0, 0, 0];
    expect(flags(S)).toContain("event_counts_mismatch");
  });

  test("a trusted click activation with no counted click flags", () => {
    const S = { ...base(), bhn: [0, 0, 0, 0, 40, 0, 0, 0, 0, 0, 0] };
    S.host.ec = [1, 0, 0];
    expect(flags(S)).toContain("event_counts_mismatch");
  });

  test("browsers without eventCounts are not measured", () => {
    const S = base();
    delete S.host.ec;
    expect(flags(S)).not.toContain("event_counts_mismatch");
  });

  test("navigator.modelContextTesting flags", () => {
    expect(flags({ ...base(), mct: true })).toContain("webmcp_testing");
  });

  test("Tauri and Electron raise desktop_app", () => {
    const S = base();
    S.host.app = "tauri";
    expect(flags(S)).toContain("desktop_app");
    S.host.app = "electron";
    expect(flags(S)).toContain("desktop_app");
  });

  test("an installed app window skips the viewport checks", () => {
    const S = { ...base(), innerWH: [1920, 1080], outerWH: [1920, 1110] };
    const before = detectAutomation(S);
    expect([...before.blockedBy, ...before.riskFlags]).toContain(
      "viewport_override",
    );
    S.host.dm = true;
    const r = detectAutomation(S);
    expect(r.blockedBy).not.toContain("viewport_override");
    expect(r.riskFlags).not.toContain("viewport_override");
  });

  test("offscreen canvas noise in a worker flags", () => {
    const S = base();
    S.workerNav = { ...S.workerNav, cn: 0 };
    expect(flags(S)).toContain("canvas_noise");
  });
});

describe("render output and pointer geometry", () => {
  const fails = (S) => {
    const r = detectAutomation(S);
    return [...r.blockedBy, ...r.riskFlags];
  };

  test("software pixels under a hardware renderer block", () => {
    const S = chromeHuman();
    S.mainNav = nav({
      gl: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    });
    S.gp = [-957424081, 1];
    expect(detectAutomation(S).blockedBy).toContain("webgl_render_mismatch");
  });

  test("software pixels under a software renderer pass", () => {
    const S = chromeHuman();
    S.mainNav = nav({
      gl: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)",
    });
    S.gp = [-957424081, 1];
    expect(fails(S)).not.toContain("webgl_render_mismatch");
  });

  test("unstable webgl readback flags canvas noise", () => {
    const S = chromeHuman();
    S.gp = [12345, 0];
    expect(detectAutomation(S).riskFlags).toContain("canvas_noise");
  });

  test("gecko content left of its own window blocks", () => {
    const S = firefoxHuman();
    S.mz = [4, 89, 340, 35];
    expect(detectAutomation(S).blockedBy).toContain("gecko_window_geometry");
    S.mz = [340, 120, 340, 35];
    expect(fails(S)).not.toContain("gecko_window_geometry");
  });

  test("gecko window positions wrapped by the duckduckgo extension pass", () => {
    for (const [width, height, mz] of [
      [2304, 1296, [0, 125, 2297, 1289]],
      [1920, 1080, [0, 126, 0, 1072]],
      [2560, 1440, [385, 130, 2553, 1433]],
      [1470, 956, [27, 143, 1456, 58]],
      [2560, 1440, [1, 142, 2553, 0]],
    ]) {
      const S = firefoxHuman();
      S.screen = { ...S.screen, width, height };
      S.mz = mz;
      expect(fails(S)).not.toContain("gecko_window_geometry");
    }
  });

  test("gecko windows that fit on the screen can't claim a wrapped position", () => {
    for (const [width, height, mz] of [
      [1366, 768, [4, 89, 66, 32]],
      [1920, 1080, [4, 89, 640, 180]],
      [1920, 1080, [4, 89, 1100, 35]],
      [1920, 1080, [4, 89, 4, 600]],
      [1920, 1080, [-900, 89, 1912, 35]],
      [0, 0, [4, 89, 340, 35]],
    ]) {
      const S = firefoxHuman();
      S.screen = { ...S.screen, width, height };
      S.mz = mz;
      expect(detectAutomation(S).blockedBy).toContain("gecko_window_geometry");
    }
  });

  test("gecko with a zeroed inner screen position passes", () => {
    const S = firefoxHuman();
    S.mz = [0, 0, 340, 35];
    expect(fails(S)).not.toContain("gecko_window_geometry");
  });
});

describe("plugin, RequestInit and header consistency", () => {
  const fails = (S, opts) => {
    const r = detectAutomation(S, opts);
    return [...r.blockedBy, ...r.riskFlags];
  };
  const CHROME_READS = [
    "adAuctionHeaders",
    "attributionReporting",
    "?attributionReporting",
    "body",
    "browsingTopics",
    "cache",
    "credentials",
    "duplex",
    "headers",
    "integrity",
    "keepalive",
    "method",
    "mode",
    "priority",
    "privateToken",
    "redirect",
    "referrer",
    "referrerPolicy",
    "sharedStorageWritable",
    "signal",
    "targetAddressSpace",
  ];
  const GECKO_READS = [
    "body",
    "cache",
    "credentials",
    "headers",
    "integrity",
    "keepalive",
    "method",
    "mode",
    "priority",
    "redirect",
    "referrer",
    "referrerPolicy",
    "signal",
  ];
  const chromeHeaders = {
    "user-agent": chromeHuman().ua,
    "sec-ch-ua":
      '"Google Chrome";v="151", "Chromium";v="151", "Not.A/Brand";v="99"',
    "accept-language": "en-US,en;q=0.9",
  };

  test("Brave on iPhone passes with its added plugins and core count", () => {
    const S = {
      ...firefoxHuman(),
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1 Brave",
      productSub: "20030107",
      evalLen: 37,
      maxTouchPoints: 5,
      sd: ["navigator.brave", "navigator.hardwareConcurrency"],
    };
    S.mainNav = { ...S.mainNav, brave: true, platform: "iPhone" };
    S.sg.pluginIntegrity = ok(["wrap"]);
    const found = fails(S);
    expect(found).not.toContain("plugin_list_forged");
    expect(found).not.toContain("stealth_descriptors");

    const v8 = structuredClone(S);
    v8.evalLen = 33;
    expect(detectAutomation(v8).blockedBy).toContain("plugin_list_forged");
    expect(fails(v8)).toContain("stealth_descriptors");

    const other = structuredClone(S);
    other.sg.pluginIntegrity = ok(["wrap", "proto"]);
    expect(detectAutomation(other).blockedBy).toContain("plugin_list_forged");
  });

  test("Brave on Android passes with its randomized plugin list", () => {
    const S = chromeHuman();
    S.ua =
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36";
    S.uaData = { mobile: true, brands: ["Brave/139", "Chromium/139"] };
    S.mainNav = nav({ ua: S.ua, brave: true });
    S.sg.pluginIntegrity = ok(["back_ref"]);
    expect(fails(S)).not.toContain("plugin_list_forged");
    S.sg.pluginIntegrity = ok(["clone"]);
    expect(detectAutomation(S).blockedBy).toContain("plugin_list_forged");
    S.sg.pluginIntegrity = ok(["back_ref"]);
    S.mainNav = nav({ ua: S.ua });
    expect(detectAutomation(S).blockedBy).toContain("plugin_list_forged");
  });

  test("a desktop app with its own user agent passes the engine check", () => {
    const S = chromeHuman();
    S.sg.requestInitReads = ok(CHROME_READS);
    S.ua = "VoKino Desktop App";
    expect(fails(S)).not.toContain("request_init_engine");
    S.ua = firefoxHuman().ua;
    expect(detectAutomation(S).blockedBy).toContain("request_init_engine");
  });

  test("forged plugin list blocks", () => {
    const S = chromeHuman();
    S.sg.pluginIntegrity = ok(["wrap"]);
    expect(detectAutomation(S).blockedBy).toContain("plugin_list_forged");
    S.sg.pluginIntegrity = ok([]);
    expect(fails(S)).not.toContain("plugin_list_forged");
  });

  test("native RequestInit reads pass on both engines", () => {
    const c = chromeHuman();
    c.sg.requestInitReads = ok(CHROME_READS);
    expect(fails(c)).not.toEqual(
      expect.arrayContaining(["request_init_order"]),
    );
    const f = firefoxHuman();
    f.sg.requestInitReads = ok(GECKO_READS);
    const ff = fails(f);
    expect(ff).not.toContain("request_init_order");
    expect(ff).not.toContain("request_init_engine");
  });

  test("out of order reads flag a JS reimplementation", () => {
    const S = chromeHuman();
    S.sg.requestInitReads = ok(["method", "headers", "body", "duplex"]);
    expect(detectAutomation(S).riskFlags).toContain("request_init_order");
  });

  test("Blink members under a Firefox user agent block", () => {
    const S = firefoxHuman();
    S.sg.requestInitReads = ok(CHROME_READS);
    expect(detectAutomation(S).blockedBy).toContain("request_init_engine");
  });

  test("Safari with local network access turned on passes", () => {
    const S = firefoxHuman();
    S.ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.3 Mobile/15E148 Safari/604.1";
    S.sg.requestInitReads = ok([
      ...GECKO_READS,
      "targetAddressSpace",
      "window",
    ]);
    const found = fails(S);
    expect(found).not.toContain("request_init_engine");
    expect(found).not.toContain("request_init_order");
  });

  test("Chrome user agent without duplex flags", () => {
    const S = chromeHuman();
    S.sg.requestInitReads = ok(GECKO_READS);
    expect(detectAutomation(S).riskFlags).toContain("request_init_not_blink");
  });

  test("matching request headers pass", () => {
    const S = chromeHuman();
    const f = fails(S, { headers: chromeHeaders });
    expect(f).not.toContain("ua_header_mismatch");
    expect(f).not.toContain("brands_header_mismatch");
    expect(f).not.toContain("language_header_mismatch");
  });

  test("headers that disagree with JS flag", () => {
    const S = chromeHuman();
    const f = fails(S, {
      headers: new Headers({
        "user-agent": "python-requests/2.32",
        "sec-ch-ua": '"Chromium";v="140", "Not.A/Brand";v="99"',
        "accept-language": "de-DE,de;q=0.9",
      }),
    });
    expect(f).toContain("ua_header_mismatch");
    expect(f).toContain("brands_header_mismatch");
    expect(f).toContain("language_header_mismatch");
  });

  test("missing headers are not flagged", () => {
    const f = fails(chromeHuman(), { headers: {} });
    expect(f).not.toContain("ua_header_mismatch");
    expect(f).not.toContain("brands_header_mismatch");
  });
});
