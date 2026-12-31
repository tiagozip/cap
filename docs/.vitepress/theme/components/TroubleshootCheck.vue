<script setup>
import { useData } from "vitepress";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import CopyCheck from "./CopyCheck.vue";
import { evaluateInstr, instrumentationFor, signalNames } from "../demoCheck.js";
import { domSignatures } from "../troubleshootDomSignatures.js";
import { agentLogos } from "../troubleshootAgentLogos.js";
import { troubleshootStrings } from "./troubleshoot.strings.js";

const REPORT_URL = import.meta.env.DEV ? "http://localhost:8787/report" : "https://report.trycap.dev/report";
const DETAILS_URL = REPORT_URL.replace(/\/report$/, "/details");
const ENDPOINT = "/troubleshoot-api/";

const TAMPER = new Set([
  "native_tamper",
  "iframe_patched",
  "chrome_runtime_forged",
  "attach_shadow_patched",
  "engine_mismatch",
  "os_mismatch",
  "languages_inconsistent",
  "frame_mismatch",
  "worker_mismatch",
  "geometry_quantized",
]);

const { lang, localeIndex } = useData();
const t = computed(() => troubleshootStrings[lang.value?.slice(0, 2)] ?? troubleshootStrings.en);
const ownersLink = computed(() => `${localeIndex.value === "root" ? "" : `/${localeIndex.value}`}/guide/error-codes`);

const phase = ref("checking");
const rechecking = ref(false);
const category = ref(null);
const agentName = ref(null);
const noticed = ref([]);
const report = ref({ state: "idle", id: null });
const sent = ref(null);
const hostEl = ref(null);
const extensions = ref(null);
const domUnknown = ref([]);
const copied = ref(false);
const fromUrl = ref(null);
const cleanups = [];

const fromHost = computed(() => {
  try {
    const host = new URL(fromUrl.value).host;
    return host && host !== location.host ? host : null;
  } catch {
    return null;
  }
});

const fill = (text) => {
  const out = text.replaceAll("{host}", fromHost.value ?? t.value.theSite);
  return !fromHost.value && text.startsWith("{host}") ? out.charAt(0).toUpperCase() + out.slice(1) : out;
};

const privateStep = computed(() => {
  if (typeof navigator === "undefined") return { text: "" };
  const ua = navigator.userAgent;
  const { steps, windows, hints } = t.value;
  const hint = hints.private;
  const ipad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/CriOS\//.test(ua) || (/Android/.test(ua) && /Chrome\//.test(ua) && !/EdgA|OPR|SamsungBrowser|Firefox/.test(ua)))
    return { text: steps.chromeMobile, hint, illo: "chromeMenu" };
  if ((/iPhone|iPad/.test(ua) || ipad) && !/FxiOS|EdgiOS|OPiOS/.test(ua)) return { text: steps.iosSafari, hint, illo: "iosTabs" };
  if (/Android|iPhone|iPad|Mobile/.test(ua)) return { text: steps.openWindow.replace("{window}", windows.private), hint };
  const name = /Edg\//.test(ua) ? "inprivate" : /Chrome\//.test(ua) && !navigator.brave && !/OPR\//.test(ua) ? "incognito" : "private";
  const mac = /Mac OS X|Macintosh/.test(ua);
  const letter = /Firefox\//.test(ua) ? "P" : "N";
  return {
    text: steps.pressKeys.replace("{window}", windows[name]),
    hint,
    illo: "keys",
    keys: mac ? ["⌘", "⇧", letter] : ["Ctrl", "Shift", letter],
    keysLabel: `${mac ? "Command" : "Control"} Shift ${letter}`,
  };
});

const guessSetup = () => {
  const ua = navigator.userAgent;
  const version = (re) => ua.match(re)?.[1]?.split(".")[0];
  const browser = /Edg\//.test(ua)
    ? `Edge ${version(/Edg\/([\d.]+)/)}`
    : /OPR\//.test(ua)
      ? `Opera ${version(/OPR\/([\d.]+)/)}`
      : /Firefox\//.test(ua)
        ? `Firefox ${version(/Firefox\/([\d.]+)/)}`
        : navigator.brave
          ? `Brave ${version(/Chrome\/([\d.]+)/)}`
          : /Chrome\//.test(ua)
            ? `Chrome ${version(/Chrome\/([\d.]+)/)}`
            : /Safari\//.test(ua)
              ? `Safari ${version(/Version\/([\d.]+)/) ?? ""}`.trim()
              : "";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /iPhone|iPad/.test(ua)
      ? "iOS"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X|Macintosh/.test(ua)
          ? navigator.maxTouchPoints > 1
            ? "iPadOS"
            : "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "";
  const device = /iPad|Tablet/.test(ua) || os === "iPadOS" ? "tablet" : /Mobile|iPhone|Android/.test(ua) ? "phone" : "computer";
  return { browser, os, deviceType: device };
};

const form = ref({ device: "", network: "", note: "" });
const setup = ref({ browser: "", os: "", deviceType: "" });
const formState = ref("idle");
const deviceGuessed = ref(false);
const editingDevice = ref(false);
const deviceInput = ref(null);
const idCopied = ref(false);

const IOS_SCREENS = {
  "375x667@2": "iPhone SE, 8, 7 or 6s",
  "414x736@3": "iPhone 8 Plus, 7 Plus or 6s Plus",
  "375x812@3": "iPhone X, XS, 11 Pro, 12 mini or 13 mini",
  "414x896@2": "iPhone XR or 11",
  "414x896@3": "iPhone XS Max or 11 Pro Max",
  "390x844@3": "iPhone 12, 12 Pro, 13, 13 Pro or 14",
  "428x926@3": "iPhone 12 Pro Max, 13 Pro Max or 14 Plus",
  "393x852@3": "iPhone 14 Pro, 15, 15 Pro or 16",
  "430x932@3": "iPhone 14 Pro Max, 15 Plus, 15 Pro Max or 16 Plus",
  "402x874@3": "iPhone 16 Pro, 17 or 17 Pro",
  "420x912@3": "iPhone Air",
  "440x956@3": "iPhone 16 Pro Max or 17 Pro Max",
  "768x1024@2": "iPad or iPad mini",
  "744x1133@2": "iPad mini",
  "810x1080@2": "iPad 10.2-inch",
  "820x1180@2": "iPad 10.9-inch or iPad Air",
  "834x1112@2": "iPad Pro 10.5-inch or iPad Air",
  "834x1194@2": "iPad Pro 11-inch",
  "834x1210@2": "iPad Pro 11-inch",
  "1024x1366@2": "iPad Pro 12.9-inch",
  "1032x1376@2": "iPad Pro 13-inch or iPad Air 13-inch",
};

const plainAgent = (id, label) => {
  const vendors = [
    [/^claude/, "Claude"],
    [/^(chatgpt|codex)/, "ChatGPT"],
    [/^(google|gemini)/, "Gemini"],
    [/^perplexity/, "Perplexity"],
    [/^grok/, "Grok"],
    [/^brave-leo/, "Leo"],
  ];
  const hit = vendors.find(([re]) => re.test(id ?? ""));
  if (hit) return hit[1];
  const base = label?.split(" (")[0]?.trim();
  if (!base || base === id || /[()]/.test(base)) return null;
  return base;
};

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
};

let idCopiedTimer = null;
const siteReference = ref(null);
const referenceCopied = ref(false);
let referenceTimer;
const copyReference = async () => {
  await copyText(siteReference.value);
  referenceCopied.value = true;
  clearTimeout(referenceTimer);
  referenceTimer = setTimeout(() => {
    referenceCopied.value = false;
  }, 2000);
};

const copyId = async () => {
  await copyText(report.value.id);
  idCopied.value = true;
  clearTimeout(idCopiedTimer);
  idCopiedTimer = setTimeout(() => {
    idCopied.value = false;
  }, 2000);
};

const sendDetails = async () => {
  if (formState.value === "sending") return;
  formState.value = "sending";
  if (report.value.state === "sending") {
    await new Promise((resolve) => {
      const stop = watch(
        () => report.value.state,
        (state) => {
          if (state === "sending") return;
          stop();
          resolve();
        },
      );
    });
  }
  if (!report.value.id) {
    formState.value = "failed";
    return;
  }
  try {
    const res = await fetch(DETAILS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: report.value.id, ...form.value, ...setup.value, extensions: extensions.value ?? [], domUnknown: domUnknown.value }),
    });
    formState.value = res.ok ? "sent" : "failed";
  } catch {
    formState.value = "failed";
  }
};

const goBack = () => {
  if (fromUrl.value) {
    location.href = fromUrl.value;
    return;
  }
  history.back();
};

const kind = computed(() => (phase.value === "failed" ? category.value : phase.value));

const faviconIndex = ref(0);
const favicon = computed(() => {
  try {
    const { origin } = new URL(fromUrl.value);
    return [`${origin}/favicon.ico`, `${origin}/apple-touch-icon.png`][faviconIndex.value] ?? null;
  } catch {
    return null;
  }
});
const skipFavicon = (e) => {
  if (e.target.getAttribute("src") === favicon.value) faviconIndex.value++;
};

const named = (text) => fill(text.replace("{agent}", agentName.value));

const headline = computed(() => {
  const raw = kind.value === "agent" && agentName.value ? t.value.heads.agentNamed.replace("{agent}", agentName.value) : t.value.heads[kind.value];
  if (!fromHost.value) return [{ text: fill(raw) }];
  return raw
    .split(/(\{host\})/)
    .filter(Boolean)
    .map((text) => (text === "{host}" ? { text: fromHost.value, host: true } : { text }));
});

const askLabel = computed(() => (category.value === "agent" && agentName.value ? named(t.value.asks.agentNamed) : t.value.asks[category.value]));


const agentLogo = computed(() => (kind.value === "agent" ? (agentLogos[agentName.value] ?? null) : null));

const chain = computed(() => {
  const k = kind.value;
  const n = t.value.nodes;
  const node = (icon, label, state = null) => ({ icon, label, state });
  const host = fromHost.value?.replace(/^www\./, "");
  const parts = host?.split(".") ?? [];
  const keep = parts.length > 2 && parts.at(-1).length === 2 && parts.at(-2).length <= 3 ? 3 : 2;
  const you = node("you", n.you, "ok");
  const browser = node("browser", n.browser, "ok");
  const site = { ...node("site", host?.length > 13 ? parts.slice(-keep).join(".") : (host ?? n.website)), title: fromHost.value };
  if (k === "agent") return [you, node("agent", agentName.value ?? n.assistant, "bad"), site];
  if (k === "automation") return [you, node("program", n.program, "bad"), site];
  if (k === "tamper") return [you, node("browser", n.browser, "bad"), site];
  if (k === "unfinished") return [you, node("browser", n.browser, "wait"), site];
  if (k === "site") return [you, browser, node("cap", "Cap", "bad")];
  if (k === "siteFault" || k === "siteRule") return [you, browser, { ...site, state: "bad" }];
  if (k === "checking") return [you, node("browser", n.browser, "pending"), site];
  return [you, browser, { ...site, state: "ok" }];
});

const footNote = computed(() => {
  if (kind.value === "tamper") return t.value.tamperAfter;
  return ["unfinished", "site"].includes(kind.value) ? t.value.footDone : null;
});

const why = computed(() => {
  const w = t.value.why;
  if (kind.value === "agent") return agentName.value ? named(w.agentNamed) : w.agent;
  return kind.value === "automation" ? w.automation : null;
});

const lead = computed(() => {
  const text = t.value.leads[kind.value];
  return text && fill(text);
});

const urlText = computed(() => fromUrl.value?.replace(/^https?:\/\//, "") ?? "");

const iconless = ref(new Set());
const shownExtensions = computed(() =>
  kind.value === "tamper"
    ? (extensions.value ?? []).map(({ id, name }) => {
        const iconId = id ?? domSignatures.find(([known]) => known === name)?.[2];
        return { name, icon: iconId && !iconless.value.has(name) ? `/assets/extensions/${iconId}.webp` : null };
      })
    : [],
);

const steps = computed(() => {
  const { steps: s, hints } = t.value;
  const copy = { text: s.copy, copy: true };
  const reopen = { text: s.reopen };
  const k = kind.value;
  if (k === "tamper") return fromUrl.value ? [copy, privateStep.value, { text: s.paste, illo: "address", incog: true }] : [privateStep.value, reopen];
  if (k === "agent" || k === "automation") {
    const hint = k === "automation" ? hints.automationTab : agentName.value ? named(hints.agentTabNamed) : hints.agentTab;
    const tab = { text: s.newTab, hint, illo: "newTab" };
    return fromUrl.value ? [copy, tab, { text: s.paste, illo: "address" }] : [tab, reopen];
  }
  if (k === "unfinished") return [{ text: s.closeTabs, hint: hints.closeTabs, illo: "tabs" }];
  if (k === "site") return [{ text: s.wait }];
  if (k === "passed") return [{ text: fill(s.goBack), back: Boolean(fromUrl.value) }, { text: s.retry, illo: "widget" }];
  return [];
});

const syncRows = (details) => {
  const more = details.parentElement;
  const [ask, tech] = more.querySelectorAll(":scope > .ts-disclosure");
  const shown = (d) => d.open && !d.classList.contains("is-closing");
  const asking = ask.open && ask.querySelector(".ts-form");
  const layout = more.closest(".ts-layout");
  layout.dataset.rows = asking ? "ask" : tech.open || ask.open ? "tech" : "";
  layout.dataset.shown = asking && shown(ask) ? "ask" : shown(ask) || shown(tech) ? "tech" : "";
};

watch(formState, async (state) => {
  const box = document.querySelector(".ts-more");
  if (state !== "sent" || !box) return;
  const from = box.getBoundingClientRect().height;
  await nextTick();
  syncRows(box.querySelector(":scope > .ts-disclosure"));
  const to = box.getBoundingClientRect().height;
  if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  box.style.overflow = "clip";
  box.classList.add("is-moving");
  box.animate({ height: [`${from}px`, `${to}px`] }, { duration: 340, easing: "cubic-bezier(0.2, 0, 0, 1)" }).onfinish = () => {
    box.style.overflow = "";
    box.classList.remove("is-moving");
  };
});

const disclosureMotion = new WeakMap();
const toggleDisclosure = (event) => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  event.preventDefault();
  const summary = event.currentTarget;
  const details = summary.parentElement;
  const body = summary.nextElementSibling;
  const wide = matchMedia("(min-width: 960px)").matches && details.closest(".has-card");
  const box = wide ? details.parentElement : details;
  const other = disclosureMotion.get(box);
  if (other && other.details !== details) other.height.finish();
  const running = disclosureMotion.get(box);
  const opening = running ? !running.opening : !details.open;
  const fadeFrom = running ? Number(getComputedStyle(body).opacity) : Number(!opening);
  const from = box.getBoundingClientRect().height;
  running?.height.cancel();
  running?.fade.cancel();
  details.classList.remove("is-closing");
  details.open = opening;
  syncRows(details);
  const to = box.getBoundingClientRect().height;
  details.open = true;
  details.classList.toggle("is-closing", !opening);
  syncRows(details);
  const timing = { duration: opening ? 340 : 260, easing: "cubic-bezier(0.2, 0, 0, 1)" };
  box.style.overflow = "clip";
  box.classList.add("is-moving");
  const height = box.animate({ height: [`${from}px`, `${to}px`] }, timing);
  const fade = body.animate({ opacity: [fadeFrom, Number(opening)] }, { ...timing, fill: "forwards" });
  disclosureMotion.set(box, { details, opening, height, fade });
  height.onfinish = () => {
    details.open = opening;
    details.classList.remove("is-closing");
    syncRows(details);
    box.style.overflow = "";
    box.classList.remove("is-moving");
    fade.cancel();
    disclosureMotion.delete(box);
  };
};

const editDevice = async () => {
  editingDevice.value = true;
  await nextTick();
  deviceInput.value?.focus();
  deviceInput.value?.select();
};

let copiedTimer = null;
const copyLink = async () => {
  await copyText(fromUrl.value);
  copied.value = true;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copied.value = false;
  }, 2000);
};
cleanups.push(() => {
  clearTimeout(copiedTimer);
  clearTimeout(idCopiedTimer);
  clearTimeout(referenceTimer);
});

const sentJson = computed(() => (sent.value ? JSON.stringify(sent.value, null, 2) : ""));

const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r("timeout"), ms))]);

const collect = async () => {
  const safe = async (fn) => {
    try {
      return await fn();
    } catch (e) {
      return `error: ${e?.message ?? e}`;
    }
  };
  const n = navigator;
  const gl = await safe(() => {
    const c = document.createElement("canvas");
    const ctx = c.getContext("webgl2") ?? c.getContext("webgl");
    if (!ctx) return null;
    const dbg = ctx.getExtension("WEBGL_debug_renderer_info");
    return {
      version: ctx.getParameter(ctx.VERSION),
      vendor: dbg ? ctx.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : ctx.getParameter(ctx.VENDOR),
      renderer: dbg ? ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER),
      maxTexture: ctx.getParameter(ctx.MAX_TEXTURE_SIZE),
      extensions: ctx.getSupportedExtensions()?.length ?? 0,
    };
  });
  const voices = await safe(async () => {
    if (!("speechSynthesis" in window)) return null;
    let list = speechSynthesis.getVoices();
    if (!list.length) {
      await withTimeout(new Promise((r) => speechSynthesis.addEventListener("voiceschanged", r, { once: true })), 800);
      list = speechSynthesis.getVoices();
    }
    return { count: list.length, google: list.filter((v) => v.name.startsWith("Google")).length, local: list.filter((v) => v.localService).length };
  });
  const extraGlobals = await safe(() => {
    const f = document.createElement("iframe");
    f.style.display = "none";
    document.body.appendChild(f);
    const base = new Set(Object.getOwnPropertyNames(f.contentWindow));
    f.remove();
    return Object.getOwnPropertyNames(window)
      .filter((k) => !base.has(k) && !/^(__VP|__vite|__VUE|__vue|_fullres|__cf|CAP_|__capHIS)/.test(k))
      .slice(0, 80);
  });
  const nanArch = (() => {
    const f = new Float32Array(1);
    const u = new Uint8Array(f.buffer);
    f[0] = Number.POSITIVE_INFINITY;
    f[0] -= f[0];
    return u[3];
  })();
  return {
    page: {
      url: location.href,
      referrer: document.referrer,
      visibility: document.visibilityState,
      secure: isSecureContext,
      crossOriginIsolated: window.crossOriginIsolated,
      at: new Date().toISOString(),
    },
    navigator: {
      userAgent: n.userAgent,
      appVersion: n.appVersion,
      platform: n.platform,
      vendor: n.vendor,
      productSub: n.productSub,
      language: n.language,
      languages: n.languages,
      cookieEnabled: n.cookieEnabled,
      doNotTrack: n.doNotTrack,
      globalPrivacyControl: n.globalPrivacyControl,
      hardwareConcurrency: n.hardwareConcurrency,
      deviceMemory: n.deviceMemory,
      maxTouchPoints: n.maxTouchPoints,
      pdfViewerEnabled: n.pdfViewerEnabled,
      webdriver: n.webdriver,
      onLine: n.onLine,
      brave: !!n.brave,
      plugins: [...(n.plugins ?? [])].map((p) => p.name),
      mimeTypes: [...(n.mimeTypes ?? [])].map((m) => m.type),
    },
    uaBrands: n.userAgentData?.brands,
    uaHints: await safe(() =>
      n.userAgentData?.getHighEntropyValues(["architecture", "bitness", "model", "platformVersion", "fullVersionList", "wow64", "formFactors"]),
    ),
    nanArch,
    screen: {
      width: screen.width,
      height: screen.height,
      availWidth: screen.availWidth,
      availHeight: screen.availHeight,
      colorDepth: screen.colorDepth,
      orientation: screen.orientation?.type,
      extended: screen.isExtended,
    },
    window: {
      inner: [innerWidth, innerHeight],
      outer: [outerWidth, outerHeight],
      position: [screenX, screenY],
      devicePixelRatio,
      visualViewport: visualViewport && [visualViewport.width, visualViewport.height, visualViewport.scale],
    },
    intl: {
      ...Intl.DateTimeFormat().resolvedOptions(),
      offset: new Date().getTimezoneOffset(),
    },
    media: Object.fromEntries(
      [
        "(prefers-color-scheme: dark)",
        "(prefers-reduced-motion: reduce)",
        "(prefers-contrast: more)",
        "(forced-colors: active)",
        "(pointer: coarse)",
        "(any-pointer: fine)",
        "(hover: hover)",
        "(display-mode: standalone)",
        "(color-gamut: p3)",
        "(dynamic-range: high)",
      ].map((q) => [q, matchMedia(q).matches]),
    ),
    connection: n.connection && {
      type: n.connection.type,
      effectiveType: n.connection.effectiveType,
      rtt: n.connection.rtt,
      downlink: n.connection.downlink,
      saveData: n.connection.saveData,
    },
    webgl: gl,
    webgpu: await safe(async () => {
      const adapter = await withTimeout(n.gpu?.requestAdapter() ?? Promise.resolve(null), 600);
      if (!adapter || adapter === "timeout") return adapter ?? null;
      const info = adapter.info ?? {};
      return { vendor: info.vendor, architecture: info.architecture, description: info.description, fallback: adapter.isFallbackAdapter ?? info.isFallbackAdapter };
    }),
    voices,
    storage: await safe(async () => ({ ...(await n.storage?.estimate()), persisted: await n.storage?.persisted?.() })),
    permissions: await safe(async () =>
      Object.fromEntries(
        await Promise.all(
          ["notifications", "geolocation", "camera", "microphone", "persistent-storage"].map(async (name) => [
            name,
            await n.permissions?.query({ name }).then((p) => p.state, () => "unsupported"),
          ]),
        ),
      ),
    ),
    features: {
      webAssembly: typeof WebAssembly,
      worker: typeof Worker,
      sharedWorker: typeof SharedWorker,
      serviceWorker: "serviceWorker" in n,
      compressionStream: typeof CompressionStream,
      decompressionStream: typeof DecompressionStream,
      subtleCrypto: !!crypto.subtle,
      sharedArrayBuffer: typeof SharedArrayBuffer,
      offscreenCanvas: typeof OffscreenCanvas,
    },
    performance: {
      memory: performance.memory && {
        limit: performance.memory.jsHeapSizeLimit,
        total: performance.memory.totalJSHeapSize,
        used: performance.memory.usedJSHeapSize,
      },
      navigation: performance.getEntriesByType?.("navigation")?.[0]?.type,
      sincePageLoad: Math.round(performance.now()),
    },
    htmlAttributes: document.documentElement.getAttributeNames(),
    extraGlobals,
    errorStack: new Error("probe").stack?.slice(0, 600),
  };
};

const categorize = (widgetError, r, agent) => {
  const code = widgetError?.code;
  if (code === "instr_blocked") return "automation";
  if (code === "instr_natives_tampered") return "tamper";
  if (code === "instr_csp_blocked") return "site";
  if (code) return "unfinished";
  if (!r) return "unfinished";
  if (!r.valid) {
    if (r.reason === "instr_automated_browser") return (r.blockedBy ?? []).some((id) => TAMPER.has(id)) ? "tamper" : "automation";
    if (r.reason === "instr_automated_interaction") return "automation";
    if (["instr_host_unreachable", "instr_isolated"].includes(r.reason)) return "site";
    if (r.reason === "failed_challenge") return "tamper";
    return "unfinished";
  }
  if (agent?.detected) return "agent";
  return null;
};

const CHECK_LIMIT = 25000;
const CLOCK_STEP = 250;

const runCheck = () =>
  new Promise((resolve) => {
    let redeemBody = null;
    let settled = false;
    const began = performance.now();
    const progress = { visibleMs: 0, hiddenMs: 0 };
    const steps = [];
    const step = (name) => steps.push([name, Math.round(performance.now() - began)]);
    const finish = (out) => {
      if (settled) return;
      settled = true;
      clearInterval(clock);
      widget.remove();
      if (window.CAP_CUSTOM_FETCH === mine) window.CAP_CUSTOM_FETCH = prev;
      resolve({ ...out, progress: { ...progress, steps } });
    };
    const prev = window.CAP_CUSTOM_FETCH;
    const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
    const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    const mine = async (url, options) => {
      if (!url.startsWith(ENDPOINT)) return prev ? prev(url, options) : fetch(url, options);
      if (url.split("?")[0].endsWith("challenge")) {
        step("challenge");
        return json({
          challenge: Array.from({ length: 4 }, () => [hex(16), hex(2)]),
          token: "",
          expires: Date.now() + 600000,
          ...(await instrumentationFor("check")),
        });
      }
      try {
        redeemBody = JSON.parse(options?.body ?? "{}");
      } catch {}
      step("redeem");
      setTimeout(() => finish({ redeemBody }), 0);
      return json({ success: true, token: "", expires: Date.now() + 3600000 });
    };
    window.CAP_CUSTOM_FETCH = mine;
    cleanups.push(() => {
      if (window.CAP_CUSTOM_FETCH === mine) window.CAP_CUSTOM_FETCH = prev;
    });

    const widget = document.createElement("cap-widget");
    widget.setAttribute("data-cap-api-endpoint", ENDPOINT);
    widget.style.display = "none";
    let percent = -25;
    widget.addEventListener("progress", (e) => {
      if (e.detail?.progress < percent + 25) return;
      percent = e.detail.progress;
      step(`progress ${Math.round(percent)}`);
    });
    widget.addEventListener("error", (e) => finish({ widgetError: { code: e.detail?.code, message: e.detail?.message } }));
    hostEl.value.appendChild(widget);
    cleanups.push(() => widget.remove());

    let last = performance.now();
    const clock = setInterval(() => {
      const now = performance.now();
      const passed = Math.round(now - last);
      last = now;
      if (document.hidden) {
        progress.hiddenMs += passed;
        return;
      }
      progress.visibleMs += Math.min(passed, CLOCK_STEP * 2);
      if (progress.visibleMs >= CHECK_LIMIT)
        finish({ widgetError: { code: "page_timeout", message: `No result within ${CHECK_LIMIT / 1000} seconds` } });
    }, CLOCK_STEP);
    cleanups.push(() => clearInterval(clock));

    customElements
      .whenDefined("cap-widget")
      .then(() => {
        step("solve");
        return widget.solve();
      })
      .catch(() => {});
  });

const readWidgetContext = () => {
  const m = location.hash.match(/(?:^#|&)r=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    const ctx = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    history.replaceState(history.state, "", location.pathname + location.search);
    return ctx;
  } catch {
    return { raw: m[1].slice(0, 8000) };
  }
};

const verdict = async () => {
  const out = await runCheck();
  const evaluation = out.redeemBody?.instr ? await evaluateInstr(out.redeemBody.instr, "check").catch(() => null) : null;
  const r = evaluation?.result ?? null;
  const agent = evaluation?.agent ?? null;
  const cat = categorize(out.widgetError, r, agent);
  if (!cat) return { cat };
  const names = await signalNames().catch(() => ({ checks: new Map(), agents: new Map() }));
  const failedIds = [
    ...(r?.blockedBy ?? []),
    ...(Array.isArray(r?.checks) ? r.checks : []).filter((c) => c?.passed === false).map((c) => c.id),
  ].filter((id, i, all) => id !== "cdp_console_trap" && all.indexOf(id) === i);
  const agentLabel = agent?.detected ? (names.agents.get(agent.name) ?? agent.name) : null;
  agentName.value = agent?.detected ? plainAgent(agent.name, agentLabel) : null;
  noticed.value = [
    ...(agentLabel ? [{ id: "agent", name: agentLabel }] : []),
    ...failedIds.map((id) => ({ id, name: names.checks.get(id) ?? id })),
  ];
  category.value = cat;
  phase.value = "failed";
  return { cat, out, evaluation, r, agent, failedIds };
};

const checkAgain = async () => {
  if (rechecking.value) return;
  rechecking.value = true;
  try {
    const { cat } = await verdict();
    if (!cat) phase.value = "passed";
  } finally {
    rechecking.value = false;
  }
};

const probeNatives = () =>
  new Promise((resolve) => {
    const frame = document.createElement("iframe");
    const nonce = Math.random().toString(36).slice(2);
    const done = (v) => {
      removeEventListener("message", onMessage);
      frame.remove();
      resolve(v);
    };
    const onMessage = (e) => {
      if (e.source === frame.contentWindow && e.data?.nonce === nonce) done(e.data.result);
    };
    addEventListener("message", onMessage);
    setTimeout(() => done(null), 3000);
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.style.cssText = "position:absolute;width:1px;height:1px;top:-9999px;left:-9999px;border:none;opacity:0;";
    frame.srcdoc = `<!DOCTYPE html><html><body><script>(function(){var r={tampered:[],files:[],evalError:null,functionError:null,error:null};try{var fts=Function.prototype.toString;var items=[["Function.prototype.toString",fts],["Reflect.apply",Reflect.apply],["String.prototype.indexOf",String.prototype.indexOf],["Object.keys",Object.keys],["Array.isArray",Array.isArray],["Array.prototype.sort",Array.prototype.sort],["Array.prototype.slice",Array.prototype.slice],["Array.prototype.indexOf",Array.prototype.indexOf],["Array.prototype.push",Array.prototype.push],["String.prototype.charCodeAt",String.prototype.charCodeAt],["String.fromCharCode",String.fromCharCode],["Number.prototype.toString",Number.prototype.toString],["Object.freeze",Object.freeze],["Object.defineProperty",Object.defineProperty],["Performance.prototype.now",Performance.prototype.now],["JSON.parse",JSON.parse],["Math.round",Math.round],["Math.max",Math.max],["Math.min",Math.min],["eval",eval],["Function",Function],["EvalError",EvalError],["Event.prototype.timeStamp",Object.getOwnPropertyDescriptor(Event.prototype,"timeStamp").get]];for(var i=0;i<items.length;i++){var f=items[i][1],s=null;try{s=typeof f==="function"?String(fts.call(f)):typeof f}catch(x){s="toString threw: "+x}if(typeof s!=="string"||s.indexOf("[native code]")<=0)r.tampered.push({name:items[i][0],source:String(s).slice(0,200)})}{var gt=function(o,k){var d=o&&Object.getOwnPropertyDescriptor(o,k);return d&&d.get};var calls=items.concat([["",Date.prototype.getTimezoneOffset],["",Intl.DateTimeFormat.prototype.resolvedOptions],["",gt(Navigator.prototype,"userAgent")],["",gt(Navigator.prototype,"languages")],["",gt(Navigator.prototype,"hardwareConcurrency")],["",HTMLCanvasElement.prototype.toDataURL],["",CanvasRenderingContext2D.prototype.getImageData],["",window.WebGLRenderingContext&&WebGLRenderingContext.prototype.getParameter],["",Element.prototype.attachShadow],["",XMLHttpRequest.prototype.open]]);var add=function(u){var m=/(?:chrome|moz|safari-web)-extension:\\/\\/[^\\s:)]+/.exec(String(u||""));if(m&&r.files.length<6&&r.files.indexOf(m[0])<0)r.files.push(m[0].slice(0,160))};var own=Object.getOwnPropertyDescriptor(Error,"prepareStackTrace");try{Error.prepareStackTrace=function(e,c){try{c.forEach(function(k){add(k.getFileName());add(k.getScriptNameOrSourceURL())})}catch(x){}return String(e)};for(var j=0;j<calls.length;j++){try{if(calls[j][1])calls[j][1].call({})}catch(x){try{add(x.stack);add(x.fileName)}catch(y){}}}}finally{if(own)Object.defineProperty(Error,"prepareStackTrace",own);else delete Error.prepareStackTrace}}try{(0,eval)("0")}catch(x){r.evalError=String(x).slice(0,200)}try{Function("")}catch(x){r.functionError=String(x).slice(0,200)}}catch(x){r.error=String(x).slice(0,200)}parent.postMessage({nonce:${JSON.stringify(nonce)},result:r},"*")})()</scr${"ipt"}></body></html>`;
    document.body.appendChild(frame);
  });

const scanExtensions = async () => {
  if (!(window.chrome || navigator.userAgentData)) return [];
  const { default: list } = await import("../troubleshootExtensions.json");
  const found = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 20 }, async () => {
      while (next < list.length) {
        const [id, name, file] = list[next++];
        try {
          await fetch(`chrome-extension://${id}/${file}`, { cache: "no-store" });
          found.push({ id, name });
        } catch {}
      }
    }),
  );
  return found.map((e) => ({ ...e, via: "resource" }));
};

onMounted(async () => {
  signalNames().catch(() => {});
  const started = performance.now();
  const widgetContext = readWidgetContext();
  const external = (url) => {
    try {
      return /^https?:\/\//i.test(url) && new URL(url).host !== location.host;
    } catch {
      return false;
    }
  };
  let stored = null;
  try {
    stored = sessionStorage.getItem("cap-troubleshoot-from");
  } catch {}
  fromUrl.value = [widgetContext?.from, stored, document.referrer].find(external) ?? null;
  const reference = widgetContext?.server?.reference;
  if (/^[0-9a-f-]{36}$/.test(reference)) siteReference.value = reference;
  try {
    if (fromUrl.value) sessionStorage.setItem("cap-troubleshoot-from", fromUrl.value);
  } catch {}
  setup.value = guessSetup();
  {
    const { os, deviceType } = setup.value;
    const short = Math.min(screen.width, screen.height);
    const long = Math.max(screen.width, screen.height);
    const ios = ["iOS", "iPadOS"].includes(os) ? IOS_SCREENS[`${short}x${long}@${Math.round(devicePixelRatio)}`] : null;
    form.value.device = ios || (deviceType === "computer" && t.value.computers[os]) || "";
    deviceGuessed.value = Boolean(form.value.device);
  }
  navigator.userAgentData
    ?.getHighEntropyValues(["model"])
    .then(({ model }) => {
      if (!model || !/Android/.test(navigator.userAgent) || editingDevice.value) return;
      form.value.device = model;
      deviceGuessed.value = true;
    })
    .catch(() => {});
  const domDone = new Promise((resolve) => {
    const found = new Set();
    const unknown = new Set();
    const selectorText = domSignatures.map(([, selector]) => selector).join(",");
    const scan = () => {
      for (const [name, selector] of domSignatures) {
        if (!found.has(name) && document.querySelector(selector)) found.add(name);
      }
      const roots = [document.documentElement, document.body].filter(Boolean);
      for (const el of roots) {
        for (const attr of el.getAttributeNames()) {
          if (attr.startsWith("data-") && !attr.startsWith("data-v-") && !selectorText.includes(attr)) unknown.add(attr.slice(0, 48));
        }
      }
      for (const el of document.querySelectorAll("*")) {
        const stray = el.parentElement === document.documentElement && !["head", "body"].includes(el.localName) && !el.matches("iframe[srcdoc]");
        if (!stray && (!el.localName.includes("-") || el.localName === "cap-widget")) continue;
        if (!el.matches(selectorText)) unknown.add(el.localName.slice(0, 48));
      }
    };
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        scan();
      });
    });
    observer.observe(document.documentElement, { attributes: true, childList: true, subtree: true });
    scan();
    const stopTimer = setTimeout(() => {
      observer.disconnect();
      scan();
      resolve({ found: [...found].map((name) => ({ id: null, name, via: "dom" })), unknown: [...unknown].slice(0, 20) });
    }, 3500);
    cleanups.push(() => {
      clearTimeout(stopTimer);
      observer.disconnect();
    });
  });
  domDone.then(({ found, unknown }) => {
    domUnknown.value = unknown;
    extensions.value = found;
  });
  const { cat, out, evaluation, r, agent, failedIds } = await verdict();

  if (!cat) {
    const server = widgetContext?.server;
    phase.value =
      ["missing_endpoint", "challenge_unsupported", "network_error"].includes(widgetContext?.code) ||
      server?.instrFailure?.error === "csp_blocked" ||
      ["instr_csp_blocked", "instr_isolated", "instr_host_unreachable", "instr_widget_outdated"].includes(server?.reason)
        ? "siteFault"
        : ["rule", "signal"].includes(server?.reason)
          ? "siteRule"
          : "passed";
    return;
  }

  report.value = { state: "sending", id: null };
  const failedAt = performance.now();
  const nativesDone = probeNatives().catch(() => null);
  const stackDone = nativesDone.then(async (natives) => {
    const ids = new Set((natives?.files ?? []).map((file) => /^chrome-extension:\/\/([a-p]{32})\//.exec(file)?.[1]).filter(Boolean));
    if (!ids.size) return [];
    const { default: list } = await import("../troubleshootExtensions.json");
    return list.filter(([id]) => ids.has(id)).map(([id, name]) => ({ id, name, via: "stack" }));
  });
  const extensionsDone = Promise.all([stackDone.catch(() => []), scanExtensions().catch(() => []), domDone]).then(([stack, resource, { found }]) => {
    const merged = [...stack, ...found, ...resource].filter((e, i, all) => all.findIndex((other) => other.name === e.name) === i);
    extensions.value = merged;
    return merged;
  });
  const payload = {
    reason: out.widgetError?.code ?? r?.reason ?? (agent?.detected ? "behavior_agent" : "unknown"),
    category: cat,
    blockedBy: failedIds,
    agent: agent?.detected ? agent.name : null,
    referrer: widgetContext?.from ?? (document.referrer || null),
    widgetContext,
    checkMs: Math.round(performance.now() - started),
    widgetError: out.widgetError ?? null,
    verdict: r && { valid: r.valid, reason: r.reason ?? null, riskFlags: r.riskFlags ?? [], checks: r.checks ?? null },
    failed: (r?.checks ?? []).filter((c) => !c.passed).map((c) => [c.id, `${c.detail ?? ""}`.slice(0, 200)]),
    runs: r?.runs ?? null,
    progress: out.progress,
    agentSummary: agent,
    telemetry: await collect().catch((e) => ({ error: `${e?.message ?? e}` })),
    instr: evaluation?.sent ?? null,
    nativesProbe: await nativesDone,
    domUnknown: await Promise.race([domDone.then(({ unknown }) => unknown), new Promise((r) => setTimeout(() => r(null), Math.max(0, 4000 - (performance.now() - started))))]),
    extensions: await Promise.race([extensionsDone, new Promise((r) => setTimeout(() => r(null), Math.max(0, 10000 - (performance.now() - failedAt))))]),
  };
  sent.value = payload;
  try {
    const res = await fetch(REPORT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    report.value = res.ok && data.id ? { state: "sent", id: data.id } : { state: "failed", id: null };
  } catch {
    report.value = { state: "failed", id: null };
  }
});

onBeforeUnmount(() => {
  for (const fn of cleanups) fn();
});
</script>



<template>
  <main class="ts" :data-kind="kind">
    <div ref="hostEl" class="ts-host" aria-hidden="true"></div>
    <div class="ts-page">
      <nav class="ts-nav">
                <a v-if="fromUrl" class="ts-back" :href="fromUrl" :aria-label="fromHost ? t.backTo.replace('{host}', fromHost) : t.back">
                  <svg class="ts-back-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
                  <img
                    v-if="fromHost && favicon"
                    class="ts-favicon"
                    :src="favicon"
                    alt=""
                    width="16"
                    height="16"
                    referrerpolicy="no-referrer"
                    @error="skipFavicon"
                  />
                  <span>{{ fromHost ?? t.back }}</span>
                </a>
                <button v-else type="button" class="ts-back" @click="goBack">
                  <svg class="ts-back-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
                  <span>{{ t.back }}</span>
                </button>
                <a class="ts-protected" :href="localeIndex === 'root' ? '/' : `/${localeIndex}/`" target="_blank" rel="noopener">{{ t.protectedBy }}</a>
              </nav>

      <div class="ts-layout" :class="{ 'has-card': steps.length || phase === 'checking' }">
        <div class="ts-main">
          <div class="ts-chain" aria-hidden="true">
            <template v-for="(item, i) in chain" :key="i">
              <span v-if="i" class="ts-link"></span>
              <span class="ts-node" :data-state="item.state">
                <span class="ts-node-icon" :style="item.icon === 'agent' && agentLogo ? { color: agentLogo.color } : null">
                  <svg v-if="item.icon === 'you'" class="ts-glyph" viewBox="0 0 24 24"><circle cx="12" cy="9" r="3.6" /><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" /></svg>
                  <svg v-else-if="item.icon === 'browser'" class="ts-glyph" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="3" /><path d="M3.5 9.5h17" /></svg>
                  <svg v-else-if="item.icon === 'agent' && agentLogo" class="ts-brand" viewBox="0 0 24 24"><path :d="agentLogo.path" /></svg>
                  <svg v-else-if="item.icon === 'agent' || item.icon === 'program'" class="ts-glyph" viewBox="0 0 24 24">
                    <rect x="5" y="8.5" width="14" height="10" rx="2.5" />
                    <path d="M12 8.5V5.5" />
                    <path d="M9.5 12.5v1.5m5-1.5v1.5" />
                  </svg>
                  <img v-else-if="item.icon === 'cap'" class="ts-site-img" src="/logo-small.webp" alt="" width="32" height="32" />
                  <img
                    v-else-if="item.icon === 'site' && fromHost && favicon"
                    class="ts-site-img ts-site-favicon"
                    :src="favicon"
                    alt=""
                    width="32"
                    height="32"
                    referrerpolicy="no-referrer"
                    @error="skipFavicon"
                  />
                  <svg v-else class="ts-glyph" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="8.5" />
                    <path d="M3.5 12h17M12 3.5c2.3 2.3 3.4 5.2 3.4 8.5s-1.1 6.2-3.4 8.5c-2.3-2.3-3.4-5.2-3.4-8.5s1.1-6.2 3.4-8.5Z" />
                  </svg>
                  <span v-if="item.state" class="ts-badge">
                    <svg v-if="item.state === 'ok'" viewBox="0 0 24 24"><path d="m6.5 12.5 3.6 3.6 7.4-8.2" /></svg>
                    <svg v-else-if="item.state === 'bad'" viewBox="0 0 24 24"><path d="M12 7v6" /><path d="M12 16.8v.2" /></svg>
                    <svg v-else-if="item.state === 'wait'" viewBox="0 0 24 24"><path d="M12 7.5V12l3 2" /></svg>
                    <svg v-else class="ts-spin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" /></svg>
                  </span>
                </span>
                <span class="ts-node-label" :title="item.title ?? item.label">{{ item.label }}</span>
              </span>
            </template>
          </div>

          <section class="ts-hero" role="status" aria-live="polite">
            <h1 class="ts-headline"><template v-for="(part, i) in headline" :key="i"><span v-if="part.host" class="ts-headline-host">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></h1>
            <p v-if="lead" class="ts-lead">{{ lead }}</p>
            <template v-if="shownExtensions.length">
              <p id="ts-ext-label" class="ts-ext-label">{{ t.extensionsNoticed }}</p>
              <ul class="ts-exts" role="list" aria-labelledby="ts-ext-label">
                <li v-for="e in shownExtensions" :key="e.name" class="ts-ext">
                  <img v-if="e.icon" class="ts-ext-icon" :src="e.icon" alt="" width="24" height="24" @error="iconless.add(e.name)" />
                  <svg v-else class="ts-ext-icon ts-ext-puzzle" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M10 5.5a2 2 0 1 1 4 0V7h3a1.5 1.5 0 0 1 1.5 1.5V11H17a2 2 0 1 0 0 4h1.5v3a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 18v-3H7a2 2 0 1 0 0-4H5.5V8.5A1.5 1.5 0 0 1 7 7h3Z" />
                  </svg>
                  <span>{{ e.name }}</span>
                </li>
              </ul>
            </template>
          </section>

        </div>

        <aside v-if="steps.length" class="ts-card">
          <div class="ts-card-body">
          <h2 class="ts-card-title">{{ t.whatToDo }}</h2>
          <ol class="ts-steps" role="list">
                  <li v-for="(step, i) in steps" :key="i" class="ts-step" :style="{ '--d': `${i * 220}ms` }">
                    <span class="ts-num" aria-hidden="true">{{ i + 1 }}</span>
                    <div class="ts-step-main">
                      <p class="ts-step-text">
                        {{ step.text }}<span v-if="step.keysLabel" class="ts-sr"> {{ step.keysLabel }}</span>
                      </p>
                      <p v-if="step.hint" class="ts-hint">{{ step.hint }}</p>
                      <div v-if="step.copy" class="ts-url">
                        <img
                          v-if="favicon"
                          class="ts-favicon"
                          :src="favicon"
                          alt=""
                          width="16"
                          height="16"
                          referrerpolicy="no-referrer"
                          @error="skipFavicon"
                        />
                        <span class="ts-url-text">{{ urlText }}</span>
                        <button type="button" class="ts-primary ts-tonal" @click="copyLink">
                          <span class="ts-swap" aria-hidden="true"><CopyCheck :copied="copied" :size="18" :stroke-width="2" /></span>
                          <span>{{ copied ? t.copied : t.copy }}</span>
                        </button>
                      </div>
                      <a v-else-if="step.back" class="ts-primary big ts-step-action" :href="fromUrl">
                        <svg class="ts-btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
                        <span>{{ t.back }}</span>
                      </a>
                      <div v-else-if="step.illo" class="ts-illo" aria-hidden="true">
                        <div v-if="step.illo === 'keys'" class="ts-illo-keys">
                          <kbd v-for="key in step.keys" :key="key">{{ key }}</kbd>
                        </div>
                        <div v-else-if="step.illo === 'address'" class="ts-win" :class="{ incog: step.incog }">
                          <div class="ts-win-bar">
                            <svg class="ts-win-nav" viewBox="0 0 24 24"><path d="m14.5 6-6 6 6 6" /></svg>
                            <svg class="ts-win-nav" viewBox="0 0 24 24"><path d="m9.5 6 6 6-6 6" /></svg>
                            <span class="ts-win-addr"><span class="ts-win-url">{{ urlText }}</span><span class="ts-caret"></span></span>
                            <kbd class="ts-win-enter ts-target">↵<svg class="ts-cursor" viewBox="0 0 24 24"><path d="M6 3.5v15.2l4.1-3.9 2.6 5.7 2.6-1.2-2.6-5.6h5.6Z" /></svg></kbd>
                          </div>
                          <div class="ts-win-body"><svg v-if="step.incog" class="ts-incog" viewBox="0 0 24 24"><path d="M3.5 11.5h17M7 11.5 8.6 6h6.8l1.6 5.5" /><circle cx="8" cy="16.5" r="2.5" /><circle cx="16" cy="16.5" r="2.5" /><path d="M10.5 16.5h3" /></svg></div>
                        </div>
                        <div v-else-if="step.illo === 'newTab'" class="ts-win">
                          <div class="ts-strip">
                            <span class="ts-tab"><span class="ts-dot"></span><span class="ts-bar"></span></span>
                            <span class="ts-plus ts-target"><svg viewBox="0 0 24 24"><path d="M12 6.5v11M6.5 12h11" /></svg><svg class="ts-cursor" viewBox="0 0 24 24"><path d="M6 3.5v15.2l4.1-3.9 2.6 5.7 2.6-1.2-2.6-5.6h5.6Z" /></svg></span>
                          </div>
                          <div class="ts-win-body"></div>
                        </div>
                        <div v-else-if="step.illo === 'tabs'" class="ts-win">
                          <div class="ts-strip">
                            <span v-for="n in 3" :key="n" class="ts-tab" :class="{ closing: n > 1 }">
                              <span class="ts-dot"></span><span class="ts-bar"></span>
                              <span class="ts-x" :class="{ 'ts-target': n === 2 }"
                                ><svg viewBox="0 0 24 24"><path d="m7.5 7.5 9 9m0-9-9 9" /></svg><template v-if="n === 2"><svg class="ts-cursor" viewBox="0 0 24 24"><path d="M6 3.5v15.2l4.1-3.9 2.6 5.7 2.6-1.2-2.6-5.6h5.6Z" /></svg></template></span
                              >
                            </span>
                          </div>
                          <div class="ts-win-body"></div>
                        </div>
                        <div v-else-if="step.illo === 'chromeMenu'" class="ts-menu-wrap">
                          <span class="ts-kebab"><svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="18" r="1.6" /></svg></span>
                          <span class="ts-menu">
                            <span class="ts-menu-row"><span class="ts-bar"></span></span>
                            <span class="ts-menu-row ts-menu-hit ts-target"><svg class="ts-incog" viewBox="0 0 24 24"><path d="M3.5 11.5h17M7 11.5 8.6 6h6.8l1.6 5.5" /><circle cx="8" cy="16.5" r="2.5" /><circle cx="16" cy="16.5" r="2.5" /><path d="M10.5 16.5h3" /></svg><span>{{ t.illo.incognitoItem }}</span><svg class="ts-cursor" viewBox="0 0 24 24"><path d="M6 3.5v15.2l4.1-3.9 2.6 5.7 2.6-1.2-2.6-5.6h5.6Z" /></svg></span>
                            <span class="ts-menu-row"><span class="ts-bar"></span></span>
                          </span>
                        </div>
                        <div v-else-if="step.illo === 'iosTabs'" class="ts-ios">
                          <svg class="ts-ios-plus" viewBox="0 0 24 24"><path d="M12 6.5v11M6.5 12h11" /></svg>
                          <span class="ts-ios-seg">
                            <span class="ts-ios-hit ts-target">{{ t.illo.private }}<svg class="ts-cursor" viewBox="0 0 24 24"><path d="M6 3.5v15.2l4.1-3.9 2.6 5.7 2.6-1.2-2.6-5.6h5.6Z" /></svg></span>
                            <span class="ts-bar"></span>
                          </span>
                          <span class="ts-bar ts-ios-done"></span>
                        </div>
                        <div v-else-if="step.illo === 'widget'" class="ts-widget">
                          <span class="ts-widget-box ts-target"><svg class="ts-cursor" viewBox="0 0 24 24"><path d="M6 3.5v15.2l4.1-3.9 2.6 5.7 2.6-1.2-2.6-5.6h5.6Z" /></svg></span>
                          <span class="ts-widget-label">{{ t.illo.verify }}</span>
                          <span class="ts-widget-brand">Cap</span>
                        </div>
                      </div>
                    </div>
                  </li>
                </ol>

          </div>
          <div v-if="footNote" class="ts-card-foot">
            <p>{{ footNote }}</p>
            <button type="button" class="ts-ghost" :aria-busy="rechecking" @click="checkAgain">
              <svg class="ts-btn-icon ts-recheck-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9" /><path d="M19.5 4v5h-5" /></svg>
              <span>{{ t.checkAgain }}</span>
            </button>
          </div>
        </aside>

        <div v-if="phase === 'failed' || (siteReference && phase !== 'checking')" class="ts-extra">
          <div v-if="why" class="ts-why-slot">
            <p class="ts-why">{{ why }}</p>
          </div>
          <div v-if="siteReference" class="ts-site-ref">
            <p id="ts-site-ref-label">{{ fill(t.siteReference) }}</p>
            <div class="ts-url" role="group" aria-labelledby="ts-site-ref-label">
              <code class="ts-url-text">{{ siteReference }}</code>
              <button type="button" class="ts-primary ts-tonal" @click="copyReference">
                <span class="ts-swap" aria-hidden="true"><CopyCheck :copied="referenceCopied" :size="18" :stroke-width="2" /></span>
                <span>{{ referenceCopied ? t.copied : t.copyCode }}</span>
              </button>
            </div>
          </div>
          <Transition name="ts-rise">
            <div v-if="phase === 'failed'" class="ts-more">
              <details class="ts-disclosure" @toggle="syncRows($event.target)">
                <summary @click="toggleDisclosure">
                  <span>{{ askLabel }}</span>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
                </summary>
                <div class="ts-disclosure-body">
                  <p>{{ ["site", "unfinished"].includes(category) ? t.askBodyPlain : t.askBody }}</p>
                  <p v-if="report.state === 'failed'" class="ts-quiet">
                    {{ t.reportFailed }}
                    <a href="https://github.com/tiagozip/cap/issues/new" target="_blank" rel="noopener">{{ t.reportManual }}</a>
                  </p>
                  <p v-else-if="formState === 'sent'" class="ts-form-done" role="status">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 12.5 3.2 3.2L17 9" /></svg>
                    {{ t.formSent }}
                  </p>
                  <form v-else class="ts-form" @submit.prevent="sendDetails">
                    <label class="ts-field">
                      <span>{{ t.fNote }}</span>
                      <textarea v-model="form.note" rows="3" maxlength="2000"></textarea>
                    </label>
                    <label class="ts-field">
                      <span>{{ t.fNetwork }}</span>
                      <span class="ts-select">
                        <select v-model="form.network">
                          <option value="" disabled>{{ t.choose }}</option>
                          <option v-for="(label, key) in t.networks" :key="key" :value="key">{{ label }}</option>
                        </select>
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>
                      </span>
                    </label>
                    <p v-if="deviceGuessed && !editingDevice" class="ts-device-line">
                      <span>{{ t.deviceIs.replace("{device}", form.device) }}</span>
                      <button type="button" class="ts-text-btn" @click="editDevice">{{ t.change }}</button>
                    </p>
                    <label v-else class="ts-field">
                      <span>{{ t.fDevice }}</span>
                      <input ref="deviceInput" v-model="form.device" type="text" maxlength="120" :placeholder="t.fDeviceHint" autocomplete="off" />
                    </label>
                    <div class="ts-form-foot">
                      <button type="submit" class="ts-primary ts-submit" :aria-busy="formState === 'sending'" :disabled="formState === 'sending'">
                        <span class="ts-submit-label">{{ ["site", "unfinished"].includes(category) ? t.sendPlain : t.send }}</span>
                        <svg v-if="formState === 'sending'" class="ts-spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" /></svg>
                      </button>
                      <span class="ts-sr" role="status">{{ formState === "sending" ? t.sending : "" }}</span>
                      <p v-if="formState === 'failed'" class="ts-form-error" role="alert">{{ t.formFailed }}</p>
                    </div>
                  </form>
                </div>
              </details>
              <details class="ts-disclosure" @toggle="syncRows($event.target)">
                <summary @click="toggleDisclosure">
                  <span>{{ t.technical }}</span>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
                </summary>
                <div class="ts-disclosure-body ts-tech">
                  <p v-if="report.id" class="ts-ref">
                    {{ t.reportId.replace("{id}", report.id) }}
                    <button type="button" class="ts-copy-id" :aria-label="idCopied ? t.copied : t.copyId" @click="copyId">
                      <CopyCheck :copied="idCopied" :size="14" :stroke-width="1.8" />
                    </button>
                  </p>
                  <ul v-if="noticed.length" class="ts-list">
                    <li v-for="n in noticed" :key="n.id">{{ n.name }}</li>
                  </ul>
                  <template v-if="extensions?.length">
                    <p class="ts-tech-label">{{ t.extensionsFound }}</p>
                    <ul class="ts-list">
                      <li v-for="e in extensions" :key="e.name">{{ e.name }}</li>
                    </ul>
                  </template>
                  <template v-if="domUnknown.length">
                    <p class="ts-tech-label">{{ t.domUnknown }}</p>
                    <ul class="ts-list">
                      <li v-for="name in domUnknown" :key="name">{{ name }}</li>
                    </ul>
                  </template>
                  <template v-if="sent">
                    <p class="ts-tech-label">{{ t.sentLabel }}</p>
                    <pre>{{ sentJson }}</pre>
                  </template>
                  <a class="ts-owners" :href="ownersLink">{{ t.owners }}</a>
                </div>
              </details>
            </div>
          </Transition>
        </div>
        <div v-else-if="phase === 'checking'" class="ts-extra" aria-hidden="true"></div>
      </div>

    </div>
  </main>
</template>

<style scoped>
:global(html:has(.ts)) {
  color-scheme: light dark;
  background: #f2f2f1;
  scrollbar-color: #cfcfcc #f2f2f1;
}

.ts {
  --page: #f2f2f1;
  --surface: #ffffff;
  --layer: #f8f8f7;
  --card-shadow: inset 0 0 0 0.5px rgb(23 23 22 / 0.05), inset 0 0 3px rgb(23 23 22 / 0.035), inset 0 0 14px rgb(23 23 22 / 0.025);
  --bg: var(--page);
  --border: #e3e3e1;
  --border-strong: #cfcfcc;
  --fill: #ededeb;
  --fill-hover: #e4e4e2;
  --step-fill: #ececea;
  --step-fill-hover: #e2e2e0;
  --ink: #171716;
  --soft: #4a4a47;
  --muted: #666663;
  --accent: #2563eb;
  --accent-hover: #1d4ed8;
  --on-accent: #ffffff;
  --ok: #16a34a;
  --bad: #e5566c;
  --on-bad: #ffffff;
  --wait: #d97706;
  --on-wait: #ffffff;
  --error: #c81e1e;
  --incog-bg: #1f211e;
  --incog-bar: #2d302c;
  --incog-ink: #e9ebe7;
  --incog-muted: #9a9f97;
  min-height: 100dvh;
  background: var(--bg);
  color: var(--ink);
  scrollbar-color: var(--border-strong) transparent;
  font: 400 16px/24px Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
  font-optical-sizing: auto;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

@media (prefers-color-scheme: dark) {
  :global(html:has(.ts)) {
    background: #10120f;
    scrollbar-color: #383b36 #10120f;
  }

  .ts {
    --page: #10120f;
    --surface: #191b18;
    --layer: #141613;
    --card-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05), inset 0 0 0 0.5px rgb(255 255 255 / 0.05), inset 0 0 14px rgb(255 255 255 / 0.025);
    --border: #272a26;
    --border-strong: #383b36;
    --fill: #20231f;
    --fill-hover: #2a2d29;
    --step-fill: #2b2e2a;
    --step-fill-hover: #343732;
    --ink: #eceeea;
    --soft: #bcbfb8;
    --muted: #969b93;
    --accent: #3b7cf5;
    --accent-hover: #5590f7;
    --on-accent: #ffffff;
    --ok: #4ade80;
    --bad: #e8697c;
    --on-bad: #ffffff;
    --wait: #f59e0b;
    --on-wait: #1c1100;
    --error: #f87171;
    --incog-bg: #0a0b09;
    --incog-bar: #1c1e1b;
    --incog-ink: #e9ebe7;
    --incog-muted: #8d9289;
  }

  .ts-favicon,
  .ts-site-favicon {
    box-sizing: border-box;
    padding: 2px;
    border-radius: 5px;
    background: #ffffff;
  }




}

.ts-page {
  box-sizing: border-box;
  width: 100%;
  max-width: 1180px;
  margin: 0 auto;
  padding: 16px 20px 40px;
}

.ts-layout {
  display: grid;
  gap: 36px;
}

.ts-main,
.ts-extra,
.ts-card {
  min-width: 0;
  max-width: 620px;
}

.ts-extra:empty {
  display: none;
}

.ts-chain {
  display: flex;
  align-items: flex-start;
  width: fit-content;
  max-width: 100%;
  margin: 0 auto 24px;
}

.ts-node {
  display: grid;
  justify-items: center;
  flex: none;
  width: 88px;
  text-align: center;
}

.ts-node-icon {
  --outline: var(--border-strong);
  --fill: var(--bg);
  position: relative;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  color: var(--ink);
}

.ts-node-icon::before,
.ts-badge::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: inherit;
  background: var(--outline);
}

.ts-node-icon::after,
.ts-badge::after {
  content: "";
  position: absolute;
  inset: 1px;
  z-index: 1;
  border-radius: 13px;
  background: var(--fill);
}

.ts-node-icon > :not(.ts-badge) {
  position: relative;
  z-index: 2;
}

.ts-badge > svg {
  position: relative;
  z-index: 3;
}

.ts-glyph {
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ts-brand {
  width: 24px;
  height: 24px;
  fill: currentColor;
}

.ts-site-img {
  width: 24px;
  height: 24px;
  border-radius: 5px;
}

.ts-badge {
  position: absolute;
  right: -9px;
  bottom: -9px;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: var(--on-status);
}

.ts-badge::after {
  inset: 2.5px;
  z-index: 2;
  border-radius: 50%;
  background: var(--status);
  box-shadow: 0 0 0 1.5px var(--fill);
}

.ts-badge svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ts-node {
  isolation: isolate;
}

.ts-node[data-state="ok"] {
  --status: var(--bg);
  --on-status: var(--ok);
}

.ts-node[data-state="bad"] .ts-node-icon {
  --outline: var(--bad);
}

.ts-node[data-state="wait"] .ts-node-icon {
  --outline: var(--wait);
}

.ts-node[data-state="bad"] {
  --status: var(--bad);
  --on-status: var(--on-bad);
}

.ts-node[data-state="wait"] {
  --status: var(--wait);
  --on-status: var(--on-wait);
}

.ts-node[data-state="pending"] {
  --status: var(--bg);
  --on-status: var(--muted);
}

.ts-node-label {
  width: max-content;
  max-width: 104px;
  margin-top: 10px;
  overflow: hidden;
  color: var(--muted);
  font-size: 13px;
  line-height: 17px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ts-node:is([data-state="bad"], [data-state="wait"], [data-state="pending"]) .ts-node-label {
  color: var(--ink);
}


.ts-link {
  flex: none;
  width: 64px;
  height: 1px;
  margin: 22px -22px 0;
  background: repeating-linear-gradient(90deg, var(--border-strong) 0 5px, transparent 5px 10px);
}

.ts-card {
  --bg: var(--surface);
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: 24px;
  background: var(--layer);
  overflow: hidden;
}

.ts-card::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: var(--card-shadow);
  pointer-events: none;
}

.ts-card-body {
  padding: 26px 22px;
  border-radius: 24px;
  background: var(--surface);
}

.ts-card {
  padding: 5px;
}

.ts-card:has(.ts-card-foot) {
  padding-bottom: 0;
}

.ts-card-body {
  flex: 1;
  border-radius: 19px;
  box-shadow: 0 0 0 1px var(--border);
}

.ts-card-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 18px 10px 18px 22px;
  color: var(--muted);
  font-size: 15px;
  line-height: 22px;
}

.ts-card-foot p {
  flex: 1 1 220px;
  margin: 0;
  text-wrap: pretty;
}


.ts-card-title {
  margin: 0 0 26px;
  font-size: 22px;
  line-height: 28px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.ts-host {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
}




.ts-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 28px;
}

.ts-protected {
  flex: none;
  margin-right: -8px;
  padding: 6px 8px;
  border-radius: 8px;
  color: var(--muted);
  font-size: 14px;
  line-height: 20px;
  text-decoration: none;
}


.ts-back {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  min-height: 34px;
  margin-left: -10px;
  padding: 0 12px 0 10px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--muted);
  font: inherit;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  transition: scale 200ms ease-out;
}

.ts-back span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ts-back-arrow {
  flex: none;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ts-favicon {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 4px;
}

.ts-back:active {
  scale: 0.97;
}



.ts-spin circle {
  stroke-dasharray: 30 100;
}

.ts-headline {
  margin: 0;
  color: var(--ink);
  font-size: 24px;
  line-height: 30px;
  font-weight: 500;
  letter-spacing: -0.015em;
  text-wrap: balance;
}

.ts-why {
  max-width: 34em;
  margin: 0;
  color: var(--soft);
  font-size: 17px;
  line-height: 26px;
  text-wrap: pretty;
}

.ts-site-ref {
  margin-top: 20px;
  color: var(--soft);
  font-size: 15px;
  line-height: 22px;
}

.ts-site-ref p {
  margin: 0;
  text-wrap: pretty;
}

.ts-site-ref code {
  padding: 0;
  background: none;
  color: var(--ink);
  font-size: 12.5px;
}

.ts-headline-host {
  color: var(--muted);
}

.ts-hero {
  text-align: center;
}

.ts-lead {
  max-width: 34em;
  margin: 10px auto 0;
  color: var(--soft);
  font-size: 17px;
  line-height: 26px;
  text-wrap: pretty;
}

.ts-ext-label {
  margin: 20px 0 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 20px;
}

.ts-exts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px 20px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

.ts-ext {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin: 0;
  font-size: 15px;
  line-height: 22px;
  font-weight: 500;
  text-align: left;
}

.ts-ext-icon {
  flex: none;
  width: 24px;
  height: 24px;
  object-fit: contain;
}

.ts-ext-puzzle {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.6;
  stroke-linejoin: round;
}

.ts-ghost[aria-busy="true"] {
  cursor: progress;
}

.ts-steps {
  display: grid;
  gap: 34px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ts-step {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  column-gap: 16px;
}

.ts-num {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  margin-top: -2px;
  border-radius: 50%;
  background: var(--step-fill);
  color: var(--ink);
  font-size: 15px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.ts-step-text {
  margin: 0;
  font-size: 19px;
  line-height: 28px;
  font-weight: 500;
  text-wrap: pretty;
}

.ts-hint {
  margin: 2px 0 0;
  color: var(--muted);
  text-wrap: pretty;
}

.ts-step-action {
  margin-top: 14px;
}

.ts-url {
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: 460px;
  margin-top: 14px;
  padding: 5px 5px 5px 14px;
  border: 1px solid var(--border);
  border-radius: 14px;
}

.ts-url-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ts-illo {
  display: grid;
  justify-items: start;
  max-width: 460px;
  margin-top: 16px;
  user-select: none;
}

.ts-illo-keys {
  display: flex;
  gap: 10px;
}

.ts-illo-keys kbd {
  display: grid;
  place-items: center;
  min-width: 56px;
  height: 56px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-bottom-width: 2px;
  border-radius: 10px;
  color: var(--ink);
  font: 600 22px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}

.ts-win {
  width: min(100%, 380px);
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  overflow: hidden;
}

.ts-win-bar,
.ts-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  padding: 0 8px;
  border-bottom: 1px solid var(--border);
  background: var(--fill);
}

.ts-win-nav {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--muted);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ts-win-addr {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  height: 30px;
  margin-left: 4px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 13px;
}

.ts-win-url {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border-radius: 3px;
  background: color-mix(in srgb, var(--accent) 22%, transparent);
}

.ts-caret {
  flex: none;
  width: 2px;
  height: 16px;
  margin-left: 1px;
  background: var(--accent);
}

.ts-win-enter {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 30px;
  border-radius: 7px;
  background: var(--accent);
  color: var(--on-accent);
  font: 700 16px/1 system-ui, -apple-system, sans-serif;
}

.ts-win-body {
  display: grid;
  place-items: center;
  height: 48px;
}

.ts-win.incog {
  --bg: var(--incog-bg);
  --muted: var(--incog-muted);
  border-color: var(--incog-bar);
  background: var(--incog-bg);
  color: var(--incog-ink);
}

.ts-win.incog .ts-win-bar {
  border-color: transparent;
  background: var(--incog-bar);
}

.ts-win.incog .ts-win-addr {
  border-color: transparent;
  background: var(--incog-bg);
}

.ts-incog {
  width: 26px;
  height: 26px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ts-win-body .ts-incog {
  color: var(--incog-muted);
}

.ts-strip {
  align-items: flex-end;
  gap: 4px;
  padding: 0 8px;
}

.ts-tab {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 1 132px;
  min-width: 0;
  height: 36px;
  margin-bottom: -1px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--border);
  border-bottom: 0;
  border-radius: 8px 8px 0 0;
}

.ts-tab .ts-bar {
  min-width: 0;
}

.ts-strip .ts-tab:first-child {
  height: 37px;
  background: var(--bg);
}

.ts-dot {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--accent);
}

.ts-bar {
  display: block;
  flex: 1;
  min-width: 12px;
  height: 8px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--ink) 14%, transparent);
}

.ts-plus {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  margin: 0 0 4px 4px;
  border-radius: 50%;
  background: var(--accent);
}

.ts-plus svg,
.ts-ios-plus {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: var(--on-accent);
  stroke-width: 2.2;
  stroke-linecap: round;
}

.ts-x {
  display: grid;
  place-items: center;
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
}

.ts-x svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--muted);
  stroke-width: 2.2;
  stroke-linecap: round;
}

.ts-tab.closing .ts-x {
  background: var(--accent);
}

.ts-tab.closing .ts-x svg {
  stroke: var(--on-accent);
}

.ts-menu-wrap {
  display: grid;
  justify-items: end;
  gap: 6px;
  width: min(100%, 280px);
}

.ts-kebab {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--accent);
}

.ts-kebab svg {
  width: 20px;
  height: 20px;
  fill: var(--on-accent);
}

.ts-menu {
  display: grid;
  gap: 2px;
  width: 100%;
  padding: 6px;
  border: 1px solid var(--border-strong);
  border-radius: 12px;
}

.ts-menu-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 36px;
  padding: 0 10px;
  border-radius: 6px;
}

.ts-menu-row .ts-bar {
  flex: 0 1 60%;
}

.ts-menu-hit {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}

.ts-menu-hit .ts-incog {
  flex: none;
  width: 20px;
  height: 20px;
}

.ts-ios {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: min(100%, 320px);
  height: 56px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-radius: 14px;
}

.ts-ios-plus {
  stroke: var(--muted);
}

.ts-ios-seg {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 12px 3px 3px;
  border: 1px solid var(--border);
  border-radius: 10px;
}

.ts-ios-seg .ts-bar {
  width: 40px;
  flex: none;
}

.ts-ios-hit {
  padding: 6px 12px;
  border-radius: 6px;
  background: var(--accent);
  color: var(--on-accent);
  font-size: 14px;
  font-weight: 600;
}

.ts-ios-done {
  flex: 0 0 36px;
}

.ts-widget {
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(100%, 300px);
  height: 60px;
  padding: 0 16px;
  border: 1px solid var(--border-strong);
  border-radius: 14px;
}

.ts-widget-box {
  flex: none;
  width: 26px;
  height: 26px;
  border: 1.5px solid var(--muted);
  border-radius: 7px;
}

.ts-widget-label {
  overflow: hidden;
  font-size: 15px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ts-widget-brand {
  margin-left: auto;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
}

.ts-target {
  position: relative;
}

.ts-cursor {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 1;
  width: 30px;
  height: 30px;
  pointer-events: none;
}

.ts-menu-hit .ts-cursor {
  left: 70%;
}

.ts-illo .ts-cursor {
  fill: #111318;
  stroke: #ffffff;
  stroke-width: 1.6;
  stroke-linejoin: round;
}










.ts-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.ts-primary,
.ts-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 44px;
  padding: 0 18px;
  border: 0;
  border-radius: 8px;
  font: inherit;
  font-size: 16px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition:
    scale 200ms ease-out,
    background-color 150ms ease-out;
}

.ts-primary {
  background: var(--accent);
  color: var(--on-accent);
}

.ts-primary.ts-tonal {
  background: var(--step-fill);
  color: var(--ink);
}

.ts-ghost {
  height: 40px;
  padding: 0 14px 0 12px;
  border-radius: 12px;
  background: transparent;
  color: var(--ink);
  font-size: 15px;
  transition: scale 200ms ease-out;
}

.ts-primary:has(svg) {
  padding-left: 14px;
}

.ts-primary:active,
.ts-ghost:active {
  scale: 0.97;
}

.ts-primary:disabled {
  opacity: 0.6;
  cursor: default;
}

.big {
  height: 50px;
  padding: 0 22px;
  font-size: 17px;
}

.big:has(svg) {
  padding-left: 18px;
}

.ts-swap {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
}

.ts-btn-icon {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}


.ts-more {
  --bg: var(--layer);
  margin-top: 20px;
  border-radius: 24px;
  background: var(--layer);
  box-shadow: var(--card-shadow);
  overflow: hidden;
}

.ts-disclosure + .ts-disclosure {
  border-top: 1px solid var(--border);
}

.ts-disclosure summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 60px;
  padding: 8px 20px;
  list-style: none;
  cursor: pointer;
}

.ts-disclosure summary::-webkit-details-marker {
  display: none;
}

.ts-disclosure summary svg {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    rotate 200ms ease-out,
    translate 150ms ease-out,
    stroke 150ms ease-out;
}

.ts-disclosure[open]:not(.is-closing) summary svg {
  rotate: 90deg;
  translate: 0;
}

.ts-disclosure-body {
  padding: 0 20px 22px;
}

.ts-disclosure-body > p:first-child {
  margin: 0;
}

.ts-quiet {
  margin: 12px 0 0;
  font-size: 15px;
  line-height: 22px;
}

.ts-quiet a,
.ts-owners {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
  text-underline-position: from-font;
  text-decoration-skip-ink: auto;
  border-radius: 4px;
}

.ts-form {
  display: grid;
  gap: 16px;
  margin-top: 18px;
}

.ts-field {
  display: grid;
  gap: 6px;
}

.ts-field > span:first-child {
  font-size: 15px;
  line-height: 22px;
  font-weight: 500;
}

.ts-field input,
.ts-field select,
.ts-field textarea {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  line-height: 24px;
}

.ts-field input::placeholder {
  color: var(--muted);
}

@media (hover: hover) {
  .ts-field :is(input, select, textarea):hover {
    border-color: color-mix(in srgb, var(--border-strong), var(--ink) 18%);
  }
}

.ts-field :is(input, select, textarea):focus {
  border-color: var(--accent);
  outline: 3px solid color-mix(in srgb, var(--accent) 24%, transparent);
  outline-offset: 0;
}

.ts-device-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  margin: -4px 0 0;
  color: var(--muted);
  font-size: 15px;
  line-height: 22px;
}

.ts-text-btn {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: var(--border-strong);
  text-underline-offset: 3px;
  cursor: pointer;
}

.ts-text-btn:focus-visible {
  border-radius: 4px;
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.ts-field textarea {
  height: auto;
  min-height: 96px;
  padding: 9px 12px;
  resize: vertical;
}

.ts-select {
  position: relative;
  display: block;
}

.ts-field select {
  padding-right: 38px;
  appearance: none;
  cursor: pointer;
}

.ts-field select:has(option[value=""]:checked) {
  color: var(--muted);
}

.ts-field select option {
  color: var(--ink);
  background: var(--surface);
}

.ts-select svg {
  position: absolute;
  top: 50%;
  right: 12px;
  width: 16px;
  height: 16px;
  translate: 0 -50%;
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}

.ts-primary.ts-submit {
  position: relative;
  padding: 0 18px;
}

.ts-submit:disabled {
  opacity: 1;
  cursor: progress;
}

.ts-submit[aria-busy="true"] .ts-submit-label {
  visibility: hidden;
}

.ts-submit .ts-spin {
  position: absolute;
  inset: 0;
  width: 20px;
  height: 20px;
  margin: auto;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.25;
  stroke-linecap: round;
}

.ts-form-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.ts-form-error {
  margin: 0;
  color: var(--error);
  font-size: 15px;
}

.ts-form-done {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin: 12px 0 0;
}

.ts-form-done svg {
  flex: none;
  width: 20px;
  height: 20px;
  margin-top: 2px;
  fill: none;
  stroke: var(--ok);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ts-tech {
  font-size: 14px;
  line-height: 21px;
}

.ts-ref {
  display: flex;
  align-items: center;
  gap: 2px;
  margin: 0;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.ts-copy-id {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--muted);
  cursor: pointer;
  transition: scale 200ms ease-out;
}

.ts-copy-id:active {
  scale: 0.95;
}

.ts-list {
  display: grid;
  gap: 2px;
  margin: 8px 0 0;
  padding-left: 20px;
}

.ts-tech-label {
  margin: 16px 0 0;
  font-weight: 600;
}

.ts-tech pre {
  max-height: 320px;
  margin: 8px 0 0;
  padding: 12px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  font: 12px/18px ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  white-space: pre;
}

.ts-owners {
  display: inline-block;
  margin-top: 16px;
}



.ts-back:focus-visible,
.ts-protected:focus-visible,
.ts-primary:focus-visible,
.ts-ghost:focus-visible,
.ts-copy-id:focus-visible,
.ts-disclosure summary:focus-visible,
.ts-quiet a:focus-visible,
.ts-owners:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (hover: hover) {
  .ts-protected:hover {
    color: var(--ink);
  }

  .ts-back:hover {
    background: color-mix(in srgb, var(--ink) 7%, transparent);
    color: var(--ink);
  }

  .ts-primary:not(:disabled):hover {
    background: var(--accent-hover);
  }

  .ts-primary.ts-tonal:hover {
    background: var(--step-fill-hover);
  }

  .ts-ghost:hover {
    background: var(--fill-hover);
  }

  .ts-disclosure summary:hover svg {
    stroke: var(--ink);
    translate: 2px 0;
  }

  .ts-copy-id:hover {
    color: var(--ink);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .ts-spin {
    animation: ts-spin 900ms linear infinite;
  }

  .ts-ghost[aria-busy="true"] .ts-recheck-icon {
    animation: ts-spin 800ms linear infinite;
  }

  .ts-card {
    animation: ts-card-in 260ms ease-out;
  }

  .ts-cursor {
    animation: ts-cursor-in 700ms cubic-bezier(0.22, 1, 0.36, 1) calc(var(--d) + 250ms) both;
  }

  .ts-target {
    animation: ts-press 280ms ease-out calc(var(--d) + 950ms) both;
  }

  .ts-caret {
    animation: ts-blink 1.1s steps(1) infinite;
  }

  .ts-rise-enter-active {
    transition:
      opacity 400ms cubic-bezier(0.22, 1, 0.36, 1),
      transform 400ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .ts-rise-enter-from {
    opacity: 0;
    transform: translateY(8px);
  }
}

@keyframes ts-cursor-in {
  from {
    opacity: 0;
    transform: translate(18px, 20px);
  }
}

@keyframes ts-press {
  50% {
    scale: 0.9;
  }
}

@keyframes ts-blink {
  50% {
    opacity: 0;
  }
}

@keyframes ts-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes ts-card-in {
  from {
    opacity: 0;
  }
}



@media (min-width: 960px) {
  .ts-chain {
    margin: 0 0 36px -22px;
  }

  .ts-hero {
    text-align: left;
  }

  .ts-lead {
    margin-left: 0;
  }

  .ts-exts {
    justify-content: flex-start;
  }

  .ts-page {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    padding: 12px 40px 16px;
  }

  .ts-page::before,
  .ts-page::after {
    content: "";
    flex: 0 10000 16px;
  }

  .ts-page::after {
    flex-basis: 24px;
  }

  .ts-nav {
    flex: none;
  }

  .ts-nav {
    margin-bottom: 32px;
  }

  .ts-layout.has-card {
    --card-w: 560px;
    --col-gap: 64px;
    position: relative;
    flex: 0 1 auto;
    min-height: 0;
    grid-template-columns: minmax(0, 1fr) var(--card-w);
    grid-template-rows: auto 1fr;
    grid-template-areas:
      "main card"
      "extra card";
    column-gap: var(--col-gap);
    row-gap: 40px;
    align-items: start;
  }

  .has-card .ts-main {
    grid-area: main;
    padding-top: 64px;
    transition:
      opacity 200ms ease-out,
      visibility 0s;
  }

  .has-card[data-shown="ask"] .ts-main {
    opacity: 0;
    visibility: hidden;
    transition:
      opacity 160ms ease-out,
      visibility 0s linear 160ms;
  }

  .has-card .ts-card {
    grid-area: card;
    align-self: stretch;
    min-height: 0;
  }

  .has-card .ts-card-body,
  .has-card .ts-disclosure {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }

  .has-card .ts-extra {
    grid-area: extra;
    position: relative;
    align-self: stretch;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    min-height: 0;
  }

  .has-card .ts-extra::after {
    content: "";
    flex: none;
    height: 121px;
    margin-top: 20px;
  }

  .has-card .ts-more {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    max-height: 100%;
    margin: 0;
  }

  .has-card .ts-disclosure {
    flex: none;
  }

  .has-card .ts-disclosure + .ts-disclosure {
    flex: 0 1 auto;
  }

  .has-card[data-rows="ask"] .ts-disclosure:first-child {
    flex: 1 1 0;
  }

  .has-card[data-rows="ask"] .ts-disclosure + .ts-disclosure {
    max-height: 50%;
  }

  .has-card .ts-more.is-moving .ts-disclosure {
    overflow: hidden;
  }

  .has-card[data-rows="ask"] .ts-extra {
    position: static;
  }

  .has-card[data-rows="ask"] .ts-more {
    right: calc(var(--card-w) + var(--col-gap));
    height: 100%;
  }

  .has-card .ts-why-slot {
    transition: opacity 200ms ease-out;
  }

  .has-card:is([data-shown="ask"], [data-shown="tech"]) .ts-why-slot {
    opacity: 0;
  }

  .has-card .ts-why-slot {
    display: flex;
    flex: 1 1 0;
    flex-flow: column wrap;
    min-height: 0;
    margin-top: -16px;
    overflow: hidden;
    contain: size;
  }

  .has-card .ts-why-slot::before {
    content: "";
    flex: none;
    width: 100%;
    height: 0;
  }

  .has-card .ts-why {
    flex: none;
    width: 100%;
  }

  .ts-headline {
    font-size: 28px;
    line-height: 34px;
  }

  .ts-card-body {
    padding: 30px;
  }

  .ts-card-foot {
    padding: 18px 10px 18px 30px;
  }
}

@media (max-width: 480px) {
  .ts-node {
    width: 96px;
  }

  .ts-illo {
    padding: 16px 12px;
  }

  .ts-illo-keys kbd {
    min-width: 50px;
    height: 50px;
    font-size: 20px;
  }
}
</style>
