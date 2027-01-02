import { evaluateCssProgram, makeCssProgram } from "./cssvm.js";
import { checkDrawing } from "./drawing.js";

const MOBILE_UA =
  /Android|iPhone|iPad|iPod|IEMobile|BlackBerry|Mobile Safari|; Mobile|Silk|Kindle|Tizen|Opera Mini/i;

const MAX_FONT_WIDTHS = 64;
const IDENTITY_PROPERTIES = new Set(
  "navigator.appCodeName navigator.appName navigator.appVersion navigator.buildID navigator.deviceMemory navigator.hardwareConcurrency navigator.language navigator.languages navigator.maxTouchPoints navigator.mimeTypes navigator.oscpu navigator.pdfViewerEnabled navigator.permissions navigator.platform navigator.plugins navigator.product navigator.productSub navigator.userAgent navigator.userAgentData navigator.vendor navigator.vendorSub navigator.webdriver screen.availHeight screen.availLeft screen.availTop screen.availWidth screen.colorDepth screen.height screen.orientation screen.pixelDepth screen.width".split(
    " ",
  ),
);
const MAX_TAMPER_KEYS = 8;
const MAX_TAMPER_KEY_LENGTH = 32;
const MAX_DETAIL_FIELDS = 6;
const OUTER_HEIGHT_SLACK = 20;
const BRAVE_SCREENS = new Set([
  "1280x800",
  "1366x768",
  "1440x900",
  "1680x1050",
  "1920x1080",
  "2560x1440",
  "3840x2160",
]);

const SOFTWARE_GL_HASHES = new Set([-957424081]);
const SOFT_GL =
  /SwiftShader|llvmpipe|softpipe|Mesa OffScreen|Microsoft Basic Render/i;
const OFFSET_SLACK = 3;
const MAX_CHROME_LEFT = 500;
const MAX_CHROME_TOP = 300;
const BLINK_INIT_MEMBERS = new Set([
  "adAuctionHeaders",
  "attributionReporting",
  "browsingTopics",
  "privateToken",
  "sharedStorageWritable",
]);

const SIGNAL_AUTOMATION = new Set([
  "headless_chrome",
  "nightmarejs",
  "phantomjs",
  "selenium",
  "webdriver",
]);
const SIGNAL_BAD_GLOBALS = new Set(["beef", "BeefJS", "beef_init", "CoinHive"]);
const SIGNAL_ALWAYS_OK = new Set(["mathRandom", "automationMarkers"]);
const SIGNAL_REQUIRED = [
  "mathRandom",
  "nodeProcess",
  "automationMarkers",
  "frameWebdriver",
];
const SIGNAL_INTEGRITY = [
  "vendorGlobals",
  "pluginPrototypes",
  "pluginIntegrity",
  "requestInitReads",
  "mimeTypePrototypes",
  "navigatorMethodNames",
  "createElementOverride",
  "instanceOverrides",
  "eventIsTrusted",
];

const SIGNALS_READ = [
  ...SIGNAL_INTEGRITY,
  "attackGlobals",
  "strippedBrowser",
  "languagesWritable",
  "getterToStringTrap",
  "userAgent",
];
const SIGNALS_ALWAYS_MEASURED = new Set([
  "pluginIntegrity",
  "requestInitReads",
]);
const WORKER_FIELDS = ["ua", "platform", "languages", "tz", "hc"];
const MANY_MISSING = 5;

const CANVAS_READS = new Set(["toDataURL", "getImageData"]);
const TEXT_SIZES = new Set(["offsetWidth", "offsetHeight"]);

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const isPlainObject = (x) =>
  !!x &&
  typeof x === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(x));

const PROBE_FIELD_TYPES = {
  ua: "string",
  productSub: "string",
  oscpu: "string",
  uaDataPresent: "boolean",
  uaData: "nullableObject",
  plugins: "object",
  engine: "object",
  screen: "object",
  outerWH: "array",
  isExtended: "nullableBoolean",
  fontWidths: "array",
  maxTouchPoints: "number",
  mainNav: "object",
  tamper: "nullableObject",
};

const typeOk = (value, kind) => {
  if (kind === "string") return typeof value === "string";
  if (kind === "boolean") return typeof value === "boolean";
  if (kind === "number") return isNum(value);
  if (kind === "object") return isPlainObject(value);
  if (kind === "array") return Array.isArray(value);
  if (kind === "nullableObject") return value === null || isPlainObject(value);
  if (kind === "nullableBoolean")
    return value === null || typeof value === "boolean";
  return false;
};

const isBit = (x) => x === 0 || x === 1;
const isBoolean = (x) => typeof x === "boolean";

const ANSWER_TYPES = {
  evalLen: isNum,
  tzo: isNum,
  fm: isNum,
  na: (x) => x === 127 || x === 255,
  urlq: (x) => typeof x === "string",
  langs: Array.isArray,
  activeText: Array.isArray,
  lies: Array.isArray,
  sd: Array.isArray,
  no: Array.isArray,
  stealth: isPlainObject,
  mct: isBoolean,
  ld: isBoolean,
};

const predatesCssMod = (ua) => {
  if (/\b(?:Goanna|SeaMonkey)\//.test(ua)) return true;
  const older = (pattern, major, minor = 0) => {
    const m = pattern.exec(ua);
    if (!m) return null;
    return Number(m[1]) < major || (+m[1] === major && +(m[2] ?? 0) < minor);
  };
  return (
    older(/\bChrome\/(\d+)/, 125) ??
    older(/\b(?:iPhone|iPad|iPod)\b.*? OS (\d+)_(\d+)/, 15, 4) ??
    older(/\bFirefox\/(\d+)/, 118) ??
    older(/\bVersion\/(\d+)\.(\d+)/, 15, 4) ??
    /\bMacintosh\b.*\bAppleWebKit\//.test(ua)
  );
};

function missingAnswers(S, predates) {
  const missing = Object.keys(ANSWER_TYPES).filter(
    (field) => !ANSWER_TYPES[field](S[field]),
  );
  if (!predates && !isBit(S.nl)) missing.push("nl");
  if (S.screen?.width > 0 && S.screen?.height > 0 && !isBit(S.sm))
    missing.push("sm");
  if (S.engine?.hasMozInnerScreenX === true && !isBoolean(S.juggler))
    missing.push("juggler");
  for (const name of SIGNALS_READ) {
    const e = isPlainObject(S.sg) ? S.sg[name] : null;
    const answered =
      typeof e?.e === "string" ||
      (SIGNALS_ALWAYS_MEASURED.has(name) ? e?.s === 0 : isNum(e?.s));
    if (!answered) missing.push(`sg.${name}`);
  }
  if (isPlainObject(S.workerNav)) {
    for (const field of WORKER_FIELDS) {
      if (S.mainNav?.[field] != null && S.workerNav[field] == null)
        missing.push(`workerNav.${field}`);
    }
  }
  return missing;
}

const optionalMissing = (S, chromium, mobile) =>
  [
    ["worker", !isPlainObject(S.workerNav)],
    ["WebGL", !Array.isArray(S.gp)],
    ["canvas", !Array.isArray(S.cv)],
    ["audio", !Array.isArray(S.au)],
    ["video codecs", !isNum(S.mc?.[0])],
    ["client hints", S.uaDataPresent === true && !isPlainObject(S.hev)],
    ["media constraints", chromium && !mobile && !Array.isArray(S.lc)],
    ["keyboard", chromium && !mobile && !Array.isArray(S.kbd)],
  ]
    .filter(([, gone]) => gone)
    .map(([name]) => name);

const SCRAMBLED_GL = /^[A-Za-z0-9\0]{10}$/;

export function isUlaa(S) {
  const mn = isPlainObject(S?.mainNav) ? S.mainNav : null;
  const worker = isPlainObject(S?.workerNav) ? S.workerNav : null;
  if (mn?.ulaa !== true || typeof mn.brands !== "string") return false;
  const names = mn.brands.split(",").map((b) => b.replace(/\/[^/]*$/, ""));
  return (
    names.length === 2 &&
    names.includes("Chromium") &&
    names.some((name) => /^Not[^A-Za-z0-9]A[^A-Za-z0-9]Brand$/.test(name)) &&
    [mn.gl, worker?.gl].every(
      (gl) => typeof gl === "string" && SCRAMBLED_GL.test(gl),
    )
  );
}

export function isMobileVector(S) {
  if (S?.uaData?.mobile === true) return true;
  return MOBILE_UA.test(typeof S?.ua === "string" ? S.ua : "");
}

export function probeCompleteness(S, fontStackCount) {
  if (!isPlainObject(S)) return ["probe"];
  const bad = [];
  for (const field of Object.keys(PROBE_FIELD_TYPES)) {
    if (!typeOk(S[field], PROBE_FIELD_TYPES[field])) bad.push(field);
  }
  if (
    Array.isArray(S.fontWidths) &&
    isNum(fontStackCount) &&
    S.fontWidths.length !== fontStackCount
  ) {
    bad.push("fontWidths.length");
  }
  return bad;
}

export function geometryStats(fontWidths) {
  const w = (Array.isArray(fontWidths) ? fontWidths : [])
    .slice(0, MAX_FONT_WIDTHS)
    .filter(isNum);
  if (w.length < 6) return null;
  let count = 0;
  let blank = 0;
  const distinct = new Set();
  for (const x of w) {
    if (x <= 0) blank++;
    if (Math.trunc(x) === x) {
      count++;
      distinct.add(x);
    }
  }
  return { count, blank, distinct: distinct.size, n: w.length };
}

export function detectAutomation(S, opts = {}) {
  if (!S || typeof S !== "object") {
    return {
      pass: false,
      checks: [],
      blockedBy: ["probe_missing"],
      riskFlags: [],
    };
  }

  const ua = typeof S.ua === "string" ? S.ua : "";
  const checks = [];
  const add = (id, passed, detail, gating = true) =>
    checks.push({ id, passed: passed !== false, detail, gating });

  const incomplete = probeCompleteness(S, opts.fontStackCount);
  add(
    "probe_incomplete",
    incomplete.length === 0,
    incomplete.length
      ? `missing or malformed: ${incomplete.slice(0, MAX_DETAIL_FIELDS).join(", ")}`
      : "all fields present",
  );

  const gecko =
    S.engine?.hasMozInnerScreenX === true ||
    (S.productSub === "20100101" && S.uaDataPresent === false) ||
    (typeof S.oscpu === "string" && S.oscpu !== "__undefined");
  const chromium = S.uaDataPresent === true || S.engine?.hasChrome === true;
  const mobile = isMobileVector(S);
  const iosBrave =
    !chromium &&
    S.evalLen === 37 &&
    S.productSub === "20030107" &&
    S.mainNav?.brave === true &&
    S.maxTouchPoints > 1 &&
    /^(iPhone|iPad|iPod|MacIntel)/.test(S.mainNav?.platform ?? "");
  const androidBrave =
    chromium && S.mainNav?.brave === true && mobile && /\bAndroid\b/.test(ua);

  const geo = geometryStats(S.fontWidths);
  const dpr = isNum(S.screen?.dpr) ? S.screen.dpr : null;
  const hintedText =
    dpr !== null &&
    !mobile &&
    ((/\bCrOS\b/.test(ua) && Math.round(dpr) === dpr) ||
      (/\bLinux\b/.test(ua) &&
        !/\bAndroid\b/.test(ua) &&
        (dpr <= 1 || (gecko && Math.round(dpr) === dpr))) ||
      (/Windows NT/.test(ua) && chromium && !gecko));
  const quantized =
    !!geo &&
    geo.count >= (gecko ? geo.n : 5) &&
    geo.distinct >= 3 &&
    !hintedText;
  add(
    "geometry_quantized",
    !quantized,
    geo
      ? `${geo.count}/${geo.n} whole-px, ${geo.distinct} distinct${hintedText ? ", hinted text expected" : ""}`
      : "not measured",
  );

  add(
    "geometry_unmeasured",
    !geo || geo.blank < geo.n,
    geo ? `${geo.blank}/${geo.n} widths are zero` : "not measured",
  );

  add(
    "webdriver_true",
    S.webdriver !== true,
    `webdriver=${typeof S.webdriver === "boolean" ? S.webdriver : typeof S.webdriver}`,
  );

  const stripped = chromium && S.webdriver === undefined;
  add(
    "webdriver_stripped",
    !stripped,
    chromium ? (stripped ? "removed" : "ok") : "not a chromium engine",
  );

  const contradiction =
    gecko && (isNum(S.deviceMemory) || S.uaDataPresent === true);
  add("gecko_contradiction", !contradiction, gecko ? "gecko engine" : "n/a");

  const sc = S.screen || {};
  const ow = Array.isArray(S.outerWH) ? S.outerWH : [];
  const iw = Array.isArray(S.innerWH) ? S.innerWH : [];
  const appWindow = isPlainObject(S.host) && S.host.dm === true;
  const braveScreen =
    S.mainNav?.brave === true && BRAVE_SCREENS.has(`${sc.width}x${sc.height}`);
  const singleMonitor = S.isExtended === false && !braveScreen;
  const outerTaller =
    isNum(ow[1]) && isNum(sc.height) && ow[1] > sc.height + OUTER_HEIGHT_SLACK;
  const desktopModePhone =
    /\bX11; Linux\b/.test(ua) &&
    isNum(S.maxTouchPoints) &&
    S.maxTouchPoints > 0 &&
    isNum(sc.width) &&
    isNum(sc.height) &&
    Math.min(sc.width, sc.height) < 600;
  const samsungScreen =
    /\bWindows NT\b.*\bSamsungBrowser\//.test(ua) &&
    S.uaData?.brands?.some?.((b) => /^Samsung Browser\//.test(b)) === true &&
    S.sm === 0 &&
    sc.width === 1440 &&
    sc.height === 900;
  const scaledLinux =
    /\bX11; Linux\b/.test(ua) &&
    dpr !== null &&
    dpr < Math.round(dpr) &&
    isNum(ow[0]) &&
    ow[0] === iw[0] &&
    ow[0] * dpr <= sc.width * Math.round(dpr) + OUTER_HEIGHT_SLACK &&
    ow[1] * dpr <= sc.height * Math.round(dpr) + OUTER_HEIGHT_SLACK;
  const exceeds =
    !mobile &&
    !desktopModePhone &&
    !samsungScreen &&
    !scaledLinux &&
    !appWindow &&
    outerTaller &&
    singleMonitor;
  add(
    "window_exceeds_screen",
    !exceeds,
    singleMonitor
      ? exceeds
        ? `outerHeight ${ow[1]} > screen.height ${sc.height}`
        : mobile
          ? "mobile browser"
          : "ok"
      : braveScreen
        ? "brave screen bucket"
        : "monitor layout unknown",
  );

  const viewportIsScreen =
    !mobile &&
    !braveScreen &&
    !appWindow &&
    isNum(iw[0]) &&
    isNum(iw[1]) &&
    iw[0] === sc.width &&
    iw[1] === sc.height &&
    isNum(ow[1]) &&
    ow[1] > iw[1];
  add(
    "viewport_override",
    !viewportIsScreen,
    viewportIsScreen
      ? `viewport ${iw[0]}x${iw[1]} == screen, window ${ow[1]} tall`
      : "ok",
  );

  const brands = Array.isArray(S.uaData?.brands)
    ? S.uaData.brands.filter((b) => typeof b === "string").join(" ")
    : "";
  const headless = /headlesschrome/i.test(brands) || /headlesschrome/i.test(ua);
  add(
    "headless_token",
    !headless,
    headless ? "HeadlessChrome present" : "absent",
  );

  const hev = isPlainObject(S.hev) ? S.hev : null;
  const blankHints =
    chromium &&
    !mobile &&
    S.uaDataPresent === true &&
    Array.isArray(S.uaData?.brands) &&
    S.uaData.brands.length === 0;
  add(
    "ua_hints_blank",
    !blankHints,
    blankHints ? "user agent overridden without client hints" : "ok",
    false,
  );

  const st = isPlainObject(S.stealth) ? S.stealth : {};
  add(
    "iframe_patched",
    st.iframe !== true,
    st.iframe === true ? "a detached iframe already has a window" : "ok",
  );
  add(
    "chrome_runtime_forged",
    st.runtime !== true,
    st.runtime === true ? "chrome.runtime.sendMessage is a script's" : "ok",
  );

  const juggler = gecko && S.juggler === true;
  add(
    "juggler_package",
    !juggler,
    gecko
      ? juggler
        ? "chrome://juggler registered"
        : "absent"
      : "not a gecko engine",
  );

  const chromeMissing =
    S.uaDataPresent === true &&
    !mobile &&
    S.maxTouchPoints === 0 &&
    S.engine?.hasChrome === false &&
    !/QtWebEngine|\bXWEB\/\d/i.test(ua);
  add(
    "chrome_object_missing",
    !chromeMissing,
    chromeMissing ? "chromium without window.chrome" : "ok",
  );

  const withoutDdg = (v) =>
    typeof v === "string"
      ? v
          .split(",")
          .filter((x) => !x.startsWith("DuckDuckGo/"))
          .join(",")
      : v;
  const mn = isPlainObject(S.mainNav) ? S.mainNav : null;
  const wn = isPlainObject(S.workerNav) ? S.workerNav : null;
  const ulaa = isUlaa(S);
  const t = isPlainObject(S.tamper) ? S.tamper : {};
  const lies = Array.isArray(S.lies)
    ? S.lies.filter((k) => typeof k === "string")
    : [];
  const tampered = [
    ...new Set([...Object.keys(t).filter((k) => t[k] === false), ...lies]),
  ].filter(
    (k) => !TEXT_SIZES.has(k) && (k !== "fnToString" || S.geoSpoof !== true),
  );
  const wrappedCores =
    (mn?.hc === 4 || mn?.hc === 8) &&
    t.hardwareConcurrency !== false &&
    lies.includes("hardwareConcurrency") &&
    tampered.every((k) => k === "hardwareConcurrency" || CANVAS_READS.has(k));
  const scrambledGl =
    typeof mn?.gl === "number" &&
    typeof wn?.gl === "string" &&
    !SOFT_GL.test(wn.gl);
  const mismatched = [];
  let maskedCores = wrappedCores;
  if (mn && wn) {
    const fields = ["ua", "platform", "brands"];
    if (S.geoSpoof !== true) fields.push("tz");
    if (mn.brave !== true) fields.push("languages");
    if (mn.brave !== true && !ulaa) fields.push("hc", "gl");
    const iosDesktop =
      mn.platform === "MacIntel" &&
      /^(iPad|iPhone|iPod)/.test(wn.platform ?? "") &&
      S.maxTouchPoints > 1;
    const geckoDesktopMode = (() => {
      if (!gecko) return false;
      const desk =
        /^Mozilla\/5\.0 \(X11; Linux x86_64; rv:(\d+)\.0\) Gecko\/20100101 Firefox\/(\d+)\.0$/.exec(
          mn.ua ?? "",
        );
      const droid =
        /^Mozilla\/5\.0 \(Android [\d.]+; (?:Mobile|Tablet|TV); rv:(\d+)\.0\) Gecko\/(\d+)\.0 Firefox\/(\d+)\.0$/.exec(
          wn.ua ?? "",
        );
      return (
        !!desk &&
        !!droid &&
        new Set([...desk.slice(1), ...droid.slice(1)]).size === 1
      );
    })();
    const noisedCores = (() => {
      if (!/\bChrome\//.test(ua)) return false;
      if (!Number.isInteger(mn.hc) || !Number.isInteger(wn.hc)) return false;
      const n = Math.min(16, Math.max(2, wn.hc)) & ~1;
      return (
        mn.hc === n || (n > 2 && mn.hc === n - 2) || (n > 4 && mn.hc === n - 4)
      );
    })();
    const vivoCores =
      /\bAndroid [\d.]+; (V\d{4}[A-Z]{0,2}|vivo \w+)\b/.test(ua) &&
      Number.isInteger(mn.hc) &&
      Number.isInteger(wn.hc) &&
      mn.hc <= 2 &&
      wn.hc > mn.hc;
    const vivoPlatform =
      /\bVivoBrowser\//.test(ua) &&
      /^Linux( (arm|armv[678]l))?$/.test(mn.platform ?? "") &&
      /^Linux (aarch64|armv[78]l)$/.test(wn.platform ?? "");
    const operaBlankWorkerUa =
      /\bOPR\/\d/.test(mn.ua ?? "") &&
      wn.ua === "" &&
      typeof mn.brands === "string" &&
      mn.brands.includes("Opera/") &&
      mn.brands === wn.brands;
    for (const f of fields) {
      const a = mn[f];
      const b = wn[f];
      if (a === null || a === undefined || b === null || b === undefined)
        continue;
      if (f === "platform" && (iosDesktop || vivoPlatform)) continue;
      if (f === "ua" && (geckoDesktopMode || operaBlankWorkerUa)) continue;
      if (
        f === "hc" &&
        (noisedCores ||
          vivoCores ||
          wrappedCores ||
          (mn.ddg === true && (a === 4 || a === 8)))
      ) {
        maskedCores ||= a !== b && !vivoCores;
        continue;
      }
      if (f === "gl" && scrambledGl) continue;
      if (f === "brands" && mn.ddg === true && withoutDdg(a) === withoutDdg(b))
        continue;
      if (a !== b) mismatched.push(f);
    }
  }
  add(
    "worker_mismatch",
    mismatched.length === 0,
    mn && wn
      ? mismatched.length
        ? `differs in worker: ${mismatched.join(", ")}`
        : "consistent"
      : "not measured",
  );
  add(
    "cores_masked",
    !maskedCores,
    maskedCores
      ? wn && mn.hc !== wn.hc
        ? `the page says ${mn.hc} cores, its worker says ${wn.hc}`
        : `navigator.hardwareConcurrency was replaced and says ${mn.hc}`
      : "consistent",
    false,
  );
  const fakedZone =
    S.geoSpoof !== true && !!mn?.tz && !!wn?.tz && mn.tz !== wn.tz;
  add(
    "timezone_faked",
    !fakedZone,
    fakedZone
      ? `the page says ${mn.tz}, its worker says ${wn.tz}`
      : "consistent",
    false,
  );
  const blankGl = typeof mn?.gl === "string" && mn.gl.trim() === "";
  const maskedGpu =
    mn?.gl === "Brave" || mn?.gl === "Mozilla" || blankGl || scrambledGl;
  add(
    "gpu_masked",
    !maskedGpu,
    maskedGpu
      ? blankGl
        ? "the graphics card's name is blank"
        : `the graphics card is called "${mn.gl}"`
      : "named",
    false,
  );
  const fakedUa = mismatched.includes("ua") || tampered.includes("userAgent");
  add(
    "user_agent_faked",
    !fakedUa,
    fakedUa
      ? mismatched.includes("ua")
        ? "the page and its worker name different browsers"
        : "navigator.userAgent was replaced"
      : "consistent",
    false,
  );

  const patchedReads = tampered.filter((k) => CANVAS_READS.has(k));
  const maskedOnly = tampered.every(
    (k) => CANVAS_READS.has(k) || (wrappedCores && k === "hardwareConcurrency"),
  );
  add(
    "canvas_patched",
    !maskedOnly || patchedReads.length === 0,
    patchedReads.length ? `replaced: ${patchedReads.join(", ")}` : "native",
    false,
  );
  add(
    "native_tamper",
    maskedOnly,
    tampered.length
      ? `JS-overridden: ${tampered
          .slice(0, MAX_TAMPER_KEYS)
          .map((k) => String(k).slice(0, MAX_TAMPER_KEY_LENGTH))
          .join(", ")}`
      : "native",
    false,
  );

  const claimsGecko = /Firefox\//.test(ua) && !/Seamonkey/i.test(ua);
  const claimsBlink = /Chrome\/|CriOS\//.test(ua);
  const claimsWebkit = /Safari\//.test(ua) && !claimsBlink;
  const evalLen = isNum(S.evalLen) ? S.evalLen : null;
  const evalLie =
    !mobile &&
    ((evalLen === 33 && (claimsGecko || claimsWebkit)) ||
      (evalLen === 37 && claimsBlink));
  const geckoLie = S.productSub === "20100101" && (claimsBlink || claimsWebkit);
  const engineLie = evalLie || geckoLie;
  add(
    "engine_mismatch",
    !engineLie,
    evalLie
      ? `eval source length ${evalLen} contradicts the user agent`
      : geckoLie
        ? "Gecko behind another browser's user agent"
        : evalLen === null
          ? "not measured"
          : "consistent",
    false,
  );

  const at = Array.isArray(S.activeText) ? S.activeText : [];
  const major = Number(/Chrome\/(\d+)/.exec(ua)?.[1] ?? 0);
  const osLie =
    /Windows NT/.test(ua) &&
    major >= 138 &&
    at[0] === "rgb(255, 0, 0)" &&
    at[1] === false;
  add(
    "os_mismatch",
    !osLie,
    osLie ? "claims Windows but renders like Linux or macOS" : "ok",
    false,
  );

  const tzo = isNum(S.tzo) ? S.tzo : null;
  const tzShift =
    tzo !== null && tzo !== 0 && tzo % 15 === 0 && Math.abs(tzo) <= 1680;
  add(
    "timezone_override",
    !tzShift || S.geoSpoof === true,
    tzo === null
      ? "not measured"
      : tzShift
        ? `Intl is ${-tzo} minutes off the system clock`
        : "consistent",
    false,
  );
  const replacedLocation = S.geoSpoof !== true && S.host?.loc === true;
  add(
    "location_faked",
    !replacedLocation,
    replacedLocation ? "navigator.geolocation was replaced" : "native",
    false,
  );
  add(
    "geo_spoofed",
    S.geoSpoof !== true,
    S.geoSpoof === true ? "GeoSpoof extension" : "absent",
    false,
  );

  const claimsWindows = /Windows NT/.test(ua);
  const claimsUnix = /Macintosh|Mac OS X|X11|Linux x86_64|CrOS/.test(ua);
  const lc = Array.isArray(S.lc) ? S.lc : [];
  const libcWin = lc[0] === 2147483647 && lc[1] === false;
  const libcUnix = lc[0] === 1215752191 && lc[1] === true;
  const libcLie =
    !mobile &&
    ((claimsWindows && libcUnix) || (claimsUnix && !claimsWindows && libcWin));
  add(
    "libc_mismatch",
    !libcLie,
    !libcWin && !libcUnix
      ? "not measured"
      : libcLie
        ? `C library behaves like ${libcWin ? "Windows" : "Linux or macOS"}`
        : "consistent",
    false,
  );

  const ws = S.ws === 3 || S.ws === 4 ? S.ws : null;
  const editLie =
    !mobile &&
    chromium &&
    !gecko &&
    ws !== null &&
    ((claimsWindows && ws === 3) || (claimsUnix && !claimsWindows && ws === 4));
  add(
    "editing_mismatch",
    !editLie,
    ws === null
      ? "not measured"
      : editLie
        ? `word step ${ws} contradicts the claimed OS`
        : "consistent",
    false,
  );

  const lg = Array.isArray(S.langs) ? S.langs : [];
  const langOdd = lg[0] === 0 || (isNum(lg[0]) && lg[0] > 0 && lg[1] === false);
  add(
    "languages_inconsistent",
    !langOdd,
    langOdd
      ? lg[0] === 0
        ? "navigator.languages is empty"
        : "languages[0] differs from language"
      : "ok",
    false,
  );

  const host = isPlainObject(S.host) ? S.host : null;
  const hn = isPlainObject(host?.nav) ? host.nav : null;
  const frameDiff = [];
  if (hn && mn) {
    const fields = ["platform", "brands"];
    if (mn.brave !== true) fields.push("languages");
    if (mn.brave !== true && !ulaa && mn.ddg !== true && hn.ddg !== true)
      fields.push("hc");
    for (const f of fields) {
      const a = mn[f];
      const b = hn[f];
      if (a === null || a === undefined || b === null || b === undefined)
        continue;
      if (
        f === "brands" &&
        (mn.ddg === true || hn.ddg === true) &&
        withoutDdg(a) === withoutDdg(b)
      )
        continue;
      if (a !== b) frameDiff.push(f);
    }
    if (hn.webdriver === true && S.webdriver !== true)
      frameDiff.push("webdriver");
  }
  add(
    "frame_mismatch",
    frameDiff.length === 0,
    hn
      ? frameDiff.length
        ? `page and Cap frame differ in: ${frameDiff.join(", ")}`
        : "consistent"
      : "not measured",
    false,
  );

  const intercepted = host?.doc === true;
  add(
    "document_intercepted",
    !intercepted,
    intercepted ? "the page was served by an automation tool" : "ok",
    false,
  );

  const trap = S.cdp?.trap === true;
  add(
    "cdp_console_trap",
    !trap,
    trap ? "a DevTools client formatted logged errors" : "not attached",
    false,
  );

  const shadowPatched = S.cdp?.shadow === false;
  add(
    "attach_shadow_patched",
    !shadowPatched,
    shadowPatched ? "attachShadow is not native" : "native",
    false,
  );

  const gl = typeof S.mainNav?.gl === "string" && !ulaa ? S.mainNav.gl : "";
  const gp =
    Array.isArray(S.gp) && S.gp.length === 2 && S.gp.every(isNum) ? S.gp : null;
  const softPixels = !!gp && SOFTWARE_GL_HASHES.has(gp[0]);
  const fallbackGpu = !mobile && S.gpu?.f === true;
  const hiddenSoftGl = ulaa && softPixels;
  const softGl = fallbackGpu || hiddenSoftGl || (!mobile && SOFT_GL.test(gl));
  add(
    "software_renderer",
    !softGl,
    gl || softGl
      ? softGl
        ? fallbackGpu
          ? "WebGPU gave a fallback adapter"
          : hiddenSoftGl
            ? "software renderer output"
            : gl.slice(0, 80)
        : "hardware"
      : "not measured",
    false,
  );

  const glNoisy = gp?.[1] === 0;
  const cv = Array.isArray(S.cv) ? S.cv : null;
  const pageNoisy = cv?.[0] === 0 && isNum(cv[1]) && cv[1] > 64;
  const offscreenNoisy = wn?.cn === 0 || mn?.cn === 0;
  const drawn = isNum(opts.drawing) ? checkDrawing(opts.drawing, S.dr) : null;
  const blank = drawn === "blank";
  const noisy = pageNoisy || offscreenNoisy || glNoisy || blank;
  add(
    "canvas_noise",
    !noisy,
    cv || gp || wn?.cn === 1 || mn?.cn === 1 || offscreenNoisy || blank
      ? noisy
        ? pageNoisy
          ? "two identical drawings read back differently"
          : offscreenNoisy
            ? "two identical offscreen drawings read back differently"
            : glNoisy
              ? "two WebGL readbacks of one frame differ"
              : "a drawing read back as one flat color"
        : "stable"
      : "not measured",
    false,
  );

  const altered = !noisy && cv?.[2] === 0;
  add(
    "canvas_altered",
    !altered,
    altered ? "known pixels read back changed" : "exact",
    false,
  );

  const audio = Array.isArray(S.au) ? S.au : null;
  const alteredAudio = audio?.[0] === 1 || audio?.[1] === 1;
  add(
    "audio_altered",
    !alteredAudio,
    audio
      ? alteredAudio
        ? audio[0] === 1
          ? "known samples read back changed"
          : "rendered samples came out changed"
        : "exact"
      : "not measured",
    false,
  );
  const textSizes = lies.filter((k) => TEXT_SIZES.has(k));
  add(
    "font_sizes_patched",
    textSizes.length === 0,
    textSizes.length ? `replaced: ${textSizes.join(", ")}` : "native",
    false,
  );
  add(
    "clock_rounded",
    S.ck !== 1,
    S.ck === 1
      ? "every reading is a multiple of 16.667 ms"
      : S.ck === 0
        ? "precise"
        : "not measured",
    false,
  );
  add(
    "lockdown_mode",
    S.ld !== true,
    S.ld === true ? "WebGL, Web Audio and FileReader are off" : "off",
    false,
  );

  const issued = isNum(opts.css);
  const predates = predatesCssMod(ua);
  const cssAnswered = S.css !== null && S.css !== undefined;
  const cssSkipped = !issued || (!cssAnswered && predates);
  const cssMismatch =
    !cssSkipped && S.css !== evaluateCssProgram(makeCssProgram(opts.css));
  add(
    "css_program_mismatch",
    !cssMismatch,
    cssSkipped
      ? "not measured"
      : cssMismatch
        ? cssAnswered
          ? "wrong CSS result"
          : "the CSS result is missing"
        : "matches",
  );
  const unanswered = issued ? missingAnswers(S, predates) : [];
  add(
    "answers_missing",
    unanswered.length === 0,
    unanswered.length
      ? `missing: ${unanswered.slice(0, MAX_DETAIL_FIELDS).join(", ")}`
      : "ok",
  );
  const unavailable = issued ? optionalMissing(S, chromium, mobile) : [];
  const manyUnavailable = unavailable.length >= MANY_MISSING;
  add(
    "many_answers_missing",
    !manyUnavailable,
    unavailable.length ? `missing: ${unavailable.join(", ")}` : "ok",
    false,
  );

  const misdrawn = !noisy && (drawn === "wrong" || drawn === "missing");
  add(
    "drawing_mismatch",
    !misdrawn,
    drawn
      ? misdrawn
        ? drawn === "missing"
          ? "the drawing is missing"
          : "the drawing's colors are wrong"
        : noisy
          ? "canvas reads are noisy"
          : "matches"
      : "not measured",
    false,
  );

  const unmasked = typeof S.glsh?.r === "string" && !ulaa ? S.glsh.r : gl;
  const renderLie = softPixels && !!unmasked && !SOFT_GL.test(unmasked);
  add(
    "webgl_render_mismatch",
    !renderLie,
    gp
      ? renderLie
        ? `software renderer output under "${unmasked.slice(0, 60)}"`
        : "consistent"
      : "not measured",
  );

  const arch = typeof hev?.ar === "string" ? hev.ar.toLowerCase() : "";
  const nanArch = S.na === 255 ? "x86" : S.na === 127 ? "arm" : null;
  const desktopMode =
    arch === "x86" &&
    nanArch === "arm" &&
    /^Linux (armv|aarch64)/.test(S.mainNav?.platform ?? "");
  const archLie =
    nanArch !== null &&
    (arch === "x86" || arch === "arm") &&
    arch !== nanArch &&
    !desktopMode;
  add(
    "arch_mismatch",
    !archLie,
    nanArch && arch
      ? archLie
        ? `client hints say ${arch}, the CPU behaves like ${nanArch}`
        : desktopMode
          ? "Android in desktop mode"
          : "consistent"
      : "not measured",
  );

  const ig = Array.isArray(S.ig)
    ? S.ig.filter((k) => typeof k === "string").slice(0, 12)
    : null;
  add(
    "injected_globals",
    !ig?.length,
    ig
      ? ig.length
        ? `added to every frame: ${ig
            .slice(0, MAX_TAMPER_KEYS)
            .map((k) => k.slice(0, MAX_TAMPER_KEY_LENGTH))
            .join(", ")}`
        : "none"
      : "not measured",
    false,
  );

  const sd = Array.isArray(S.sd)
    ? S.sd.filter((k) => typeof k === "string")
    : [];
  const forged = sd.filter((k) => k === "isTrusted" || k === "objectToInspect");
  add(
    "devtools_variable",
    !forged.includes("objectToInspect"),
    forged.includes("objectToInspect") ? "objectToInspect exists" : "absent",
  );
  add(
    "event_trust_forged",
    !forged.includes("isTrusted"),
    forged.includes("isTrusted") ? "a scripted event is trusted" : "ok",
  );
  const patchedDesc = sd
    .filter(
      (k) =>
        !forged.includes(k) &&
        (!k.includes(".") || IDENTITY_PROPERTIES.has(k)) &&
        !(iosBrave && k === "navigator.hardwareConcurrency"),
    )
    .slice(0, MAX_TAMPER_KEYS);
  add(
    "stealth_descriptors",
    patchedDesc.length === 0,
    patchedDesc.length ? `redefined: ${patchedDesc.join(", ")}` : "ok",
    false,
  );

  const blink = chromium || S.evalLen === 33;
  const no =
    blink && Array.isArray(S.no)
      ? S.no.filter((k) => typeof k === "string")
      : [];
  add(
    "navigator_order",
    no.length === 0,
    blink
      ? no.length
        ? `re-added after the fact: ${no.slice(0, MAX_TAMPER_KEYS).join(", ")}`
        : "ok"
      : "not a chromium engine",
    false,
  );

  const glsh = isPlainObject(S.glsh) ? S.glsh : null;
  const glRenderer = typeof glsh?.r === "string" && !ulaa ? glsh.r : gl;
  const claimsMetal = /Metal|^Apple GPU$/i.test(glRenderer);
  const translated = ["hlsl", "metal", "glsl"].includes(glsh?.t)
    ? glsh.t
    : null;
  const shaderLie =
    !gecko &&
    !!glRenderer &&
    !!translated &&
    claimsMetal !== (translated === "metal");
  add(
    "shader_mismatch",
    !shaderLie,
    gecko
      ? "gecko sanitizes the renderer string"
      : !glRenderer || !translated
        ? "not measured"
        : !shaderLie
          ? "consistent"
          : claimsMetal
            ? `renderer claims Metal, shaders compile to ${translated}`
            : "renderer hides Metal, shaders compile to metal",
    false,
  );

  const family = (str) => {
    const x = String(str ?? "");
    if (/nvidia|geforce|quadro|rtx/i.test(x)) return "nvidia";
    if (/\bamd\b|radeon|\bati\b/i.test(x)) return "amd";
    if (/intel/i.test(x)) return "intel";
    if (/apple/i.test(x)) return "apple";
    if (/qualcomm|adreno/i.test(x)) return "qualcomm";
    if (/\bmali\b|\barm\b/i.test(x)) return "arm";
    if (/swiftshader|google/i.test(x)) return "google";
    return null;
  };
  const gpu = isPlainObject(S.gpu) ? S.gpu : null;
  const gpuFam = gpu && !gpu.n ? family(gpu.v) : null;
  const glFam = family(glRenderer);
  const gpuLie = !!gpuFam && !!glFam && gpuFam !== glFam && !mobile;
  add(
    "webgpu_mismatch",
    !gpuLie,
    gpuFam && glFam
      ? gpuLie
        ? `WebGL says ${glFam}, WebGPU says ${gpuFam}`
        : "consistent"
      : "not measured",
    false,
  );

  const vc = Array.isArray(S.voices) ? S.voices : null;
  const branded = /(^|\s)Google Chrome\//.test(brands) && !mobile;
  const noGoogleVoices = branded && isNum(vc?.[0]) && vc[0] > 0 && vc[1] === 0;
  add(
    "voices_missing",
    !noGoogleVoices,
    branded
      ? vc
        ? noGoogleVoices
          ? "Google Chrome without its Google voices"
          : "ok"
        : "not measured"
      : "not Google Chrome",
    false,
  );

  const fw = Array.isArray(S.fontWidths) ? S.fontWidths : [];
  const has = (i) =>
    isNum(fw[i]) && isNum(S.fm) && Math.abs(fw[i] - S.fm) > 0.5;
  const fontsKnown = isNum(S.fm) && fw.length >= 13;
  const winNoFonts = fontsKnown && /Windows NT/.test(ua) && !mobile && !has(6);
  const macNoFonts = fontsKnown && /Macintosh/.test(ua) && !has(8);
  add(
    "os_fonts_mismatch",
    !winNoFonts && !macNoFonts,
    fontsKnown
      ? winNoFonts
        ? "claims Windows without Segoe UI"
        : macNoFonts
          ? "claims macOS without Helvetica Neue"
          : "consistent"
      : "not measured",
    false,
  );

  const ha = Array.isArray(host?.ha)
    ? host.ha.filter((k) => typeof k === "string")
    : [];
  const autoAttrs = ha.filter((k) =>
    /playwright|puppeteer|selenium|webdriver|cdp|automation|crawl|scrap/i.test(
      k,
    ),
  );
  add(
    "html_automation_attr",
    autoAttrs.length === 0,
    autoAttrs.length
      ? `on <html>: ${autoAttrs.slice(0, MAX_TAMPER_KEYS).join(", ")}`
      : "ok",
    false,
  );

  const nl = S.nl === 1 || S.nl === 0 ? S.nl : null;
  const urlMeasured = typeof S.urlq === "string";
  const winDrive = urlMeasured && S.urlq.startsWith("file:");
  const endingsLie =
    nl !== null &&
    ((claimsWindows && nl === 0) || (claimsUnix && !claimsWindows && nl === 1));
  const driveLie =
    chromium && !gecko && claimsUnix && !claimsWindows && winDrive;
  const platformLie = !mobile && (endingsLie || driveLie);
  add(
    "os_platform_mismatch",
    !platformLie,
    nl === null && !urlMeasured
      ? "not measured"
      : platformLie
        ? driveLie
          ? "drive-letter URLs resolve like Windows"
          : `text line endings are ${nl === 1 ? "Windows" : "Linux or macOS"} style`
        : "consistent",
    false,
  );

  const brandList = `${brands} ${typeof mn?.brands === "string" ? mn.brands : ""}`;
  const claimsChrome = !mobile && /(^|[\s,])Google Chrome\//.test(brandList);
  const mc = Array.isArray(S.mc) ? S.mc : null;
  const noH264 = mc?.[0] === 0;
  const codecPatched = noH264 && mc?.[1] === 1;
  const buildLie = claimsChrome && noH264;
  add(
    "chrome_build_mismatch",
    !buildLie,
    !claimsChrome
      ? "not Google Chrome"
      : !mc
        ? "not measured"
        : buildLie
          ? codecPatched
            ? "no H.264, though canPlayType claims it"
            : "no H.264"
          : "ok",
    false,
  );

  const screenLie =
    !mobile &&
    S.sm === 0 &&
    mn?.brave !== true &&
    mn?.ddg !== true &&
    !(gecko && (S.ck === 1 || mn?.gl === "Mozilla"));
  add(
    "screen_override",
    !screenLie,
    S.sm === 0 || S.sm === 1
      ? screenLie
        ? "CSS device size disagrees with screen.width and screen.height"
        : "consistent"
      : "not measured",
    false,
  );

  const kb =
    Array.isArray(S.kbd) && S.kbd.every((k) => typeof k === "string")
      ? S.kbd
      : null;
  const lang0 = String(mn?.languages ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const expectedLayout = /^fr-(fr|be|lu|mc)$/.test(lang0)
    ? "AZERTY"
    : /^(de(-\w+)?|fr-ch|cs(-cz)?|sk(-sk)?|hu(-hu)?|sl(-si)?|hr(-hr)?)$/.test(
          lang0,
        )
      ? "QWERTZ"
      : null;
  const qwerty = kb?.[0] === "q" && kb?.[1] === "z";
  const keyboardLie = !mobile && chromium && !!expectedLayout && qwerty;
  add(
    "keyboard_language_mismatch",
    !keyboardLie,
    kb
      ? keyboardLie
        ? `languages start with ${lang0}, which expects ${expectedLayout}, but the keyboard is QWERTY`
        : "consistent"
      : "not measured",
    false,
  );

  const mz =
    Array.isArray(S.mz) && S.mz.length === 4 && S.mz.every(isNum) ? S.mz : null;
  const outsideWindow = (content, edge, size, maxChrome) => {
    if (content >= edge - OFFSET_SLACK) return false;
    const unwrapped = edge - size;
    const chrome = content - unwrapped;
    const wrapped =
      size > 0 &&
      unwrapped < 0 &&
      chrome >= -OFFSET_SLACK &&
      chrome <= maxChrome;
    return !wrapped;
  };
  const mzLie =
    gecko &&
    !!mz &&
    (mz[0] !== 0 || mz[1] !== 0) &&
    (outsideWindow(mz[0], mz[2], S.screen?.width, MAX_CHROME_LEFT) ||
      outsideWindow(mz[1], mz[3], S.screen?.height, MAX_CHROME_TOP));
  add(
    "gecko_window_geometry",
    !mzLie,
    mz
      ? mzLie
        ? `content starts at ${mz[0]},${mz[1]}, left of or above the window at ${mz[2]},${mz[3]}`
        : "consistent"
      : "not measured",
  );

  const ec =
    Array.isArray(host?.ec) && host.ec.length === 3 && host.ec.every(isNum)
      ? host.ec
      : null;
  const bn =
    Array.isArray(S.bhn) && S.bhn.length >= 7 && S.bhn.every(isNum)
      ? S.bhn
      : null;
  const act = isPlainObject(S.bha) ? S.bha : null;
  const actLie =
    act?.tr === 1 &&
    ((act.k === 0 && (ec?.[0] < 1 || ec?.[1] < 1)) ||
      (act.k === 2 && ec?.[1] < 1) ||
      (act.k === 1 && ec?.[2] < 1));
  const countLie = !!ec && !!bn && (ec[0] < bn[6] || ec[2] < bn[5] || actLie);
  add(
    "event_counts_mismatch",
    !countLie,
    ec && bn
      ? countLie
        ? `the trace reports more trusted input than the browser counted (${ec.join("/")} counted)`
        : "consistent"
      : "not measured",
    false,
  );

  const au = isNum(host?.au) ? host.au : 0;
  add(
    "driver_flash",
    !(au & 1),
    au & 1
      ? "nodriver or zendriver drew its click marker in the page"
      : "absent",
  );
  add(
    "chromedriver_globals",
    !(au & 2),
    au & 2 ? "chromedriver read its cdc_ globals" : "absent",
  );

  add(
    "webmcp_testing",
    S.mct !== true,
    S.mct === true ? "navigator.modelContextTesting is exposed" : "absent",
    false,
  );

  const app =
    host?.app === "tauri" || host?.app === "electron" ? host.app : null;
  add(
    "desktop_app",
    !app,
    app ? `${app === "tauri" ? "Tauri" : "Electron"} app` : "browser",
    false,
  );

  const sg = isPlainObject(S.sg) ? S.sg : null;
  const entry = (name) =>
    Object.hasOwn(sg ?? {}, name) && isPlainObject(sg[name]) ? sg[name] : null;
  const sgv = (name) => (entry(name)?.s === 0 ? entry(name).v : undefined);
  const rnd = sgv("mathRandom");
  const automation = Array.isArray(sgv("automationMarkers"))
    ? sgv("automationMarkers").filter((k) => typeof k === "string")
    : [];
  const frameworks = automation.filter((k) => SIGNAL_AUTOMATION.has(k));
  const embedded = automation.filter((k) => !SIGNAL_AUTOMATION.has(k));
  const fixedRandom =
    Array.isArray(rnd) && rnd.length > 1 && new Set(rnd).size === 1;
  add(
    "node_process",
    sgv("nodeProcess") !== true,
    sgv("nodeProcess") === true ? "a Node process object exists" : "absent",
  );
  add(
    "frame_webdriver",
    sgv("frameWebdriver") !== true,
    sgv("frameWebdriver") === true ? "true in a fresh frame" : "ok",
  );
  add(
    "math_random_fixed",
    !fixedRandom,
    fixedRandom ? `${rnd.length} calls returned the same number` : "ok",
  );
  add(
    "framework_globals",
    frameworks.length === 0,
    frameworks.length
      ? `found: ${frameworks.slice(0, MAX_TAMPER_KEYS).join(", ")}`
      : "absent",
  );
  const absent = SIGNAL_REQUIRED.filter((name) => {
    const e = entry(name);
    if (!e || "e" in e) return true;
    return SIGNAL_ALWAYS_OK.has(name) ? e.s !== 0 : e.s !== 0 && e.s !== -1;
  });
  add(
    "signals_missing",
    !!sg && absent.length === 0,
    sg
      ? absent.length
        ? `missing: ${absent.join(", ")}`
        : "ok"
      : "no signal result",
  );

  const globals = Array.isArray(sgv("attackGlobals"))
    ? sgv("attackGlobals").filter((k) => SIGNAL_BAD_GLOBALS.has(k))
    : [];
  add(
    "embedded_browser",
    embedded.length === 0,
    embedded.length
      ? `found: ${embedded.slice(0, MAX_TAMPER_KEYS).join(", ")}`
      : "absent",
    false,
  );
  add(
    "stripped_browser",
    sgv("strippedBrowser") !== true,
    sgv("strippedBrowser") === true
      ? "three or more common APIs are missing"
      : "ok",
    false,
  );
  add(
    "attack_tool_globals",
    globals.length === 0,
    globals.length
      ? `found: ${globals.slice(0, MAX_TAMPER_KEYS).join(", ")}`
      : "absent",
    false,
  );

  const patchedNavigator = [
    sgv("languagesWritable") === true && "languages_writable",
    sgv("getterToStringTrap") === true && "getter_to_string",
    Array.isArray(sgv("navigatorMethodNames")) &&
      sgv("navigatorMethodNames").length > 0 &&
      "method_names",
  ].filter(Boolean);
  add(
    "navigator_patched",
    patchedNavigator.length === 0,
    patchedNavigator.join(", ") || "ok",
    false,
  );
  const changedUa =
    typeof sgv("userAgent") === "string" && !!ua && sgv("userAgent") !== ua;
  add(
    "user_agent_changed",
    !changedUa,
    changedUa ? "two reads gave different user agents" : "ok",
    false,
  );
  const forgedPrototypes = ["pluginPrototypes", "mimeTypePrototypes"].filter(
    (name) => sgv(name) === false,
  );
  add(
    "plugin_prototypes_forged",
    forgedPrototypes.length === 0,
    forgedPrototypes.length ? `forged: ${forgedPrototypes.join(", ")}` : "ok",
    false,
  );
  const threw = SIGNAL_INTEGRITY.filter(
    (name) => entry(name) && "e" in entry(name),
  );
  add(
    "signal_check_threw",
    threw.length === 0,
    threw.length
      ? `threw: ${threw.slice(0, MAX_TAMPER_KEYS).join(", ")}`
      : "ok",
    false,
  );
  const plugBad = Array.isArray(sgv("pluginIntegrity"))
    ? sgv("pluginIntegrity").filter(
        (x) =>
          typeof x === "string" &&
          !(iosBrave && x === "wrap") &&
          !(androidBrave && x !== "clone"),
      )
    : null;
  add(
    "plugin_list_forged",
    !plugBad?.length,
    plugBad
      ? plugBad.length
        ? plugBad.slice(0, MAX_TAMPER_KEYS).join(", ")
        : "native"
      : "not measured",
  );

  const reads = Array.isArray(sgv("requestInitReads"))
    ? sgv("requestInitReads").filter((x) => typeof x === "string")
    : null;
  const members = reads?.filter((k) => !k.startsWith("?")) ?? [];
  const unordered =
    !!reads && members.some((k, i) => i > 0 && members[i - 1] >= k);
  add(
    "request_init_order",
    !unordered,
    reads
      ? unordered
        ? `RequestInit read out of order: ${members.slice(0, 8).join(",")}`
        : `${members.length} members in order`
      : "not measured",
    false,
  );
  const blinkReads = members.some((k) => BLINK_INIT_MEMBERS.has(k));
  const chromeUa = /Chrom(e|ium)\//.test(ua);
  const namesEngine =
    /AppleWebKit|Gecko|Firefox|Safari|Trident|MSIE|Presto/i.test(ua);
  const initEngineLie = !!reads && blinkReads && namesEngine && !chromeUa;
  add(
    "request_init_engine",
    !initEngineLie,
    reads
      ? initEngineLie
        ? "Blink RequestInit members under a non-Chromium user agent"
        : "consistent"
      : "not measured",
  );
  const notBlink =
    !!reads && chromeUa && !mobile && !members.includes("duplex");
  add(
    "request_init_not_blink",
    !notBlink,
    notBlink ? "Chromium user agent without RequestInit.duplex" : "ok",
    false,
  );

  const hdr = (name) => {
    const h = opts.headers;
    if (!h) return null;
    if (typeof h.get === "function") return h.get(name);
    const k = Object.keys(h).find((x) => x.toLowerCase() === name);
    const v = k ? h[k] : null;
    return Array.isArray(v) ? v.join(", ") : (v ?? null);
  };
  const hUa = hdr("user-agent");
  const uaHeaderLie = typeof hUa === "string" && !!ua && hUa !== ua;
  add(
    "ua_header_mismatch",
    !uaHeaderLie,
    hUa
      ? uaHeaderLie
        ? "User-Agent header differs from navigator.userAgent"
        : "same"
      : "not sent",
    false,
  );
  const hBrands = hdr("sec-ch-ua");
  const brandSet = (list) =>
    list
      .filter((b) => !b.startsWith("DuckDuckGo/"))
      .sort()
      .join(",");
  const jsBrands = Array.isArray(S.uaData?.brands)
    ? brandSet(S.uaData.brands.filter((b) => typeof b === "string"))
    : null;
  const headerBrands =
    typeof hBrands === "string"
      ? brandSet(
          [...hBrands.matchAll(/"((?:[^"\\]|\\.)*)"\s*;\s*v="([^"]*)"/g)].map(
            (m) => `${m[1]}/${m[2]}`,
          ),
        )
      : null;
  const brandLie =
    headerBrands !== null && jsBrands !== null && headerBrands !== jsBrands;
  add(
    "brands_header_mismatch",
    !brandLie,
    headerBrands === null
      ? "not sent"
      : brandLie
        ? "Sec-CH-UA differs from navigator.userAgentData"
        : "same",
    false,
  );
  const hLang = hdr("accept-language");
  const firstLang = (hLang ?? "")
    .split(",")[0]
    .split(";")[0]
    .trim()
    .toLowerCase();
  const jsLang =
    typeof S.mainNav?.languages === "string"
      ? S.mainNav.languages.split(",")[0].toLowerCase()
      : "";
  const langLie =
    !!firstLang && !!jsLang && firstLang !== "*" && firstLang !== jsLang;
  add(
    "language_header_mismatch",
    !langLie,
    firstLang
      ? langLie
        ? `Accept-Language ${firstLang.slice(0, 16)}, navigator ${jsLang.slice(0, 16)}`
        : "same"
      : "not sent",
    false,
  );

  const failed = checks.filter((c) => c.gating && !c.passed);
  return {
    pass: failed.length === 0,
    checks,
    blockedBy: failed.map((c) => c.id),
    riskFlags: checks.filter((c) => !c.gating && !c.passed).map((c) => c.id),
  };
}
