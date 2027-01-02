import { randomBytes, randomInt } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import loadObfuscator from "#obfuscator-load";
import { clientCssProgram, makeCssProgram } from "./cssvm.js";
import { detectAutomation, isUlaa } from "./detect.js";
import { clientDrawing, makeDrawing } from "./drawing.js";
import {
  clientSealer,
  isLayout,
  layoutSlots,
  makeLayout,
  openText,
  PROBE_KEYS,
  TOP_KEYS,
  unpackLayout,
} from "./seal.js";
import { SIGNAL_CUTS, SIGNALS } from "./signals.js";

let _obfuscator = null;
async function getObfuscator() {
  if (_obfuscator !== null) return _obfuscator;
  try {
    _obfuscator = (await loadObfuscator()) ?? false;
  } catch {
    _obfuscator = false;
  }
  return _obfuscator;
}

const MAX_FLAG_DETAIL = 200;
const STRING_LITERAL = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/g;
function decodeJsString(quoted, body) {
  let safe = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "\\") {
      safe += c + body[++i];
    } else if (c === '"') {
      safe += '\\"';
    } else {
      safe += c;
    }
  }
  if (quoted === "'") safe = safe.replace(/\\'/g, "'");
  return JSON.parse(`"${safe}"`);
}

const NON_ASCII = /[\u0080-\uffff]/g;
const escapeUnit = (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;

function customObfuscateStrings(script) {
  const index = new Map();
  const code = [];
  const refs = [];
  let from = 0;
  STRING_LITERAL.lastIndex = 0;
  for (
    let m = STRING_LITERAL.exec(script);
    m;
    m = STRING_LITERAL.exec(script)
  ) {
    const body = m[1] ?? m[2];
    const value = body.includes("\\")
      ? decodeJsString(m[1] === undefined ? "'" : '"', body)
      : body;
    let id = index.get(value);
    if (id === undefined) {
      id = index.size;
      index.set(value, id);
    }
    code.push(script.slice(from, m.index));
    refs.push(id);
    from = STRING_LITERAL.lastIndex;
  }
  if (!refs.length) return script;
  const values = [...index.keys()];
  const order = values.map((_v, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const place = new Uint16Array(order.length);
  for (let i = 0; i < order.length; i++) place[order[i]] = i;
  const tName = `_${rLongName()}`;
  let out = "";
  for (let i = 0; i < refs.length; i++)
    out += `${code[i]}${tName}[${place[refs[i]]}]`;
  const table = JSON.stringify(order.map((i) => values[i]));
  return `var ${tName}=${table.replace(NON_ASCII, escapeUnit)};${out}${script.slice(from)}`;
}

const rHex = (len = 16) => randomBytes(len).toString("hex").slice(0, len);

const fastRnd = (a, b) => a + ((Math.random() * (b - a + 1)) | 0);
const VAR_LETTERS = "abcdefghijklmnopqrstuvwxyz";
const VAR_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
const rVar = (len) => {
  let s = VAR_LETTERS[(Math.random() * 26) | 0];
  for (let i = 1; i < len; i++) s += VAR_CHARS[(Math.random() * 36) | 0];
  return s;
};
const NAMES = [...VAR_LETTERS].flatMap((a) =>
  Array.from(
    { length: 360 },
    (_, i) => `${a}${(i / 36) | 0}${VAR_CHARS[i % 36]}`,
  ),
);
const SHORT_NAMES = [...VAR_LETTERS]
  .flatMap((a) => Array.from({ length: 10 }, (_, i) => `${a}${i}`))
  .filter((name) => !/^[ghrtxyz][0-4]$/.test(name));
let shortNames = [];
const taken = new Uint8Array(NAMES.length);
const rLongName = () => {
  for (;;) {
    const i =
      ((Math.random() * 26) | 0) * 360 +
      ((Math.random() * 10) | 0) * 36 +
      ((Math.random() * 36) | 0);
    if (taken[i]) continue;
    taken[i] = 1;
    return NAMES[i];
  }
};
const toInt32 = (n) => n | 0;

function domSumMock(x, y, z) {
  const root = { isRoot: true };

  function buildChain(parent, val) {
    let cur = parent;
    let v = val;
    for (let i = 0; i < 8; i++) {
      const child = { parentNode: cur, textContent: String(v) };
      if ((v & 1) === 0) cur = child;
      v = v >> 1;
    }
    return cur;
  }

  function walk(node, rootRef, sum) {
    if (!node || node === rootRef) return sum % 256;
    return walk(node.parentNode, rootRef, sum + parseInt(node.textContent, 10));
  }

  return toInt32(
    walk(buildChain(buildChain(buildChain(root, x), y), z), root, 0),
  );
}

const rName = () => shortNames.pop() ?? rLongName();

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const WINDOW_PROP_MARKERS = [
  "_Selenium_IDE_Recorder",
  "_selenium",
  "calledSelenium",
  "__webdriverFunc",
  "__lastWatirAlert",
  "__lastWatirConfirm",
  "__lastWatirPrompt",
  "_WEBDRIVER_ELEM_CACHE",
  "ChromeDriverw",
  "awesomium",
  "CefSharp",
  "RunPerfTest",
  "fmget_targets",
  "geb",
  "spawn",
  "domAutomation",
  "domAutomationController",
  "wdioElectron",
  "callPhantom",
  "_phantom",
  "__nightmare",
  "nightmare",
  "__playwright__binding__",
  "__pwInitScripts",
  "setFontSpacingSeed",
  "setAudioFingerprintSeed",
  "setScreenDimensions",
  "setScreenColorDepth",
  "setNavigatorPlatform",
  "setNavigatorOscpu",
  "setNavigatorHardwareConcurrency",
  "setWebGLVendor",
  "setWebGLRenderer",
  "setFontList",
  "setSpeechVoices",
  "setWebRTCIPv4",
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
const DOC_PROP_MARKERS = [
  "__selenium_evaluate",
  "selenium-evaluate",
  "__selenium_unwrapped",
  "__webdriver_script_fn",
  "__driver_evaluate",
  "__webdriver_evaluate",
  "__fxdriver_evaluate",
  "__driver_unwrapped",
  "__webdriver_unwrapped",
  "__fxdriver_unwrapped",
  "__webdriver_script_func",
  "__webdriver_script_function",
];
const NAV_OWN_PROP_MARKERS = [
  "webdriver",
  "userAgent",
  "appVersion",
  "userAgentData",
  "platform",
  "vendor",
  "product",
  "productSub",
  "languages",
  "language",
  "plugins",
  "mimeTypes",
  "hardwareConcurrency",
  "deviceMemory",
  "maxTouchPoints",
  "permissions",
  "connection",
];
const ATTR_SUBSTRING_MARKERS = ["selenium", "webdriver", "driver"];
const STACK_SUBSTRING_MARKERS = ["pptr:", "UtilityScript.", "PhantomJS"];
const WINDOW_PREFIX_MARKERS = ["puppeteer_", "cdc_", "$cdc_"];
const UA_TOKEN_MARKERS = [
  "HeadlessChrome",
  "PhantomJS",
  "SlimerJS",
  "headless",
];
const AGENT_MARKS = [
  [
    "cic_active",
    "#claude-agent-glow-border,#claude-agent-stop-container,#claude-phantom-cursor,#claude-cursor-layer",
    null,
  ],
  ["cic_shared", "#claude-static-indicator-container", null],
  [
    "browser_use",
    "#browser-use-debug-highlights,[data-browser-use-highlight],[data-browser-use-interaction-highlight],[data-browser-use-coordinate-highlight],#playwright-highlight-container,[browser-user-highlight-id],#browser-use-demo-panel",
    ["__browserUseDemoPanelLoaded", "__browserUseClipboardBridge"],
  ],
  ["cic_legacy", "#claude-agent-animation-styles", null],
  [
    "codex",
    "#codex-agent-overlay-root,#codex-browser-sidebar-comments-root",
    ["__codexPlaywrightInjected"],
  ],
  [
    "chrome_mcp",
    "#__mcp_element_picker_host__",
    [
      "__claudeElementMap",
      "__claudeRefCounter",
      "__generateAccessibilityTree",
      "__ACCESSIBILITY_TREE_HELPER_INITIALIZED__",
      "__MCP_ELEMENT_PICKER_INITIALIZED__",
    ],
  ],
  ["zcode", null, ["__zcodePlaywrightInjected"]],
  ["browserflow", "#browserflow-container,.browserflow-container", null],
  [
    "thunderbit",
    "#thunderbit-crx-scout-overlay,#thunderbit-crx-side-bar",
    null,
  ],
  [
    "fellou",
    "#eko-highlight-container",
    ["__FELLOU_TAB_ID__", "FELLOU_PARTITION", "FELLOU_WEBVIEW_PRELOAD_PATH"],
  ],
  [
    "stagehand",
    "#__v3_cursor_overlay__,[data-stagehand-mask]",
    ["__stagehandV3__", "__stagehandV3Injected"],
  ],
  [
    "twocaptcha",
    "head > captcha-widgets",
    ["registerCaptchaWidget", "isCaptchaWidgetRegistered"],
  ],
  [
    "comet",
    "#pplx-agent-overlay-stop-button,[data-perplexity-controlled-tab-indicator]",
    null,
  ],
  [
    "genspark",
    "#genspark-float-bar,#gs-overlay-cursor-style",
    ["navigator.genspark"],
  ],
  ["sigma", null, ["__SIGMA__"]],
  ["manus", "#manus-action-mask-host", ["__manusOriginalPostMessage"]],
  ["antigravity", "html[data-jetski-tab-id]", null],
  ["cursor", null, ["__cursorDialogConfig"]],
  ["rtrvr", "[rtrvr-mw-host-id],html[rtrvr-mw-busy]", null],
  [
    "rtrvr_installed",
    "html[rtrvr-mw-ready]",
    ["__RTRVR_MAIN_WORLD_INITIALIZED__"],
  ],
  ["harpa_installed", "html > __hrp__", ["__hrp_globals"]],
  ["monica", "#monica-action-mask-host", null],
  ["monica_installed", "#monica-content-root", null],
  ["sider", "#sider-agent-glow-border", null],
  ["sider_installed", "chatgpt-sidebar", null],
  [
    "maxai_installed",
    "#USE_CHAT_GPT_AI_ROOT,max-ai-minimum-app",
    ["__MAXAI__EXTENSION__VERSION__"],
  ],
  ["nova_act", "[nova-act-id]", null],
  ["agentql", "[tf623_id]", null],
  [
    "hyperagent",
    null,
    [
      "__hyperagent_getScrollableElementXpaths",
      "__hyperagent_collectBoundingBoxes",
    ],
  ],
  [
    "agent_browser",
    "[data-agent-browser-located],#__agent_browser_annotations__,agent-browser-recording-cursor,[data-__ab-ci]",
    null,
  ],
  [
    "do_browser",
    "#redo-active-glow,#redo-active-glow-style",
    ["__redoGlowState"],
  ],
  ["nanobrowser", "[data-nanobrowser-border]", null],
  ["dassi", "#dassi-neon-overlay-root", null],
  [
    "kimi",
    "#kimi-webbridge-agent-visuals,link[data-wb-cursor]",
    ["__kimiWebBridgeVisuals"],
  ],
  [
    "magnitude",
    "style[data-cursor-effects],style[data-type-effects]",
    ["__mouseEffectsInitialized", "__typeEffectsInitialized"],
  ],
  ["lavague", ".lavague-highlight", null],
  ["kernel", null, ["__kernelEventInjected"]],
  [
    "skyvern",
    "[data-skyvern-otp-box],#boundingBoxContainer",
    [
      "GlobalSkyvernFrameIndex",
      "globalDomDepthMap",
      "globalParsedElementCounter",
    ],
  ],
];
const MARK_ATTRS = {
  "data-__ab-ci": "agent_browser",
  "nova-act-id": "nova_act",
  tf623_id: "agentql",
  "rtrvr-mw-host-id": "rtrvr",
  "rtrvr-mw-busy": "rtrvr",
  "data-nanobrowser-border": "nanobrowser",
  "data-jetski-tab-id": "antigravity",
  "data-perplexity-controlled-tab-indicator": "comet",
};
const SENSITIVE_FIELDS =
  'input[type="password"],[autocomplete~="one-time-code"],[autocomplete~="current-password"],[autocomplete~="new-password"],[autocomplete^="cc-"]';
const MAX_BOUND_CODES = 32;
const QUICK = "a_";
const WEBGL_VENDOR_MARKER = "Brian Paul";
const WEBGL_RENDERER_MARKER = "Mesa OffScreen";
const SEQUENTUM_MARKER = "Sequentum";

const SLICE_MS = 6;
const QUIET_MS = 4;

const PROBE_FONT_STACKS = [
  "sans-serif",
  "serif",
  "monospace",
  "Arial",
  "'Times New Roman'",
  "'Courier New'",
  "'Segoe UI'",
  "'SF Pro Text'",
  "'Helvetica Neue'",
  "'Ubuntu'",
  "'DejaVu Sans'",
  "'Roboto'",
  "Tahoma",
  "Calibri",
  "'Cantarell'",
  "'Liberation Sans'",
  "'Noto Sans'",
];

function buildProbe(P, sg, A, drawing, cssProgram, definitions) {
  const sf = rName();
  const nat = rName();
  const pause = rName();
  const slice = rName();
  const fields = [
    `${sf}(${A("ua")},function(){return navigator.userAgent});`,
    `${sf}(${A("productSub")},function(){return navigator.productSub});`,
    `${sf}(${A("webdriver")},function(){return navigator.webdriver});`,
    `${sf}(${A("oscpu")},function(){return navigator.oscpu===undefined?"__undefined":navigator.oscpu});`,
    `${sf}(${A("deviceMemory")},function(){return navigator.deviceMemory});`,
    `${sf}(${A("uaDataPresent")},function(){return !!navigator.userAgentData});`,
    `${sf}(${A("uaData")},function(){var u=navigator.userAgentData;return u?{mobile:u.mobile,brands:(u.brands||[]).map(function(b){return b.brand+"/"+b.version})}:null});`,
    `${sf}(${A("plugins")},function(){return {length:navigator.plugins.length}});`,
    `${sf}(${A("pdfViewerEnabled")},function(){return navigator.pdfViewerEnabled});`,
    `${sf}(${A("engine")},function(){return {hasMozInnerScreenX:typeof window.mozInnerScreenX!=="undefined",hasChrome:typeof window.chrome!=="undefined"}});`,
    `${sf}(${A("screen")},function(){return {width:screen.width,height:screen.height,dpr:devicePixelRatio}});`,
    `${sf}(${A("outerWH")},function(){return [outerWidth,outerHeight]});`,
    `${sf}(${A("isExtended")},function(){return screen.isExtended===undefined?null:screen.isExtended});`,
    `${sf}(${A("fontWidths")},async function(){var sp=document.createElement("span");sp.style.cssText="position:absolute;left:-9999px;top:-9999px;font-size:72px;white-space:nowrap";sp.textContent="mmmmmmmmmmlli WwWwGg @#Xj";document.body.appendChild(sp);var st=${JSON.stringify(PROBE_FONT_STACKS)};var out=[];for(var i=0;i<st.length;i++){sp.style.fontFamily=st[i];out.push(Math.round(sp.getBoundingClientRect().width*100)/100);await ${pause}()}document.body.removeChild(sp);return out});`,
    `${sf}(${A("maxTouchPoints")},function(){return navigator.maxTouchPoints});`,
    `${sf}(${A("juggler")},function(){if(typeof window.mozInnerScreenX!=="number")return null;try{var w=new Worker("chrome://juggler/content");try{w.terminate()}catch(e){}return true}catch(e){return false}});`,
    `${sf}(${A("evalLen")},function(){return Function.prototype.toString.call(eval).length});`,
    `${sf}(${A("langs")},function(){var l=navigator.languages||[];return [l.length,l[0]===navigator.language]});`,
    `${sf}(${A("activeText")},function(){var d=document.createElement("div");d.style.setProperty("color-scheme","light","important");d.style.setProperty("color","ActiveText","important");document.body.appendChild(d);var c=getComputedStyle(d).color;d.remove();return [c,matchMedia("(forced-colors: active)").matches]});`,
    `${sf}(${A("stealth")},function(){var f=document.createElement("iframe");f.srcdoc="x";var r=window.chrome&&window.chrome.runtime;var m=r&&r.sendMessage;return {iframe:!!f.contentWindow,runtime:typeof m==="function"&&Object.prototype.hasOwnProperty.call(m,"prototype")}});`,
    `${sf}(${A("lies")},function(){var out=[],g=function(o,k){var d=o&&Object.getOwnPropertyDescriptor(o,k);return d&&d.get},N=Navigator.prototype,list=[["webdriver",g(N,"webdriver")],["languages",g(N,"languages")],["plugins",g(N,"plugins")],["hardwareConcurrency",g(N,"hardwareConcurrency")],["vendor",g(N,"vendor")],["platform",g(N,"platform")],["userAgent",g(N,"userAgent")],["permissionsQuery",window.Permissions&&Permissions.prototype.query],["getParameter",window.WebGLRenderingContext&&WebGLRenderingContext.prototype.getParameter],["canPlayType",HTMLMediaElement.prototype.canPlayType],["fnToString",Function.prototype.toString],["contentWindow",g(HTMLIFrameElement.prototype,"contentWindow")],["toDataURL",HTMLCanvasElement.prototype.toDataURL],["getImageData",window.CanvasRenderingContext2D&&CanvasRenderingContext2D.prototype.getImageData],["offsetWidth",g(HTMLElement.prototype,"offsetWidth")],["offsetHeight",g(HTMLElement.prototype,"offsetHeight")]];for(var i=0;i<list.length;i++){var f=list[i][1];if(typeof f!=="function")continue;var bad=/^offset/.test(list[i][0])&&!${nat}(f)||Object.prototype.hasOwnProperty.call(f,"prototype")||Object.getOwnPropertyNames(f).sort().join()!=="length,name";if(!bad){var pr=Object.getPrototypeOf(f);try{Object.setPrototypeOf(f,Object.create(f));bad=true}catch(e){}finally{try{Object.setPrototypeOf(f,pr)}catch(e){}}}if(bad)out.push(list[i][0])}return out});`,
    `${sf}(${A("cv")},async function(){var s=Math.random()*1e9|0,d=async function(){var c=document.createElement("canvas");c.width=240;c.height=72;var x=c.getContext("2d",{willReadFrequently:true}),r=s,R=function(){r=(r*1103515245+12345)&2147483647;return r},g=x.createLinearGradient(0,0,240,72);g.addColorStop(0,"#ff4fa3");g.addColorStop(.55,"#9b5cff");g.addColorStop(1,"#3ad4ff");x.fillStyle=g;x.fillRect(0,0,240,72);for(var i=0;i<12;i++){var v=R();x.fillStyle="rgba("+(v&255)+","+(v>>8&255)+","+(v>>16&255)+",.45)";x.beginPath();x.arc(v%240,(v>>5)%72,3+(v>>9)%8,0,6.2832);x.fill()}var paw=function(px,py,k){x.beginPath();x.ellipse(px,py,7*k,6*k,0,0,6.2832);x.fill();for(var j=0;j<4;j++){x.beginPath();x.ellipse(px+(j-1.5)*5.6*k,py-(j===0||j===3?7:10)*k,2.4*k,3.1*k,(j-1.5)*.35,0,6.2832);x.fill()}};x.fillStyle="rgba(255,255,255,.85)";paw(204,56,1);paw(226,30,.7);x.strokeStyle="#ffe14d";x.lineWidth=3;x.lineCap="round";x.beginPath();x.moveTo(8,64);x.bezierCurveTo(48,36,84,78,128,56);x.stroke();await ${pause}();x.shadowColor="rgba(40,0,60,.6)";x.shadowBlur=3;x.fillStyle="#fff";x.font="bold 15px sans-serif";x.fillText("cap \\u227d^\\u2022\\u2a4a\\u2022^\\u227c",6,20);await ${pause}();x.shadowBlur=0;x.font="13px serif";x.fillStyle="#2a003f";x.fillText("trycap.dev~"+s.toString(16).toUpperCase(),8,40);await ${pause}();x.font="16px sans-serif";x.fillText("meow \\ud83d\\udc31\\ud83d\\udc3e",128,20);x.globalCompositeOperation="difference";x.fillStyle="#fff";x.fillRect(150,30,34,16);x.globalCompositeOperation="source-over";await ${pause}();return c.toDataURL()},w=document.createElement("canvas").getContext("2d"),q=["bold 15px sans-serif","\\u227d","\\u2022","\\u2a4a","\\u227c","16px sans-serif","\\ud83d\\udc31","\\ud83d\\udc3e"];for(var i=0;i<q.length;i++){if(q[i].length>2)w.font=q[i];else w.measureText(q[i]);await ${pause}()}var a=await d();await ${pause}();var b=await d();await ${pause}();var z=document.createElement("canvas");z.width=z.height=16;var y=z.getContext("2d",{willReadFrequently:true});var u=y.createImageData(16,16),k=1;for(var i=0;i<1024;i++)u.data[i]=(i&3)===3?255:(i*37+s)&255;y.putImageData(u,0,0);var p=y.getImageData(0,0,16,16).data;for(var i=0;i<1024;i++)if(p[i]!==u.data[i])k=0;return [a===b?1:0,a.length,k]});`,
    `${sf}(${A("css")},${clientCssProgram(cssProgram)});`,
    `${sf}(${A("dr")},${clientDrawing(drawing)});`,
    `${sf}(${A("tzo")},function(){var m=/(\\d+)\\/(\\d+)\\/(\\d+) (\\d+):(\\d+):(\\d+)/.exec(new DOMParser().parseFromString("","text/html").lastModified);if(!m)return null;var n=new Date();return Math.round((Date.UTC(+m[3],m[1]-1,+m[2],+m[4],+m[5],+m[6])-Date.UTC(n.getFullYear(),n.getMonth(),n.getDate(),n.getHours(),n.getMinutes(),n.getSeconds()))/6e4)});`,
    `${sf}(${A("ws")},function(){var s=getSelection();if(!s||!s.modify)return null;var k=[];for(var i=0;i<s.rangeCount;i++)k.push(s.getRangeAt(i));var p=document.createElement("span");p.style.cssText="position:absolute;left:-9999px;top:-9999px;white-space:pre";p.textContent="abc def";document.body.appendChild(p);var o=null;try{s.collapse(p.firstChild,0);s.modify("move","forward","word");o=s.focusNode===p.firstChild?s.focusOffset:null}finally{p.remove();s.removeAllRanges();for(var j=0;j<k.length;j++)s.addRange(k[j])}return o});`,
    `${sf}(${A("na")},function(){var f=new Float32Array(1),u=new Uint8Array(f.buffer);f[0]=Infinity;f[0]=f[0]-f[0];return u[3]});`,
    `${sf}(${A("ig")},function(){var f=document.createElement("iframe");f.style.display="none";document.body.appendChild(f);try{var w=f.contentWindow,k=Object.getOwnPropertyNames(w),i=k.lastIndexOf("webkitResolveLocalFileSystemURL"),o=[];if(i<0)return null;for(var j=i+1;j<k.length&&o.length<12;j++){var n=k[j],v=null;if(n==="chrome")continue;try{v=w[n]}catch(e){}if(typeof v==="function"&&/\\[native code\\]/.test(Function.prototype.toString.call(v)))continue;o.push(n.slice(0,40))}return o}finally{f.remove()}});`,
    `${sf}(${A("sd")},function(){var o=[],gd=Object.getOwnPropertyDescriptor,gn=Object.getOwnPropertyNames;try{gn(screen).slice(0,12).forEach(function(k){o.push("screen."+k.slice(0,40))})}catch(e){}try{gn(navigator).slice(0,24).forEach(function(k){o.push("navigator."+k.slice(0,40))})}catch(e){}try{if(gd(document,"createElement"))o.push("createElement")}catch(e){}try{var l=gd(Navigator.prototype,"languages");if(l&&(!l.get||"value" in l||l.set))o.push("languages")}catch(e){}try{if(new Event("x").isTrusted!==false)o.push("isTrusted")}catch(e){}try{if(typeof objectToInspect!=="undefined")o.push("objectToInspect")}catch(e){}try{var fr=document.createElement("iframe");fr.style.display="none";document.body.appendChild(fr);try{var w=fr.contentWindow,ts=w.Function.prototype.toString,g=gd(w.Navigator.prototype,"hardwareConcurrency").get,bad=false;delete w.Function;delete w.Object;try{ts.call(g)}catch(e){bad=true}if(bad)o.push("toStringProxy")}finally{fr.remove()}}catch(e){}return o});`,
    `${sf}(${A("no")},function(){var k=Object.getOwnPropertyNames(Navigator.prototype),c=k.indexOf("constructor"),w=["webdriver","userAgent","platform","languages","language","plugins","mimeTypes","hardwareConcurrency","vendor","appVersion"],o=[];if(c<0)return null;for(var i=0;i<w.length;i++)if(k.indexOf(w[i])>c)o.push(w[i]);return o});`,
    `${sf}(${A("glsh")},function(){var c=document.createElement("canvas").getContext("webgl");if(!c)return null;var o={r:null,t:null};try{var x=c.getExtension("WEBGL_debug_renderer_info");o.r=x?String(c.getParameter(x.UNMASKED_RENDERER_WEBGL)).slice(0,120):null;var ds=c.getExtension("WEBGL_debug_shaders");if(ds){var s=c.createShader(c.VERTEX_SHADER);c.shaderSource(s,"attribute vec4 p;void main(){gl_Position=p;}");c.compileShader(s);var t=ds.getTranslatedShaderSource(s)||"";o.t=/metal_stdlib/.test(t)?"metal":/\\bfloat4\\b|SV_Position/.test(t)?"hlsl":/#version|gl_Position/.test(t)?"glsl":t?"other":""}}finally{var lc=c.getExtension("WEBGL_lose_context");if(lc)lc.loseContext()}return o});`,
    `${sf}(${A("fm")},function(){var sp=document.createElement("span");sp.style.cssText="position:absolute;left:-9999px;top:-9999px;font-size:72px;white-space:nowrap;font-family:'zxqv cap missing'";sp.textContent="mmmmmmmmmmlli WwWwGg @#Xj";document.body.appendChild(sp);var w=Math.round(sp.getBoundingClientRect().width*100)/100;sp.remove();return w});`,
    `${sf}(${A("em")},function(){var sp=document.createElement("span");sp.style.cssText="position:absolute;left:-9999px;top:-9999px;font-size:64px;line-height:normal;white-space:nowrap";sp.textContent="\u{1F600}\u{1F44D}\u{1F3FD}";document.body.appendChild(sp);var r=sp.getBoundingClientRect();sp.remove();return [Math.round(r.width*100)/100,Math.round(r.height*100)/100]});`,
    `${sf}(${A("tamper")},function(){return {getParameterWebGL:${nat}(WebGLRenderingContext.prototype.getParameter),toDataURL:${nat}(HTMLCanvasElement.prototype.toDataURL),getImageData:${nat}(CanvasRenderingContext2D.prototype.getImageData),permissionsQuery:navigator.permissions?${nat}(navigator.permissions.query):true,fnToString:${nat}(Function.prototype.toString)}});`,
    `${sf}(${A("urlq")},function(){return new URL("Q:/").href.slice(0,16)});`,
    `${sf}(${A("sm")},function(){var w=screen.width,h=screen.height;if(!(w>0&&h>0))return null;return matchMedia("(min-device-width:"+(w-1)+"px) and (max-device-width:"+(w+1)+"px) and (min-device-height:"+(h-1)+"px) and (max-device-height:"+(h+1)+"px)").matches?1:0});`,
    `${sf}(${A("ld")},function(){return typeof GestureEvent==="function"&&["WebGLRenderingContext","AudioContext","FileReader"].every(function(k){return typeof window[k]==="undefined"})});`,
    `${sf}(${A("mct")},function(){return "modelContextTesting" in navigator});`,
    `${sf}(${A("gp")},function(){var c=document.createElement("canvas");c.width=128;c.height=64;var g=c.getContext("webgl",{preserveDrawingBuffer:true});if(!g)return null;try{var mk=function(t,s){var o=g.createShader(t);g.shaderSource(o,s);g.compileShader(o);return o},p=g.createProgram();g.attachShader(p,mk(g.VERTEX_SHADER,"attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));g.attachShader(p,mk(g.FRAGMENT_SHADER,"precision highp float;void main(){vec2 u=(gl_FragCoord.xy-vec2(64.,32.))/32.;float r=length(u*vec2(.5,1.)),m=sin(atan(u.y,u.x)*48.+r*37.)*.5+.5;vec3 col=mix(vec3(.12,.02,.16),vec3(.85,.22,.62),m*smoothstep(1.,.2,r));float x=abs(u.x);vec3 fur=vec3(.98,.6,.8);bool head=length((u-vec2(0.,-.12))/vec2(.66,.54))<1.;float ear=.8-2.2*max(.44-x,0.)-4.*max(x-.44,0.);bool outer=u.y>.1&&u.y<ear;bool inner=u.y>.2&&u.y<ear-.16&&x>.24&&x<.56;if(head||outer)col=fur;if(inner)col=vec3(.95,.38,.62);vec2 e=vec2(x-.25,u.y+.04);if(length(e/vec2(.11,.14))<1.){col=vec3(.45,.85,.5);if(abs(e.x)<.025)col=vec3(.08,.03,.12);if(length(e-vec2(.035,.05))<.025)col=vec3(1.);}if(u.y<-.19&&u.y>-.26&&x<(u.y+.26)*1.1)col=vec3(.9,.3,.5);vec2 mo=vec2(x-.055,u.y+.29);if(abs(length(mo)-.055)<.012&&mo.y<0.)col=vec3(.5,.15,.35);float w=x-.36;if(w>0.&&w<.6&&(abs(u.y+.17-w*.14)<.02||abs(u.y+.24)<.02||abs(u.y+.31+w*.14)<.02))col=vec3(1.,.95,.98);gl_FragColor=vec4(col,1.);}"));g.linkProgram(p);g.useProgram(p);g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);var l=g.getAttribLocation(p,"p");g.enableVertexAttribArray(l);g.vertexAttribPointer(l,2,g.FLOAT,false,0,0);g.drawArrays(g.TRIANGLE_STRIP,0,4);var rd=function(){var b=new Uint8Array(32768),h=0;g.readPixels(0,0,128,64,g.RGBA,g.UNSIGNED_BYTE,b);for(var i=0;i<b.length;i++)h=(h*31+b[i])|0;return h},a=rd();return [a,rd()===a?1:0]}finally{var lc=g.getExtension("WEBGL_lose_context");if(lc)lc.loseContext()}});`,
    `${sf}(${A("mz")},function(){var w=null;try{if(parent===top&&parent.document)w=parent}catch(e){}if(!w||typeof w.mozInnerScreenX!=="number")return null;var r=function(v){return Math.round(v*10)/10};return [r(w.mozInnerScreenX),r(w.mozInnerScreenY),r(w.screenX),r(w.screenY)]});`,
  ];
  const gpP = rName();
  const vcP = rName();
  const lcP = rName();
  const nlP = rName();
  const mcP = rName();
  const kbP = rName();
  const auP = rName();
  const ticks = rName();
  const hvP = rName();
  const wkP = rName();
  const waits = rName();
  const began = rName();
  const late = rName();
  const runs = rName();
  const codes = rName();
  const miss = rName();
  const done = rName();
  const collect = `function(){var n=navigator,tz=null,b=null;try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}try{b=n.userAgentData?n.userAgentData.brands.map(function(x){return x.brand+"/"+x.version}).join(","):null}catch(e){}var gl=null;try{var c=new OffscreenCanvas(1,1).getContext("webgl");if(c){var x=c.getExtension("WEBGL_debug_renderer_info");gl=x?c.getParameter(x.UNMASKED_RENDERER_WEBGL):null;var lc=c.getExtension("WEBGL_lose_context");if(lc)lc.loseContext()}}catch(e){}var cn=null;try{var oc=new OffscreenCanvas(96,32),ox=oc.getContext("2d",{willReadFrequently:true});if(ox){var sd=Math.random()*1e9|0,dr=function(){ox.clearRect(0,0,96,32);var gr=ox.createLinearGradient(0,0,96,0);gr.addColorStop(0,"#9b5cff");gr.addColorStop(1,"#ff4fa3");ox.fillStyle=gr;ox.fillRect(0,0,96,32);var r=sd;for(var i=0;i<6;i++){r=(r*1103515245+12345)&2147483647;ox.fillStyle="rgba(255,"+(r&255)+","+(r>>8&255)+",.6)";ox.beginPath();ox.arc(r%96,(r>>4)%32,2+(r>>9)%5,0,6.2832);ox.fill()}ox.fillStyle="#fff";ox.font="bold 12px sans-serif";ox.fillText("cap =^.^=",4,14);ox.font="10px serif";ox.fillStyle="#2a003f";ox.fillText("nya "+(sd%9973),4,27);var d=ox.getImageData(0,0,96,32).data,h=0;for(var j=0;j<d.length;j++)h=(h*31+d[j])|0;return h};cn=dr()===dr()?1:0}}catch(e){}var ul=false;try{ul=typeof self.ulaa==="object"&&/\\[native code\\]/.test(Function.prototype.toString.call(self.ulaa.getVersion))}catch(e){}return {ua:n.userAgent,platform:n.platform,languages:(n.languages||[]).join(","),hc:n.hardwareConcurrency,tz:tz,brands:b,brave:!!n.brave,ddg:typeof n.duckduckgo==="object",ulaa:ul,gl:gl,cn:cn}}`;
  fields.push(
    `${sf}(${A("mainNav")},${collect});`,
    `${sf}(${A("sg")},async function(){return Object.values(await ${sg}(${pause}))});`,
  );
  const starts = [
    `var ${gpP}=new Promise(function(r){try{var g=navigator.gpu;if(!g){r(null);return}${late}(function(){${miss}(${A("gpu")},1);r(null)},900);g.requestAdapter().then(function(a){if(!a){r({v:"",a:"",f:false,n:true});return}var i=a.info||{};r({v:String(i.vendor||"").slice(0,32),a:String(i.architecture||"").slice(0,32),f:!!(i.isFallbackAdapter||a.isFallbackAdapter),n:false})},function(){${miss}(${A("gpu")},2);r(null)})}catch(e){${miss}(${A("gpu")},2);r(null)}});${done}(${A("gpu")},${gpP});`,
    `var ${vcP}=new Promise(function(r){try{var s=speechSynthesis,f=function(){var v=s.getVoices();if(!v.length)return false;var g=0;for(var i=0;i<v.length;i++)if(/^Google /.test(v[i].name))g++;r([v.length,g]);return true};if(f())return;${late}(function(){${miss}(${A("voices")},1);r(null)},900);s.addEventListener("voiceschanged",function(){f()})}catch(e){${miss}(${A("voices")},2);r(null)}});${done}(${A("voices")},${vcP});`,
    `var ${lcP}=new Promise(function(r){var t,k;function d(v){try{k&&k.stop()}catch(x){}r(v)}${late}(function(){${miss}(${A("lc")},1);d(null)},800);try{var c=document.createElement("canvas");if(!c.captureStream){d(null);return}k=c.captureStream().getVideoTracks()[0];var h="1.00000000000000011102230246251565404236316680908203125";var f=h+Array(850-h.length).join("0")+"1";k.applyConstraints({mandatory:{maxWidth:"99999999999"}}).then(function(){var w=k.getConstraints().width;return k.applyConstraints({mandatory:{maxAspectRatio:f}}).then(function(){var a=k.getConstraints().aspectRatio;d([w&&typeof w.max==="number"?w.max:null,a&&typeof a.max==="number"?a.max>1:null])})}).catch(function(){${miss}(${A("lc")},2);d(null)})}catch(e){${miss}(${A("lc")},2);d(null)}});${done}(${A("lc")},${lcP});`,
    `var ${nlP}=new Promise(function(r){try{new Blob(["a\\nb"],{endings:"native"}).text().then(function(t){r(t==="a\\r\\nb"?1:t==="a\\nb"?0:null)},function(){${miss}(${A("nl")},2);r(null)})}catch(e){${miss}(${A("nl")},2);r(null)}});${done}(${A("nl")},${nlP});`,
    `var ${mcP}=new Promise(function(r){var t;try{var cp=document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"')?1:0,m=navigator.mediaCapabilities;if(!m||typeof m.decodingInfo!=="function"){r([null,cp]);return}${late}(function(){${miss}(${A("mc")},1);r([null,cp])},900);m.decodingInfo({type:"file",video:{contentType:'video/mp4; codecs="avc1.42E01E"',width:1280,height:720,bitrate:2000000,framerate:30}}).then(function(i){r([i&&i.supported?1:0,cp])},function(){${miss}(${A("mc")},2);r([null,cp])})}catch(e){${miss}(${A("mc")},2);r(null)}});${done}(${A("mc")},${mcP});`,
    `var ${kbP}=new Promise(function(r){var t;try{var kb=navigator.keyboard;if(!kb||typeof kb.getLayoutMap!=="function"){r(null);return}${late}(function(){${miss}(${A("kbd")},1);r(null)},600);kb.getLayoutMap().then(function(m){r(m&&m.size?[String(m.get("KeyQ")||"").slice(0,2),String(m.get("KeyZ")||"").slice(0,2)]:null)},function(){${miss}(${A("kbd")},2);r(null)})}catch(e){${miss}(${A("kbd")},2);r(null)}});${done}(${A("kbd")},${kbP});`,
    `var ${auP}=new Promise(function(r){try{if(typeof AudioBuffer!=="function"||typeof OfflineAudioContext!=="function"){r(null);return}var n=4096,w=new Float32Array(n),b=new AudioBuffer({length:n,sampleRate:44100}),k=0;for(var i=0;i<n;i++)w[i]=((i*37)%199-99)/128;b.copyToChannel(w,0);var g=b.getChannelData(0);for(var i=0;i<n;i++)if(g[i]!==w[i])k=1;${late}(function(){${miss}(${A("au")},1);r([k,null])},900);var o=new OfflineAudioContext(1,n,44100),s=o.createConstantSource();s.offset.value=.5;s.connect(o.destination);s.start();o.startRendering().then(function(x){var d=x.getChannelData(0),c=0;for(var i=0;i<n;i++)if(d[i]!==.5)c=1;r([k,c])},function(){${miss}(${A("au")},2);r([k,null])})}catch(e){${miss}(${A("au")},2);r(null)}});${done}(${A("au")},${auP});`,
    `var ${hvP}=new Promise(function(r){var u=navigator.userAgentData;if(!u||!u.getHighEntropyValues){r(null);return}${late}(function(){${miss}(${A("hev")},1);r(null)},1000);u.getHighEntropyValues(["platformVersion","architecture","uaFullVersion","bitness","fullVersionList"]).then(function(v){r({pv:v.platformVersion||"",ar:v.architecture||"",fv:v.uaFullVersion||"",bi:v.bitness||"",fl:(v.fullVersionList||[]).map(function(x){return x.brand}).join(",")})},function(){${miss}(${A("hev")},2);r(null)})});${done}(${A("hev")},${hvP});`,
    `var ${wkP}=new Promise(function(r){var w,t,u;function d(v){try{if(w)w.terminate()}catch(x){}try{if(u)URL.revokeObjectURL(u)}catch(x){}r(v)}try{u=URL.createObjectURL(new Blob([${JSON.stringify(`postMessage((${collect})())`)}],{type:"text/javascript"}));w=new Worker(u)}catch(e){${miss}(${A("workerNav")},2);d(null);return}${late}(function(){${miss}(${A("workerNav")},1);d(null)},1500);w.onmessage=function(e){d(e.data&&typeof e.data==="object"?e.data:null)};w.onerror=function(){${miss}(${A("workerNav")},2);d(null)}});${done}(${A("workerNav")},${wkP});`,
  ];
  const ends = [
    `${P}[${A("hev")}]=await ${hvP};`,
    `${P}[${A("workerNav")}]=await ${wkP};`,
    `${P}[${A("gpu")}]=await ${gpP};`,
    `${P}[${A("voices")}]=await ${vcP};`,
    `${P}[${A("lc")}]=await ${lcP};`,
    `${P}[${A("nl")}]=await ${nlP};`,
    `${P}[${A("mc")}]=await ${mcP};`,
    `${P}[${A("kbd")}]=await ${kbP};`,
    `${P}[${A("au")}]=await ${auP};`,
    `${P}[${A("ck")}]=(function(){var t=${ticks}.concat(performance.now()).filter(function(v,i,a){return a.indexOf(v)===i});return t.length<3?null:t.every(function(v){return Math.abs(v-Math.round(v/16.667)*16.667)<.02})?1:0})();`,
  ];
  const placed = [
    ...definitions,
    `function ${nat}(fn){try{return /\\{\\s*\\[native code\\]\\s*\\}/.test(Function.prototype.toString.call(fn))}catch(e){return true}}`,
  ];
  const steps = shuffle(fields).map((field) => {
    if (Math.random() < 0.5) return `await ${field}`;
    const [, call, kind, rest] =
      /^([^,]+),((?:async )?function)([\s\S]*)\);$/.exec(field);
    const name = rName();
    placed.push(`${kind} ${name}${rest}`);
    return `await ${call},${name});`;
  });
  for (let i = 0; i < steps.length; i += 1 + ((Math.random() * 4) | 0)) {
    const size = 1 + ((Math.random() * 4) | 0);
    const group = steps.slice(i, i + size);
    if (group.length > 1)
      steps.splice(
        i,
        group.length,
        `await(async function(){${group.join("")}})();`,
      );
  }
  for (const item of placed)
    steps.splice((Math.random() * (steps.length + 1)) | 0, 0, item);
  return [
    `var ${P}=[],${ticks}=[],${slice}=performance.now(),${pause}=function(){if(performance.now()-${slice}<${SLICE_MS})return;return new Promise(function(r){var g=function(){${slice}=performance.now();r()};try{var c=new MessageChannel();c.port1.onmessage=function(){c.port1.close();g()};c.port2.postMessage(0)}catch(e){setTimeout(g,0)}})};async function ${sf}(k,f){await ${pause}();var c=0,b=performance.now();${ticks}.push(b);try{${P}[k]=await f()}catch(e){${P}[k]=null;c=2}b=Math.round(performance.now()-b);if(c||b>${QUIET_MS})${runs}.push([k,c,b])}`,
    `var ${waits}=[],${began}=performance.now(),${late}=function(f,ms){${waits}.push(function(){setTimeout(f,Math.max(250,ms-performance.now()+${began}))})};`,
    `var ${runs}=[],${codes}=[],${miss}=function(k,c){${codes}[k]=c},${done}=function(k,p){p.then(function(){var b=Math.round(performance.now()-${began});if(${codes}[k]||b>${QUIET_MS})${runs}.push([k,${codes}[k]||0,b])})};`,
    ...shuffle(starts),
    ...steps,
    `await ${pause}();${waits}.forEach(function(f){f()});`,
    ...shuffle(ends),
    `${P}[${A("tm")}]=${runs};`,
  ].join("");
}

const legacyAlias = (seed, ns, k) => `k${hashWith(seed)(ns + k).toString(36)}`;

const aliasMap = (seed, ns, keys) =>
  new Map(keys.map((k) => [legacyAlias(seed, ns, k), k]));

const isLegacyLayout = (ly) =>
  Array.isArray(ly) && ly.length === 3 && ly.every(Number.isInteger);

function openLegacy(ly, d) {
  if (typeof d !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(d)) return null;
  const bytes = Buffer.from(d, "base64");
  const out = new Uint8Array(bytes.length);
  let x = ly[1] | 0;
  let c = ly[2];
  for (let i = 0; i < bytes.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = bytes[i] ^ (x & 255) ^ c;
    c = bytes[i];
  }
  return new TextDecoder().decode(out);
}

function closeLegacy(ly, data) {
  if (!isPlain(data)) return null;
  const top = aliasMap(ly[0], "t:", TOP_KEYS);
  const probe = aliasMap(ly[0], "p:", PROBE_KEYS);
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    const real = top.get(k);
    if (!real) return null;
    out[real] = v;
  }
  if (isPlain(out.p)) {
    const inner = {};
    for (const [k, v] of Object.entries(out.p)) {
      const real = probe.get(k);
      if (real) inner[real] = v;
    }
    out.p = inner;
  }
  return out;
}

export function openLayout(ly, d) {
  if (isLayout(ly)) return openText(ly, d, MAX_BOUND_DATA);
  return isLegacyLayout(ly) ? openLegacy(ly, d) : null;
}

export function closeLayout(ly, data) {
  return isLayout(ly) ? unpackLayout(ly, data) : closeLegacy(ly, data);
}

function hashWith(seed) {
  return (s) => {
    let h = seed >>> 0;
    for (let i = 0; i < s.length; i++) {
      h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    }
    return h >>> 0;
  };
}

function buildBlockChecks({ b, agAll, hF, hSet, h, seen, auto }) {
  const docHashes = DOC_PROP_MARKERS.map(h);
  const navOwnHashes = NAV_OWN_PROP_MARKERS.map(h);
  const attrSubHashes = ATTR_SUBSTRING_MARKERS.map(h);
  const stackSubHashes = STACK_SUBSTRING_MARKERS.map(h);
  const uaTokHashes = UA_TOKEN_MARKERS.map(h);
  const webglVendorHash = h(WEBGL_VENDOR_MARKER);
  const webglRendererHash = h(WEBGL_RENDERER_MARKER);
  const sequentumHash = h(SEQUENTUM_MARKER);

  const checks = [];

  checks.push(
    `if(!${b}){try{var d=Object.getOwnPropertyDescriptors(navigator);var __wh=${h("webdriver")};for(const k in d){if(${hF}(k)===__wh){${b}="${QUICK}webdriver_true";break;}}if(!${b}){var p=Object.getPrototypeOf(navigator);while(p&&!${b}){for(const k of Object.getOwnPropertyNames(p)){if(${hF}(k)===__wh){try{if(navigator[k])${b}="${QUICK}webdriver_true";}catch{}break;}}p=Object.getPrototypeOf(p);}}}catch{${b}="${QUICK}probe_incomplete";}}`,
  );

  {
    const a = rName();
    checks.push(
      `if(!${b}){try{var ${a}=${JSON.stringify(navOwnHashes)};for(const k of Object.getOwnPropertyNames(navigator)){if(${hSet}(${a},${hF}(k))&&!(${hF}(k)===${h("hardwareConcurrency")}&&typeof navigator.brave==="object"&&(function(){var d=Object.getOwnPropertyDescriptor(navigator,k),g=Object.getOwnPropertyDescriptor(Navigator.prototype,k);return!!d&&!d.get&&!d.set&&!d.writable&&!d.configurable&&Number.isInteger(d.value)&&d.value>=2&&!!g&&!!g.get&&d.value<=g.get.call(navigator);})())){${b}="${QUICK}stealth_descriptors";break;}}}catch{${b}="${QUICK}probe_incomplete";}}`,
    );
  }

  checks.push(`if(!${b}&&${auto})${b}="${QUICK}automation_globals";`);

  {
    const a = rName();
    checks.push(
      `if(!${b}){var ${a}=${JSON.stringify(docHashes)};for(const k of Object.getOwnPropertyNames(document)){if(${hSet}(${a},${hF}(k))){${b}="${QUICK}automation_globals";break;}}}`,
    );
  }

  {
    const a = rName();
    checks.push(
      `if(!${b}){try{var ${a}=${JSON.stringify(attrSubHashes)};var an=document.documentElement.getAttributeNames();for(const n of an){for(const t of n.split(/[^a-z]+/i)){if(t&&${hSet}(${a},${hF}(t.toLowerCase()))){${b}="${QUICK}html_automation_attr";break;}}if(${b})break;}}catch{${b}="${QUICK}probe_incomplete";}}`,
    );
  }

  {
    const a = rName(),
      st = rName();
    checks.push(
      `if(!${b}){try{var ${a}=${JSON.stringify(stackSubHashes)};var ${st}=(new Error()).stack||'';for(var i=0;i+5<=${st}.length;i++){for(var sl=5;sl<=14;sl++){if(i+sl>${st}.length)break;if(${hSet}(${a},${hF}(${st}.substr(i,sl)))){${b}="${QUICK}automation_stack";break;}}if(${b})break;}}catch{}}`,
    );
  }

  checks.push(
    `if(!${b}){try{if(typeof window.exposedFn!=='undefined'){var s=window.exposedFn.toString();for(var i=0;i+19<=s.length;i++){if(${hF}(s.substr(i,19))===${h("exposeBindingHandle")}){${b}="${QUICK}automation_globals";break;}}}}catch{}}`,
  );

  {
    const a = rName();
    checks.push(
      `if(!${b}){try{var ${a}=${JSON.stringify(uaTokHashes)};var ua=navigator.userAgent||'';for(const t of ua.split(/[\\s/(),;]/)){if(t&&${hSet}(${a},${hF}(t))){${b}="${QUICK}headless_token";break;}}if(!${b}){var av=navigator.appVersion||'';for(const t of av.split(/[\\s/(),;]/)){if(t&&${hSet}(${a},${hF}(t))){${b}="${QUICK}headless_token";break;}}}}catch{}}`,
    );
  }

  checks.push(
    `if(!${b}){try{var c=document.createElement('canvas').getContext('webgl');if(c){var v=c.getParameter(c.VENDOR);var r=c.getParameter(c.RENDERER);if(${hF}(v||'')===${webglVendorHash}&&${hF}(r||'')===${webglRendererHash})${b}="${QUICK}software_renderer";}}catch{}}`,
  );

  checks.push(
    `if(!${b}){try{if(document.hasFocus&&document.hasFocus()&&window.outerWidth===0&&window.outerHeight===0)${b}="${QUICK}viewport_override";}catch{${b}="${QUICK}probe_incomplete";}}`,
  );

  checks.push(
    `if(!${b}){try{var es=Function.prototype.toString.call(eval);var found=false;for(var i=0;i+13<=es.length;i++){if(${hF}(es.substr(i,13))===${h("[native code]")}){found=true;break;}}if(!found)${b}="${QUICK}native_tamper";}catch{}}`,
  );

  checks.push(
    `if(!${b}){try{if(typeof Function.prototype.bind==='undefined')${b}="${QUICK}native_tamper";}catch{}}`,
  );

  checks.push(
    `if(!${b}){try{if(window.external&&typeof window.external.toString==='function'){var s=window.external.toString();for(var i=0;i+9<=s.length;i++){if(${hF}(s.substr(i,9))===${sequentumHash}){${b}="${QUICK}automation_globals";break;}}}}catch{${b}="${QUICK}probe_incomplete";}}`,
  );

  {
    const ok = rName(),
      i = rName();
    checks.push(
      `if(!${b}){try{if(navigator.mimeTypes){var ${ok}=Object.getPrototypeOf(navigator.mimeTypes)===MimeTypeArray.prototype;for(var ${i}=0;${i}<navigator.mimeTypes.length&&${ok};${i}++){${ok}=Object.getPrototypeOf(navigator.mimeTypes[${i}])===MimeType.prototype;}if(!${ok})${b}="${QUICK}plugin_prototypes_forged";}}catch{}}`,
    );
  }

  checks.push(
    `if(!${b}){try{for(const n of ${seen}){var u=n.lastIndexOf('_');if(u>3&&u<n.length-1){var suf=n.slice(u+1);var hh=${hF}(suf);if(hh===${h("Array")}||hh===${h("Promise")}||hh===${h("Symbol")}){${b}="${QUICK}automation_globals";break;}}}}catch{}}`,
  );

  shuffle(checks);

  return `let ${b}="";try{${checks.join("")}}catch{${b}="${QUICK}probe_incomplete"}if(${b})${agAll}.push(${b});`;
}

const CDP_PROBE = `function(E,C,w,n){var p=0,k=0,e,m="[cap] this message is part of our checks and is safe to ignore",s=Object.getOwnPropertyDescriptor(E,"prepareStackTrace");if(!s||s.configurable){Object.defineProperty(E,"prepareStackTrace",{configurable:true,writable:true,value:function(x){if(x===e)p++;return String(x)}});try{for(var i=0;i<3;i++){e=new E(m);C.debug(e)}}finally{if(s)Object.defineProperty(E,"prepareStackTrace",s);else delete E.prepareStackTrace}}var X=class extends E{get name(){k++;return "Error"}};for(var j=0;j<3;j++)C.debug(new X(m));return p>0||(k>6&&(typeof w.chrome!=="undefined"||!!n.userAgentData))}`;

const COLLECTOR_HEAD = `function($W,$F,$cfg,$cdp){
var $ap=Reflect.apply,$gopd=Object.getOwnPropertyDescriptor,$ael=$F.EventTarget.prototype.addEventListener,$rel0=$F.EventTarget.prototype.removeEventListener,$fnow=$F.Performance.prototype.now,$tsg=$gopd($F.Event.prototype,"timeStamp").get;
var $gets={};["performance","innerWidth","innerHeight"].forEach(function($k){try{var $d=$gopd($F,$k)||$gopd($F.Window.prototype,$k);if($d&&$d.get)$gets[$k]=$d.get}catch($x){}});
var $read=function($o,$k){try{return $o[$k]}catch($x){}try{if($gets[$k])return $ap($gets[$k],$o,[])}catch($x){}return null};
var $D=$W.document,$perf=$read($W,"performance"),$offs=[],$seen=[],$opt={capture:true,passive:true},$mo=null,$io=null,$ia=null,$trace=null,$au=0;
var $pnow=function(){try{return $ap($fnow,$perf,[])}catch($x){return $ap($fnow,$F.performance,[])}};
var $origin=$pnow();
var $on=function($t,$y,$f,$o){var $p=$o||$opt,$g=function($e){try{$ap($tsg,$e,[])}catch($x){return}return $ap($f,this,[$e])};$ap($ael,$t,[$y,$g,$p]);$offs.push(function(){$ap($rel0,$t,[$y,$g,$p])})};
#[
var $mark=function($c){if($seen.indexOf($c)<0)$seen.push($c)};
var $scan=function($r){for(var $i=0;$i<$cfg.marks.length;$i++){var $m=$cfg.marks[$i];if($seen.indexOf($m[0])>=0)continue;try{if(($m[1]&&(($r.matches&&$r.matches($m[1]))||($r.querySelector&&$r.querySelector($m[1]))))||($m[2]&&$m[2].some(function($g){return $g.indexOf("navigator.")===0?$g.slice(10) in $W.navigator:$g in $W})))$mark($m[0])}catch($e){}}};
var $comet=function(){try{var $h=$D.body||$D.documentElement;if($seen.indexOf("comet")>=0||!$h)return;var $d=$D.createElement("div");$d.id="pplx-agent-0_0-overlay-stop-button";$d.style.cssText="position:absolute;left:-99999px;visibility:hidden";$h.appendChild($d);var $s=$W.getComputedStyle($d);if($s.zIndex==="2147483647"&&$s.minHeight==="32px")$mark("comet");$d.remove()}catch($e){}};
var $sens=function($e){try{var $t=$e.composedPath()[0];return !!($t&&$t.closest&&$t.closest($cfg.sens))}catch($x){return false}};
#]
#[
if($cfg.ia){try{var $cnt=[0,0];var $syn=function($e){if($e.isTrusted||$sens($e))return;if($e.type==="click")$cnt[0]=Math.min(255,$cnt[0]+1);else $cnt[1]=Math.min(255,$cnt[1]+1)};$on($W,"click",$syn);$on($W,"keydown",$syn);$ia=$cnt}catch($x){$ia=null}}
`;

const COLLECTOR_TRACE = `#(
if($cfg.bh){try{$trace=(function(){
var $moves=[],$keys=[],$open=new Map(),$recent=[],$n=[0,0,0,0,0,0,0,0,0,0,0],$lastKey=-Infinity,$shift=false,$lsi=-Infinity,$ls=-Infinity,$us=-1,$sx=$W.scrollX,$sy=$W.scrollY,$act=null,$vis=-1,$press=null,$pt={mouse:0,pen:1,touch:2};
#[
var $rel=function($t){return Math.max(0,Math.round(($t-$origin)*10)/10)};
var $ts=function($e){var $t=$ap($tsg,$e,[]),$p=$pnow();return $t>0&&$t<$p+1000?$t:$p};
var $r1=function($x){return Math.round($x*10)/10};
var $r2=function($x){return Math.round($x*100)/100};
var $ptype=function($e){return Object.prototype.hasOwnProperty.call($pt,$e.pointerType)?$pt[$e.pointerType]:0};
var $touch=function($t){$recent.push($rel($t));if($recent.length>16)$recent.shift()};
var $judge=function($t){if(!($t-$lsi<1000||$t-$origin<1000)){$n[7]++;$us=$rel($t)}};
var $check=function($t){var $x=$W.scrollX,$y=$W.scrollY;if($x===$sx&&$y===$sy)return;$sx=$x;$sy=$y;if($t-$ls>150)$judge($t);$ls=$t};
var $hidden=function(){return $D.visibilityState==="hidden"?1:0};
#]
#[
$on($W,"pointermove",function($e){if(!$e.isTrusted)return;if($e.pointerType==="touch"||$e.pointerType==="pen")$lsi=$ts($e);$check($ts($e));$n[4]++;$touch($ts($e));var $c=1;try{$c=$e.getCoalescedEvents?$e.getCoalescedEvents().length:1}catch($x){}$moves.push([Math.max($rel($ts($e)),$moves.length?$moves[$moves.length-1][0]:0),$r2($e.clientX),$r2($e.clientY),Math.min($c,1000),$ptype($e)]);if($moves.length>320)$moves.shift()});
$on($W,"pointerdown",function($e){if(!$e.isTrusted)return;$n[6]++;$check($ts($e));$lsi=$ts($e);$touch($ts($e))});
$on($W,"click",function($e){if(!$e.isTrusted)$n[0]++});
$on($W,"keydown",function($e){if(!$e.isTrusted){$n[1]++;return}$touch($ts($e));$lsi=$ts($e);$check($ts($e));$lastKey=$ts($e);if($e.key==="Shift")$shift=true;if($e.repeat||$e.isComposing||$sens($e))return;if($e.shiftKey&&!$shift&&$e.key&&$e.key.length===1&&$e.key!==$e.key.toLowerCase())$n[10]++;$n[5]++;var $en=[$rel($ts($e)),-1];$keys.push($en);if($keys.length>64)$keys.shift();$open.set($e.code||$e.key,$en)});
$on($W,"keyup",function($e){if(!$e.isTrusted)return;if($e.key==="Shift")$shift=false;var $id=$e.code||$e.key,$en=$open.get($id);if(!$en)return;$open.delete($id);var $dw=$r1($rel($ts($e))-$en[0]);$en[1]=$dw<0?-1:Math.min(60000,$dw)});
$on($W,"wheel",function($e){if(!$e.isTrusted)return;$n[2]++;$lsi=$ts($e);$check($ts($e));$touch($ts($e))});
$on($W,"scroll",function($e){var $t=$ts($e),$mv=$W.scrollX!==$sx||$W.scrollY!==$sy;$sx=$W.scrollX;$sy=$W.scrollY;if($mv&&$t-$ls>150)$judge($t);$ls=$t});
$on($W,"paste",function(){$n[3]++});
$on($W,"input",function($e){if(!$e.isTrusted){$n[9]++;return}if($e.inputType==="insertText"&&!$e.isComposing&&$ts($e)-$lastKey>50&&!$sens($e))$n[8]++});
#(
var $trg=null;try{var $rt=$F.frameElement&&$F.frameElement.getRootNode();$trg=$rt&&$rt!==$D&&$rt.querySelector?$rt.querySelector(".captcha-trigger"):null}catch($x){}
if($trg){
#[
try{$io=new $W.IntersectionObserver(function($es){for(var $i=0;$i<$es.length;$i++){if($es[$i].isIntersecting&&$vis<0){$vis=$rel($es[$i].time);$io.disconnect()}}});$io.observe($trg)}catch($x){}
var $pa=function($e){var $r=$trg.getBoundingClientRect();return {k:0,tr:$e.isTrusted?1:0,hid:$hidden(),pt:$ptype($e),t:$rel($ts($e)),u:-1,x:$r1($e.clientX),y:$r1($e.clientY),cx:$r1($e.clientX-($r.left+$r.width/2)),cy:$r1($e.clientY-($r.top+$r.height/2)),w:$r1($r.width),h:$r1($r.height),sox:$r1($e.screenX-$e.clientX),soy:$r1($e.screenY-$e.clientY),cw:$r1(Math.min(10000,$e.width||0)),ch:$r1(Math.min(10000,$e.height||0)),pr:Math.max(0,Math.min(1,$e.pressure||0))}};
$on($trg,"pointerdown",function($e){if($e.button!==0)return;$press=$pa($e)},{passive:true});
$on($trg,"pointerup",function($e){if($press&&$press.u<0)$press.u=$rel($ts($e));if(!$e.isTrusted&&$press)$press.tr=0},{passive:true});
$on($trg,"click",function($e){var $t=$rel($ts($e));if($press&&$t-$press.t<5000){if(!$e.isTrusted)$press.tr=0;$act=$press}else if(!($act&&$act.k===1&&$t-$act.t<1000)){$act={k:2,tr:$e.isTrusted?1:0,hid:$hidden(),t:$t,u:-1}}$press=null},{passive:true});
$on($trg,"keydown",function($e){if($e.target!==$trg||$e.repeat)return;if($e.key!=="Enter"&&$e.key!==" ")return;var $a={k:1,tr:$e.isTrusted?1:0,hid:$hidden(),t:$rel($ts($e)),u:-1};$act=$a;var $cd=$e.code||$e.key;var $up=function($v){if(($v.code||$v.key)!==$cd)return;$a.u=$rel($ts($v));$W.removeEventListener("keyup",$up,true)};$W.addEventListener("keyup",$up,true);$offs.push(function(){$W.removeEventListener("keyup",$up,true)})},{passive:true});
#]
}
#)
#]
return function(){var $a=$act,$at=$a?$a.t:Infinity,$last=0;for(var $i=0;$i<$recent.length;$i++){var $t=$recent[$i];if($t<$at-100&&$t>$last)$last=$t}var $fs=0;try{$fs=$D.fullscreenElement?1:0}catch($x){}var $best=Infinity,$dl=Date.now()+5;for(var $j=0;$j<3&&Date.now()<$dl;$j++){var $p=$pnow(),$q=$p;while($q===$p&&Date.now()<$dl)$q=$pnow();if($q>$p)$best=Math.min($best,$q-$p)}
return {v:1,res:isFinite($best)?Math.min(1000,$r1($best*1000)/1000):1000,now:$rel($pnow()),vis:$vis>=0?$vis:-1,last:$a?$last:-1,us:$us,env:[$W.innerWidth,$W.innerHeight,$r1($W.devicePixelRatio||1),$W.matchMedia&&$W.matchMedia("(pointer: fine)").matches?1:0,$fs,$W.outerHeight-$W.innerHeight,$W.screenX||0,$W.screenY||0],n:$n.slice(),m:$moves,k:$keys,a:$a}};
})()}catch($x){$trace=null}}
#)
`;

const COLLECTOR_TAIL = `try{$scan($D)}catch($x){}$comet();
try{["Array","Promise","Symbol","JSON","Window","ShadowRoot","Proxy","Object"].forEach(function($n){var $k="cdc_adoQpoasnfa76pfcZLmcfl_"+$n;var $pd=$gopd($W,$k),$pg=$pd&&$pd.get;if($pd&&!($pg&&$pd.configurable)){$au|=2;return}if($W===window)return;var $g=function(){$au|=2;if($pg)$ap($pg,$W,[])};Object.defineProperty($W,$k,{configurable:true,get:$g});$offs.push(function(){try{if($gopd($W,$k).get===$g)delete $W[$k]}catch($x){}})})}catch($x){}
var $kf=function(){try{var $ss=$D.styleSheets,$c=0;for(var $i=0;$i<$ss.length&&$c<4000;$i++){var $rs;try{$rs=$ss[$i].cssRules}catch($x){continue}for(var $j=0;$j<$rs.length&&$c<4000;$j++,$c++)if($rs[$j].type===7&&$rs[$j].name==="show-pointer-ani")return true}}catch($x){}return false};
try{var $fo=new $W.MutationObserver(function($rs){for(var $i=0;$i<$rs.length;$i++)for(var $j=0;$j<$rs[$i].addedNodes.length;$j++){var $n=$rs[$i].addedNodes[$j];if($n.nodeType===1&&$n.tagName==="DIV"&&/show-pointer-ani/.test($n.getAttribute("style")||""))$au|=1}});$fo.observe($D.body||$D.documentElement,{childList:true});$offs.push(function(){$fo.disconnect()})}catch($x){}
if($cfg.bh||$cfg.ia){try{$mo=new $W.MutationObserver(function($rs){for(var $i=0;$i<$rs.length;$i++){var $r=$rs[$i];if($r.type==="attributes"){if(Object.prototype.hasOwnProperty.call($cfg.attrs,$r.attributeName))$mark($cfg.attrs[$r.attributeName]);continue}for(var $j=0;$j<$r.addedNodes.length;$j++){if($r.addedNodes[$j].nodeType===1)$scan($r.addedNodes[$j])}}});$mo.observe($D.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:Object.keys($cfg.attrs)})}catch($x){}}
#]
var $out={};
#[
$out.host=function(){var $o={};try{var $nv=$W.navigator;$o.nav={ua:$nv.userAgent,platform:$nv.platform,languages:($nv.languages||[]).join(","),hc:$nv.hardwareConcurrency,brands:$nv.userAgentData?$nv.userAgentData.brands.map(function($x){return $x.brand+"/"+$x.version}).join(","):null,webdriver:$nv.webdriver===true,ddg:typeof $nv.duckduckgo==="object"}}catch($x){}try{var $gn=Object.getOwnPropertyNames($W.navigator.geolocation);$o.loc=$gn.indexOf("getCurrentPosition")>=0||$gn.indexOf("watchPosition")>=0}catch($x){}try{var $en=$F.Performance.prototype.getEntriesByType.call($perf,"navigation")[0];$o.doc=!!$en&&$en.nextHopProtocol===""&&$en.transferSize>0&&($en.deliveryType||"")===""&&$en.workerStart===0}catch($x){}try{$o.cdp=!!$cdp($W.Error,$W.console,$W,$W.navigator)}catch($x){}$o.au=$au|($kf()?1:0);try{var $at=$D.documentElement.attributes,$an=[];for(var $i=0;$i<$at.length&&$an.length<16;$i++)$an.push(String($at[$i].name).slice(0,48));$o.ha=$an}catch($x){}try{var $ecs=$read($perf,"eventCounts");if($ecs){var $eg=$F.EventCounts&&$F.EventCounts.prototype.get;var $ecg=function($k){var $v;try{$v=$ap($eg,$ecs,[$k])}catch($x){$v=$ecs.get($k)}return typeof $v==="number"&&$v>=0?Math.min(1e6,$v):0};$o.ec=[$ecg("pointerdown"),$ecg("click"),$ecg("keydown")]}}catch($x){}try{var $pr=$W.process;if("__TAURI_INTERNALS__" in $W||"__TAURI__" in $W)$o.app="tauri";else if(String($W.navigator.userAgent).indexOf(" Electron/")>=0||!!($pr&&$pr.versions&&$pr.versions.electron))$o.app="electron"}catch($x){}try{$o.dm=["fullscreen","standalone","minimal-ui"].some(function($m){return $W.matchMedia("(display-mode: "+$m+")").matches})||$W.navigator.standalone===true}catch($x){}return $o};
$out.marks=function(){try{$scan($D)}catch($x){}$comet();return $seen.slice()};
$out.vp=function(){var $w=$read($W,"innerWidth"),$h=$read($W,"innerHeight");return typeof $w==="number"&&typeof $h==="number"?[$w,$h]:null};
$out.ia=function(){return $ia?$ia.slice():null};
$out.trace=function(){return $trace?$trace():null};
$out.stop=function(){for(var $i=0;$i<$offs.length;$i++){try{$offs[$i]()}catch($x){}}$offs=[];if($mo)$mo.disconnect();if($io)$io.disconnect()};
#]
return $out}`;

const WASM_PROBE = `(function(){try{return new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])) instanceof WebAssembly.Module?1:0}catch(e){return 0}})()`;

const NATIVE_PRELUDE = String.raw`var $ap,$keys,$isArr,$sort,$cca,$fcc,$nts,$pnow,$pobj,$P,$ce=0,$gs=0;
var $ok=(function(){try{var $fts=Function.prototype.toString,$app=Reflect.apply,$idx=String.prototype.indexOf;
var $nat=function($f){return typeof $f==="function"&&$app($idx,$app($fts,$f,[]),["[native code]"])>0};
if(!$nat($fts)){if(typeof $fts!=="function")return false;var $src=$app($fts,$fts,[]);if($src.length>400||!/^toString\(\) \{\s*const (\w+) = \w+\.get\(this\);\s*if \(\1 !== void 0\) return \w+ \+ \1 \+ \w+;\s*try \{\s*return \w+\.call\(\w+, this\);\s*\} catch \((\w+)\) \{\s*throw \w+\(\2\), \2;/.test($src))return false;$gs=1}
var $list=[$app,$idx,Object.keys,Array.isArray,Array.prototype.sort,Array.prototype.slice,Array.prototype.indexOf,Array.prototype.push,String.prototype.charCodeAt,String.fromCharCode,Number.prototype.toString,Object.freeze,Object.defineProperty,Performance.prototype.now,Math.round,Math.max,Math.min,eval,Function,EvalError,Object.getOwnPropertyDescriptor(Event.prototype,"timeStamp").get];
if(typeof EventTarget.prototype.addEventListener!=="function")return false;
for(var $i=0;$i<$list.length;$i++)if(!$nat($list[$i]))return false;
var $EE=EvalError,$ev=null,$fn=null;
$app(EventTarget.prototype.addEventListener,document,["securitypolicyviolation",function($e){try{if($ce===1&&$e.isTrusted&&$e.blockedURI==="eval"&&$app($idx,""+$e.violatedDirective,["script-src"])===0)$ce=2}catch($x){}},true]);
try{(0,eval)("0")}catch($x){$ev=$x}
try{Function("")}catch($x){$fn=$x}
if(($ev===null)!==($fn===null))return false;
if($ev!==null){if(!($ev instanceof $EE)||!($fn instanceof $EE))return false;$ce=1}
$ap=$app;$keys=Object.keys;$isArr=Array.isArray;$sort=Array.prototype.sort;$cca=String.prototype.charCodeAt;$fcc=String.fromCharCode;$nts=Number.prototype.toString;$pnow=Performance.prototype.now;$pobj=performance;$P=parent;
var $fz=Object.freeze,$dp=Object.defineProperty;
var $objs=[Object.prototype,Array.prototype,String.prototype,Number.prototype,Boolean.prototype,Function.prototype,Promise.prototype,Performance.prototype,Object,Array,String,Number,JSON,Math,Reflect,Promise];
for(var $j=0;$j<$objs.length;$j++)$fz($objs[$j]);
var $g=["Object","Array","String","Number","JSON","Math","Reflect","Promise","Function","performance","parent"];
for(var $k=0;$k<$g.length;$k++){try{$dp(window,$g[$k],{value:window[$g[$k]],writable:false,configurable:false})}catch($x){}}
return true}catch($x){return false}})();
#[
var $now=function(){return $ap($pnow,$pobj,[])};
var $Q=function($s){var $o='"';for(var $i=0;$i<$s.length;$i++){var $c=$ap($cca,$s,[$i]);if($c===34)$o+='\\"';else if($c===92)$o+='\\\\';else if($c<32)$o+=$c===8?'\\b':$c===12?'\\f':$c===10?'\\n':$c===13?'\\r':$c===9?'\\t':'\\u00'+($c<16?'0':'')+$ap($nts,$c,[16]);else if($c>=55296&&$c<=57343){var $n=$i+1<$s.length?$ap($cca,$s,[$i+1]):0;if($c<=56319&&$n>=56320&&$n<=57343){$o+=$fcc($c,$n);$i++}else $o+='\\u'+$ap($nts,$c,[16])}else $o+=$fcc($c)}return $o+'"'};
var $S=function($v){if($v===null)return "null";var $t=typeof $v;if($t==="boolean")return $v?"true":"false";if($t==="number")return $v===$v&&$v!==1/0&&$v!==-1/0?""+$v:"null";if($t==="string")return $Q($v);if($t!=="object")return undefined;var $o,$i,$x;if($isArr($v)){$o="[";for($i=0;$i<$v.length;$i++){$x=$S($v[$i]);$o+=($i?",":"")+($x===undefined?"null":$x)}return $o+"]"}var $k=$ap($sort,$keys($v),[]),$f=true;$o="{";for($i=0;$i<$k.length;$i++){$x=$S($v[$k[$i]]);if($x===undefined)continue;$o+=($f?"":",")+$Q($k[$i])+":"+$x;$f=false}return $o+"}"};
var $H=function($s,$seed){var $h=$seed>>>0;for(var $i=0;$i<$s.length;$i++){$h^=$ap($cca,$s,[$i]);$h=($h+($h<<1)+($h<<4)+($h<<7)+($h<<8)+($h<<24))>>>0}return $h>>>0};
#]
`;

const nameTemplate = (src) => {
  const slots = new Map();
  const piece = (line) => {
    const parts = line.split(/(\$[A-Za-z][A-Za-z0-9]*)/);
    const refs = [];
    for (let i = 1; i < parts.length; i += 2) {
      if (!slots.has(parts[i])) slots.set(parts[i], slots.size);
      refs.push(slots.get(parts[i]));
    }
    return { text: parts.filter((_, i) => i % 2 === 0), refs };
  };
  const root = { parts: [], mixed: false };
  const open = [root];
  for (const line of src.split("\n")) {
    if (line === "#[" || line === "#(") {
      const group = { parts: [], mixed: line === "#[" };
      open.at(-1).parts.push(group);
      open.push(group);
    } else if (line === "#]" || line === "#)") open.pop();
    else if (line) open.at(-1).parts.push(piece(line));
  }
  return { root, slots };
};

const PRELUDE_PARTS = nameTemplate(NATIVE_PRELUDE);
const COLLECTOR_PARTS = nameTemplate(`${COLLECTOR_HEAD}${COLLECTOR_TAIL}`);
const TRACE_COLLECTOR_PARTS = nameTemplate(
  `${COLLECTOR_HEAD}${COLLECTOR_TRACE}${COLLECTOR_TAIL}`,
);

function randomizeNames({ root, slots }, names = []) {
  for (let i = 0; i < slots.size; i++) names.push(rName());
  const render = (node) => {
    if (node.parts) {
      const out = node.parts.map(render);
      return (node.mixed ? shuffle(out) : out).join("");
    }
    let out = node.text[0];
    for (let i = 0; i < node.refs.length; i++)
      out += names[node.refs[i]] + node.text[i + 1];
    return out;
  };
  return render(root);
}

const FRAME_GLOBALS = JSON.stringify(
  AGENT_MARKS.filter((m) => m[2]).map((m) => [m[0], m[2]]),
);

function buildAgentScan({
  agAll,
  hF,
  hSet,
  winHashes,
  prefixHashes,
  seen,
  node,
  auto,
  geo,
}) {
  const add = rName();
  const cdpProbe = rName();
  const c = rName();
  const i = rName();
  const list = rName();
  const el = rName();
  const cs = rName();
  const err = rName();
  const parts = [
    `try{var ${list}=${FRAME_GLOBALS};for(var ${i}=0;${i}<${list}.length;${i}++){if(${list}[${i}][1].some(function(${c}){return ${c}.indexOf("navigator.")===0?${c}.slice(10) in navigator:${c} in window}))${add}(${list}[${i}][0])}}catch(${err}){}`,
    `if(${auto})${add}("automation");`,
    `if(${geo})${add}("geo_spoof");`,
    `try{var ${el}=document.createElement("div");${el}.id="pplx-agent-0_0-overlay-stop-button";${el}.style.cssText="position:absolute;left:-99999px;visibility:hidden";document.body.appendChild(${el});var ${cs}=getComputedStyle(${el});if(${cs}.zIndex==="2147483647"&&${cs}.minHeight==="32px")${add}("comet");${el}.remove()}catch(${err}){}`,
    `try{if(${cdpProbe}(Error,console,window,navigator))${add}("cdp_trap")}catch(${err}){}`,
    `try{if(!/\\{\\s*\\[native code\\]\\s*\\}/.test(Function.prototype.toString.call(Element.prototype.attachShadow)))${add}("shadow_patched")}catch(${err}){}`,
  ];
  const walk = `var ${seen}=[],${node}=false,${auto}=false;try{${seen}=Object.getOwnPropertyNames(window);for(var ${i}=0;${i}<${seen}.length;${i}++){var ${c}=${seen}[${i}],${cs}=${hF}(${c});if(${hSet}(${node}s,${cs}))${node}=true;if(!${auto})${auto}=${hSet}(${winHashes},${cs})||${hSet}(${prefixHashes},${hF}(${c}.slice(0,4)))||${hSet}(${prefixHashes},${hF}(${c}.slice(0,5)))||${hSet}(${prefixHashes},${hF}(${c}.slice(0,10)))}}catch(${err}){${node}=true}`;
  return {
    first: [
      walk,
      `var ${add}=function(${c}){if(${agAll}.indexOf(${c})<0)${agAll}.push(${c})};`,
      `var ${cdpProbe}=${CDP_PROBE};`,
    ],
    parts,
  };
}

const literal = (v) => {
  if (Array.isArray(v)) return `[${v.map(literal).join(",")}]`;
  if (isPlain(v)) {
    return `{${Object.entries(v)
      .map(([k, x]) => `[${JSON.stringify(k)}]:${literal(x)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
};

function buildClientScript({
  id,
  vars,
  initVals,
  clientEqs,
  blockAutomatedBrowsers,
  checkSeed,
  seedKeys,
  salts,
  fold,
  cfg,
  noWasm,
  sg,
  layout,
  drawing,
  cssProgram,
  compress,
}) {
  const { top, probe, renamed } = layoutSlots(layout);
  const pack = rName();
  const seal = rName();
  const checkSeed2 = randomInt(1, 0x7fffffff);
  const h1 = hashWith(checkSeed);
  const h2 = hashWith(checkSeed2);
  const h = (s) => h1(s) * 2097152 + (h2(s) & 2097151);
  const winHashes = JSON.stringify(WINDOW_PROP_MARKERS.map(h));
  const prefixHashes = JSON.stringify(WINDOW_PREFIX_MARKERS.map(h));
  const pn = [];
  const prelude = randomizeNames(PRELUDE_PARTS, pn);
  const N = (k) => pn[PRELUDE_PARTS.slots.get(k)];
  const hF = rName();
  const hSet = rName();
  const evalLocalVar = rLongName();
  const evalSecret = randomInt(1_000_000, 0x7fffffff);
  const evalA = rName();
  const evalB = rName();
  const evalC = rName();
  const helpers =
    `function ${hF}(s){return ${N("$H")}(s,${checkSeed})*2097152+(${N("$H")}(s,${checkSeed2})&2097151)}` +
    `function ${hSet}(a,v){for(var i=0;i<a.length;i++)if(a[i]===v)return true;return false;}`;

  const dvKey = rName();
  const nKey = rLongName();
  const outKey = rName();
  const pKey = rName();
  const agAll = rName();
  const seen = rName();
  const node = rLongName();
  const auto = rName();
  const blockChecks = blockAutomatedBrowsers
    ? [buildBlockChecks({ b: rName(), agAll, hF, hSet, h, seen, auto })]
    : [];
  const col = rName();
  const fin = rName();
  const finP = rName();
  const t0 = rName();
  const data = rName();
  const ser = rName();
  const g1 = rName();
  const g2 = rName();
  const mk = rName();
  const st = rName();
  const res = rName();
  const emit = rName();
  const lw = rName();
  const iso = rName();
  const nonce = JSON.stringify(id);
  const mix = vars.map((v) => `${dvKey}[${JSON.stringify(v)}]`).join('+","+');
  const observe = cfg.bh === 1 || cfg.ia === 1;
  const agentScan = buildAgentScan({
    agAll,
    hF,
    hSet,
    winHashes,
    prefixHashes,
    seen,
    node,
    auto,
    geo: N("$gs"),
  });

  const nodeNames = `var ${node}s=${JSON.stringify(["Bun", "process", "module", "require", "global", "__dirname", "Deno"].map(h))};`;

  const envChecks = [
    `try{const ${nKey}a=(new Error()).stack||'';if(${nKey}a.indexOf('node:internal')!==-1||${nKey}a.indexOf('moduleEvaluation')!==-1||${nKey}a.indexOf('loadAndEvaluateModule')!==-1||${nKey}a.indexOf('file:///')!==-1||${nKey}a.indexOf('[eval]')!==-1||/\\(native:/.test(${nKey}a))return null;}catch{return null}`,

    `if (typeof HTMLElement !== 'function' || typeof Window !== 'function' || typeof Document !== 'function' || typeof Navigator !== 'function' || typeof Node !== 'function') return null; if (!(navigator instanceof Navigator) || !(document instanceof Document) || !(window instanceof Window) || !(document.body instanceof HTMLElement)) return null; if (globalThis !== window || window.self !== window || document.defaultView !== window) return null;`,

    `try{const ${nKey}b=Object.prototype.toString;if(${hF}(${nKey}b.call(navigator))!==${h("[object Navigator]")}||${hF}(${nKey}b.call(window))!==${h("[object Window]")}||${hF}(${nKey}b.call(document))!==${h("[object HTMLDocument]")})return null;}catch{return null}`,

    `try{if(typeof EventTarget!=='function'||!(document.body instanceof EventTarget)||!(window instanceof EventTarget))return null;const ${nKey}c=document.createElement('div');let ${nKey}d=0;const ${nKey}e='_c'+(Date.now()&0xffff).toString(36);const ${nKey}f=(e)=>{if(e&&e.detail===0xc0de)${nKey}d++;};${nKey}c.addEventListener(${nKey}e,${nKey}f);${nKey}c.dispatchEvent(new CustomEvent(${nKey}e,{detail:0xc0de}));${nKey}c.dispatchEvent(new CustomEvent(${nKey}e,{detail:0xc0de}));${nKey}c.removeEventListener(${nKey}e,${nKey}f);${nKey}c.dispatchEvent(new CustomEvent(${nKey}e,{detail:0xc0de}));if(${nKey}d!==2)return null;}catch{return null}`,

    `if(!${N("$ce")}){try{const ${nKey}g=new Function('return this');const ${nKey}h=${nKey}g();if(${nKey}h!==globalThis)return null;const ${nKey}k=new Function('a','b','c','return a+b+c');if(${nKey}k.length!==3)return null;if(${nKey}k(10,20,30)!==60)return null;const ${nKey}l=Function.prototype.toString.call(${nKey}k);if(${nKey}l.indexOf('return a+b+c')===-1)return null;if(${nKey}l.indexOf('apply')!==-1||${nKey}l.indexOf('callArgs')!==-1||${nKey}l.indexOf('Reflect.')!==-1)return null;let ${nKey}m=null;try{new Function('throw new Error("x")')();}catch(${nKey}n){${nKey}m=${nKey}n;}if(!${nKey}m||!${nKey}m.stack)return null;const ${nKey}o=${nKey}m.stack;if(${nKey}o.indexOf('node:internal')!==-1||${nKey}o.indexOf('moduleEvaluation')!==-1||${nKey}o.indexOf('file:///')!==-1||${nKey}o.indexOf('[eval]')!==-1||/\\(native:/.test(${nKey}o))return null;}catch{return null}}`,

    `if(!${N("$ce")}){try{const ${nKey}p=(0,eval);const ${nKey}q=${nKey}p('this');if(${nKey}q!==globalThis)return null;}catch{return null}}`,

    `try{const ${nKey}s=(function(){return this;})();if(!${nKey}s||${nKey}s!==globalThis||${nKey}s!==window)return null;}catch{return null}`,

    `if(!${N("$ce")}){try{if(!new Function(${JSON.stringify(`try{var ${evalLocalVar}=${evalSecret};var ${evalA}='${evalLocalVar.slice(0, 2)}';var ${evalB}='${evalLocalVar.slice(2)}';var ${evalC}=${evalA}+${evalB};var ${evalLocalVar}r1=(0,eval)('typeof '+${evalC});if(${evalLocalVar}r1!=='undefined')return false;var ${evalLocalVar}r2=eval(${evalC});if(${evalLocalVar}r2!==${evalSecret})return false;var ${evalLocalVar}r3=eval(${evalA}+${evalB}+'+1');if(${evalLocalVar}r3!==${evalSecret + 1})return false;var ${evalLocalVar}arr=['(','(',')','=','>','t','h','i','s',')','(',')'];var ${evalLocalVar}arrow=(0,eval)(${evalLocalVar}arr.join(''));if(${evalLocalVar}arrow!==globalThis)return false;var ${evalLocalVar}r4=eval('(function(){return '+${evalC}+'*2;})()');if(${evalLocalVar}r4!==${evalSecret * 2})return false;return true;}catch{return false}`)})())return null;}catch{return null}}`,

    `if(${node})return null;`,
  ];

  const folds = vars
    .map((v, i) => {
      const k = JSON.stringify(v);
      const extra = `${i === fold[0] ? `^${g1}` : ""}${i === fold[1] ? `^${g2}` : ""}`;
      return `${st}[${k}]=((${dvKey}[${k}]^${salts[i]}${extra})&0x7FFFFFFF)%900000+100000;`;
    })
    .join("");

  const collected = shuffle(
    [
      `v:1`,
      `el:Math.max(0,Math.round(${N("$now")}()-${t0}))`,
      `p:${pKey}`,
      `vp:${col}?${col}.vp():null`,
      `hp:${col}?${col}.host():null`,
      `ag:${agAll}.slice(0,${MAX_BOUND_CODES})`,
      `ce:${N("$ce")}`,
      `ia:${cfg.ia ? `${col}?${col}.ia():null` : "null"}`,
      `bh:${cfg.bh ? `${col}?${col}.trace():null` : "null"}`,
      ...(noWasm ? [`wa:${WASM_PROBE}`] : []),
    ].map((e) =>
      e.replace(/^(\w+):(.*)$/s, (_m, k, v) => `${data}[${top[k]}]=${v};`),
    ),
  ).join("");
  const encode = clientSealer(layout, {
    pack,
    seal,
    hash: N("$H"),
    compress,
  });
  const probeCode = buildProbe(
    pKey,
    sg,
    (k) => probe[k],
    drawing,
    cssProgram,
    encode,
  ).replace(LABEL, (whole, before, name) =>
    renamed.has(name) ? `${before}${renamed.get(name)}:` : whole,
  );

  const post = (m) => `${N("$P")}.postMessage(${m},"*")`;
  return `(function(){${prelude}if(!${N("$ok")}){parent.postMessage({type:"cap:error",nonce:${nonce},reason:"natives_tampered"},"*");return}${helpers}var ${iso}=0;try{${N("$P")}.document.nodeType}catch(e){${iso}=1}var ${t0}=${N("$now")}(),${fin},${finP}=new Promise(function(r){${fin}=r}),${col}=null;window.addEventListener("message",function(e){var d=e.data;if(e.source===${N("$P")}&&d&&d.type==="cap:finalize"&&d.nonce===${nonce})${fin}()});try{${col}=(${randomizeNames(cfg.bh ? TRACE_COLLECTOR_PARTS : COLLECTOR_PARTS)})(${iso}?window:parent,window,({["bh"]:${cfg.bh},["ia"]:${cfg.ia},${COLLECTOR_CONFIG}}),${CDP_PROBE})}catch(e){${col}=null}window.addEventListener("pagehide",function(){try{if(${col})${col}.stop()}catch(e){}});${post(`{type:"cap:ready",nonce:${nonce},observe:${observe}}`)};window.onload=async function(){var ${dvKey}=null;try{var ${agAll}=[];${dvKey}=await(async function(){${nodeNames}${shuffle(agentScan.first).join("")}${shuffle([...envChecks, ...blockChecks, ...agentScan.parts]).join("")} var ${vars[0]}=${initVals[0]};var ${vars[1]}=${initVals[1]};var ${vars[2]}=${initVals[2]};var ${vars[3]}=${initVals[3]};${clientEqs} var ${outKey}={};${outKey}["${vars[0]}"]=${vars[0]};${outKey}["${vars[1]}"]=${vars[1]};${outKey}["${vars[2]}"]=${vars[2]};${outKey}["${vars[3]}"]=${vars[3]};return ${outKey};})();if(!${dvKey}||typeof ${dvKey}!=='object')throw 0;${probeCode}var ${emit}=async function(${lw}){if(${col}){var ${mk}=${col}.marks();for(var i=0;i<${mk}.length;i++)if(${agAll}.indexOf(${mk}[i])<0)${agAll}.push(${mk}[i])}${agAll}.sort();var ${data}=[];${collected}if(${lw}){${data}[${top.ia}]=null;${data}[${top.bh}]=null;${data}[${top.lw}]=1}if(${iso}){${data}[${top.ia}]=null;${data}[${top.bh}]=null;${data}[${top.is}]=1}var ${ser}=${N("$S")}(${pack}(${data})),${g1}=${N("$H")}(${ser},(${seedKeys[0][1]}^${N("$H")}(${mix},${seedKeys[0][0]}))>>>0),${g2}=${N("$H")}(${ser},(${seedKeys[1][1]}^${N("$H")}(${mix},${seedKeys[1][0]}))>>>0),${st}={};${folds}return{i:${nonce},state:${st},d:await ${seal}(${ser})}};${observe ? `${post(`{type:"cap:instr",nonce:${nonce},early:true,result:await ${emit}(1)}`)};await ${finP};` : ""}var ${res}=await ${emit}(0);if(${col})${col}.stop();${post(`{type:"cap:instr",nonce:${nonce},result:${res}}`)};}catch(e){try{if(${col})${col}.stop()}catch(x){}${post(`{type:"cap:error",nonce:${nonce},reason:${dvKey}?"script_failed":"env_failed"}`)}}};})();`;
}

const LABEL = /([{,])(\w+):/g;
const SIGNAL_TABLE = /\{(attackGlobals:[^{}]+)\}/.exec(SIGNALS);
const SIGNAL_RUNNERS = new Map(
  SIGNAL_TABLE[1].split(",").map((pair) => pair.split(":")),
);

function unnamedSignals(layout) {
  const { signals } = layoutSlots(layout);
  const list = signals.map((name) => SIGNAL_RUNNERS.get(name)).join(",");
  const order = shuffle(SIGNAL_CUTS.map((_, i) => i));
  let from = 0;
  let code = "";
  for (let i = 0; i < order.length; i++) {
    const [start, end] = SIGNAL_CUTS[i];
    code +=
      SIGNALS.slice(from, start) + SIGNALS.slice(...SIGNAL_CUTS[order[i]]);
    from = end;
  }
  code += SIGNALS.slice(from);
  return code
    .replace(SIGNAL_TABLE[0], () => `[${list}]`)
    .replaceAll("capSignals", rName());
}

const DEFAULT_TTL_MS = 5 * 60 * 1000;

export async function generateInstrumentation(opts = {}) {
  taken.fill(0);
  shortNames = shuffle([...SHORT_NAMES]);
  const id = rHex(32);
  const vars = Array.from({ length: 4 }, () => rVar(12));
  const blockAutomatedBrowsers = opts.blockAutomatedBrowsers === true;
  const blockAutomatedInteractions = opts.blockAutomatedInteractions === true;
  const detectAutomatedInteractions =
    opts.detectAutomatedInteractions === true || blockAutomatedInteractions;
  const behavior = opts.behavior === true;
  const behaviorEnforced = behavior && opts.behaviorEnforced === true;
  const noWasm = opts.noWasm === true;

  let initVals;
  let vals;
  let clientEqs;
  do {
    initVals = [
      fastRnd(10, 250),
      fastRnd(10, 250),
      fastRnd(10, 250),
      fastRnd(10, 250),
    ];
    vals = [...initVals];

    const correctKey = fastRnd(1000, 9000);
    let badKey = fastRnd(1000, 9000);
    while (badKey === correctKey) {
      badKey = fastRnd(1000, 9000);
    }

    vals[0] = toInt32(vals[0] ^ correctKey);

    const fnHelper = rName();
    const domHelper = rName();
    const helperDecls =
      `function ${fnHelper}(a,b,c){function F(d){this.v=function(){return this.k^d;}};var p={k:c};var i=new F(a);i.k=b;F.prototype=p;return i.v()|(new F(b)).v();}` +
      `function ${domHelper}(x,y,z){var d=document.createElement('div');d.style.display='none';document.body.appendChild(d);function A(p,v){for(var i=0;i<8;i++){var c=document.createElement('div');p.appendChild(c);c.textContent=v;if((v&1)==0)p=c;v=v>>1;}return p;}function B(n,r,s){if(!n||n==r)return s%256;while(n.children.length>0)n.removeChild(n.lastElementChild);return B(n.parentNode,r,s+parseInt(n.textContent));}var s=B(A(A(A(d,x),y),z),d,0);d.parentNode.removeChild(d);return s;}`;

    clientEqs = `${helperDecls}${vars[0]}=${vars[0]}^(navigator.userAgent?${correctKey}:${badKey});`;

    for (let i = 0; i < 20; i++) {
      const op = fastRnd(0, 5);
      const dest = fastRnd(0, 3);
      const src1 = fastRnd(0, 3);
      const src2 = fastRnd(0, 3);
      const src3 = fastRnd(0, 3);
      const vD = vars[dest];
      const vS1 = vars[src1];
      const vS2 = vars[src2];
      const vS3 = vars[src3];

      if (op === 0) {
        clientEqs += `${vD}=~(${vD}&${vS1});`;
        vals[dest] = toInt32(~(vals[dest] & vals[src1]));
      } else if (op === 1) {
        clientEqs += `${vD}=${vD}^${vS1};`;
        vals[dest] = toInt32(vals[dest] ^ vals[src1]);
      } else if (op === 2) {
        clientEqs += `${vD}=${vD}|${vS1};`;
        vals[dest] = toInt32(vals[dest] | vals[src1]);
      } else if (op === 3) {
        clientEqs += `${vD}=${vD}&${vS1};`;
        vals[dest] = toInt32(vals[dest] & vals[src1]);
      } else if (op === 4) {
        clientEqs += `${vD}=${fnHelper}(${vS1},${vS2},${vD});`;
        vals[dest] = toInt32(
          (vals[src2] ^ vals[src1]) | (vals[dest] ^ vals[src2]),
        );
      } else {
        clientEqs += `${vD}=${domHelper}(${vS1},${vS2},${vS3});`;
        vals[dest] = toInt32(domSumMock(vals[src1], vals[src2], vals[src3]));
      }
    }
  } while (vals.filter((v) => v !== 0).length < 2);

  const salts = [
    fastRnd(100_000, 999_999),
    fastRnd(100_000, 999_999),
    fastRnd(100_000, 999_999),
    fastRnd(100_000, 999_999),
  ];
  const seeds = [randomInt(1, 0x7fffffff), randomInt(1, 0x7fffffff)];
  const checkSeed = randomInt(1, 0x7fffffff);
  const seedKeys = seeds.map((seed) => {
    const c = randomInt(1, 0x7fffffff);
    return [c, toInt32(seed ^ hashWith(c)(vals.join(",")))];
  });
  const first = fastRnd(0, 3);
  const fold = [first, (first + fastRnd(1, 3)) % 4];
  const layout = makeLayout();
  const drawingSeed = randomInt(1, 0x7fffffff);
  const binding = {
    pv: vals,
    sl: salts,
    hs: seeds,
    j: fold,
    ly: layout,
    dr: drawingSeed,
    css: randomInt(1, 0x7fffffff),
  };

  const sg = rVar(12);
  const script = buildClientScript({
    id,
    vars,
    initVals,
    clientEqs,
    blockAutomatedBrowsers,
    checkSeed,
    seedKeys,
    salts,
    fold,
    cfg: {
      bh: behavior ? 1 : 0,
      ia: detectAutomatedInteractions ? 1 : 0,
    },
    noWasm,
    sg,
    layout,
    drawing: makeDrawing(drawingSeed),
    cssProgram: makeCssProgram(binding.css),
    compress: opts.compress !== false,
  });

  const level = Math.max(1, Math.min(10, opts.obfuscationLevel ?? 5));

  let finalScript = script;
  if (level > 3) {
    const obfuscator = level > 7 && (await getObfuscator());
    if (!obfuscator) {
      finalScript = customObfuscateStrings(script);
    } else {
      const opts2 = {
        compact: true,
        ignoreRequireImports: true,
        identifierNamesGenerator: "mangled-shuffled",
        stringArray: true,
        stringArrayThreshold: 0.75,
        stringArrayEncoding: level >= 8 ? ["rc4"] : ["base64"],
        splitStrings: true,
        splitStringsChunkLength: randomInt(3, 16),
        controlFlowFlattening: true,
        controlFlowFlatteningThreshold: level >= 9 ? 0.75 : 0.4,
        deadCodeInjection: true,
        deadCodeInjectionThreshold: level >= 9 ? 0.3 : 0.1,
        selfDefending: level >= 9,
        debugProtection: level >= 10,
        disableConsoleOutput: level >= 10,
      };

      finalScript = obfuscator.obfuscate(script, opts2).getObfuscatedCode();
    }
  }

  const compressed = deflateRawSync(
    Buffer.from(
      shuffle([`var ${sg}=${unnamedSignals(layout)};`, finalScript]).join(""),
      "utf8",
    ),
    {
      level: 3,
      memLevel: 9,
      chunkSize: 65_536,
    },
  );

  const ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
  const iat = Date.now();

  return {
    id,
    iat,
    expires: iat + ttlMs,
    vars,
    blockAutomatedBrowsers,
    blockAutomatedInteractions,
    detectAutomatedInteractions,
    behavior,
    behaviorEnforced,
    ...(noWasm && { noWasm }),
    binding,
    instrumentation: compressed.toString("base64"),
  };
}

export const MAX_BOUND_DATA = 65_536;
const CLOCK_SLACK_MS = 5_000;
const DATA_KEYS = new Set(TOP_KEYS);
const PAYLOAD_KEYS = new Set(["i", "state", "d"]);
const LEGACY_PAYLOAD_KEYS = new Set(["vp", "p", "ts"]);
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const isPlain = (o) => !!o && typeof o === "object" && !Array.isArray(o);

const COLLECTOR_CONFIG = literal({
  sens: SENSITIVE_FIELDS,
  marks: AGENT_MARKS,
  attrs: MARK_ATTRS,
}).slice(1, -1);

export function canonicalize(v) {
  if (Array.isArray(v)) {
    return v.map((x) =>
      x === undefined || typeof x === "function" ? null : canonicalize(x),
    );
  }
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      const x = v[k];
      if (x !== undefined && typeof x !== "function") out[k] = canonicalize(x);
    }
    return out;
  }
  return v;
}

export function serializeBound(data) {
  return JSON.stringify(canonicalize(data));
}

export function boundValues(binding, serialized) {
  const g1 = hashWith(binding.hs[0])(serialized);
  const g2 = hashWith(binding.hs[1])(serialized);
  return binding.pv.map(
    (v, i) =>
      (((v ^
        binding.sl[i] ^
        (i === binding.j[0] ? g1 : 0) ^
        (i === binding.j[1] ? g2 : 0)) &
        0x7fffffff) %
        900_000) +
      100_000,
  );
}

const UNSAFE = 0;
const UNSORTED = 1;
const SORTED = 2;

function keyOrder(v) {
  if (!v || typeof v !== "object") return SORTED;
  let order = SORTED;
  if (Array.isArray(v)) {
    for (const x of v) order = Math.min(order, keyOrder(x));
    return order;
  }
  let previous = "";
  for (const k of Object.keys(v)) {
    if (UNSAFE_KEYS.has(k)) return UNSAFE;
    if (k < previous) order = Math.min(order, UNSORTED);
    previous = k;
    order = Math.min(order, keyOrder(v[k]));
  }
  return order;
}

function parseBound(serialized) {
  try {
    const parsed = JSON.parse(serialized);
    if (!isPlain(parsed) && !Array.isArray(parsed)) return null;
    const order = keyOrder(parsed);
    if (order === UNSAFE) return null;
    const canonical =
      order === SORTED ? JSON.stringify(parsed) : serializeBound(parsed);
    return canonical === serialized ? parsed : null;
  } catch {
    return null;
  }
}

const canonicalCodes = (list, max) =>
  Array.isArray(list) &&
  list.length <= max &&
  list.every(
    (c, i) =>
      typeof c === "string" &&
      /^[a-z_]{1,24}$/.test(c) &&
      (i === 0 || list[i - 1] < c),
  );

const isNumPair = (x) =>
  Array.isArray(x) &&
  x.length === 2 &&
  x.every((n) => typeof n === "number" && Number.isFinite(n));

const optional = (x, ok) => x === undefined || x === null || ok(x);
const isStr = (x) => typeof x === "string";

function boundDataValid(d) {
  if (Object.keys(d).some((k) => !DATA_KEYS.has(k))) return false;
  if (d.v !== 1 || !Number.isInteger(d.el) || d.el < 0) return false;
  if (!canonicalCodes(d.ag, MAX_BOUND_CODES)) return false;
  if (d.p !== null && !isPlain(d.p)) return false;
  if (d.hp !== null && !isPlain(d.hp)) return false;
  if (d.bh !== null && !isPlain(d.bh)) return false;
  if (d.vp !== null && !isNumPair(d.vp)) return false;
  if (d.ce !== undefined && d.ce !== 0 && d.ce !== 1 && d.ce !== 2)
    return false;
  if (d.wa !== undefined && d.wa !== 0 && d.wa !== 1) return false;
  if (d.lw !== undefined && (d.lw !== 1 || d.ia !== null || d.bh !== null)) {
    return false;
  }
  if (d.is !== undefined && (d.is !== 1 || d.ia !== null || d.bh !== null)) {
    return false;
  }
  if (
    d.ia !== null &&
    !(
      Array.isArray(d.ia) &&
      d.ia.length === 2 &&
      d.ia.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    )
  ) {
    return false;
  }
  const p = d.p ?? {};
  return (
    optional(d.hp?.nav?.brands, isStr) &&
    optional(p.mainNav?.brands, isStr) &&
    optional(p.ua, isStr) &&
    optional(p.webdriver, (x) => typeof x === "boolean") &&
    optional(p.uaData?.brands, (x) => Array.isArray(x) && x.every(isStr)) &&
    optional(
      p.langs,
      (x) =>
        Array.isArray(x) && Number.isFinite(x[0]) && typeof x[1] === "boolean",
    )
  );
}

const failed = { valid: false, reason: "failed_challenge" };

const RUN_ISSUES = [null, "timeout", "error"];
const MAX_RUNS = 100;
const WAITING = ["gpu", "voices", "lc", "nl", "mc", "kbd", "hev", "workerNav"];

function readRuns(ly, probe) {
  if (!isLayout(ly) || !Array.isArray(probe.tm)) return [];
  const names = new Map(
    Object.entries(layoutSlots(ly).probe).map(([name, slot]) => [slot, name]),
  );
  const runs = probe.tm.slice(0, MAX_RUNS).flatMap((run) => {
    if (!Array.isArray(run)) return [];
    const [slot, code, ms] = run;
    const check = names.get(slot);
    const issue = RUN_ISSUES[code];
    if (!check || issue === undefined || !Number.isInteger(ms) || ms < 0)
      return [];
    return [{ check, ms, ...(issue && { issue }) }];
  });
  const signals = Object.entries(isPlain(probe.sg) ? probe.sg : {})
    .filter(([, signal]) => isPlain(signal) && "e" in signal)
    .map(([name]) => ({ check: `sg.${name}`, issue: "error" }));
  const failing = new Set(runs.filter((r) => r.issue).map((r) => r.check));
  const unavailable = WAITING.filter(
    (check) =>
      !failing.has(check) &&
      (check === "mc" ? probe.mc?.[0] : probe[check]) == null,
  ).map((check) => ({ check, issue: "unavailable" }));
  return [
    ...runs.filter(({ check }) => !unavailable.some((u) => u.check === check)),
    ...signals,
    ...unavailable,
  ].sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0));
}

export function verifyInstrumentationResult(
  challengeMeta,
  payload,
  now = Date.now(),
  headers = null,
) {
  try {
    if (!isPlain(challengeMeta)) {
      return { valid: false, reason: "missing_meta" };
    }
    if (!isPlain(payload)) {
      return { valid: false, reason: "missing_output" };
    }
    if (payload.i !== challengeMeta.id) {
      return { valid: false, reason: "id_mismatch" };
    }
    const state = payload.state;
    if (!isPlain(state)) {
      return { valid: false, reason: "invalid_state" };
    }
    const vars = challengeMeta.vars;
    if (!Array.isArray(vars)) {
      return { valid: false, reason: "invalid_meta" };
    }
    if (
      Object.keys(payload).some(
        (k) => !PAYLOAD_KEYS.has(k) && !LEGACY_PAYLOAD_KEYS.has(k),
      )
    ) {
      return failed;
    }
    if (
      Object.keys(state).length !== vars.length ||
      vars.some((v) => !Object.hasOwn(state, v) || !Number.isInteger(state[v]))
    ) {
      return failed;
    }

    const binding = challengeMeta.binding;
    let expected = challengeMeta.expectedVals;
    let serialized = payload.d;
    if (binding) {
      if (typeof payload.d !== "string") return failed;
      if (payload.d.length > Math.ceil(MAX_BOUND_DATA / 3) * 4 + 4) {
        return { valid: false, reason: "instr_oversized" };
      }
      if (binding.ly) {
        try {
          serialized = openLayout(binding.ly, payload.d);
        } catch (e) {
          return e?.code === "ERR_BUFFER_TOO_LARGE"
            ? { valid: false, reason: "instr_oversized" }
            : failed;
        }
        if (serialized === null) return failed;
      }
      if (serialized.length > MAX_BOUND_DATA) {
        return { valid: false, reason: "instr_oversized" };
      }
      expected = boundValues(binding, serialized);
    } else if (!Array.isArray(expected)) {
      return { valid: false, reason: "invalid_meta" };
    }

    if (!vars.every((v, i) => state[v] === expected[i])) return failed;

    if (!binding) {
      if (challengeMeta.blockAutomatedBrowsers || challengeMeta.noWasm) {
        return { valid: false, reason: "instr_probe_missing" };
      }
      if (challengeMeta.behavior) {
        return { valid: false, reason: "behavior_missing" };
      }
      return { valid: true, riskFlags: [], trace: null };
    }

    const parsed = parseBound(serialized);
    const data =
      parsed && binding.ly ? closeLayout(binding.ly, parsed) : parsed;
    if (!isPlain(data) || !boundDataValid(data)) return failed;

    if (Number.isFinite(challengeMeta.iat)) {
      const ttl =
        (challengeMeta.expires ?? Number.POSITIVE_INFINITY) - challengeMeta.iat;
      if (
        challengeMeta.iat + data.el > now + CLOCK_SLACK_MS ||
        data.el > ttl + CLOCK_SLACK_MS
      ) {
        return { valid: false, reason: "instr_stale" };
      }
    }

    const legacy = data.lw === 1;
    const isolated = data.is === 1 && !legacy;
    const reduced = legacy || isolated;
    const outdated = {
      valid: false,
      reason: isolated ? "instr_isolated" : "instr_widget_outdated",
    };
    if (challengeMeta.behavior === true && data.bh === null) {
      if (!reduced) return { valid: false, reason: "behavior_missing" };
      if (challengeMeta.behaviorEnforced !== false) return outdated;
    }

    const unreachable = reduced
      ? outdated
      : { valid: false, reason: "instr_host_unreachable" };
    if (data.hp === null && challengeMeta.blockAutomatedBrowsers === true) {
      return unreachable;
    }
    if (
      data.ia === null &&
      (reduced
        ? challengeMeta.blockAutomatedInteractions === true
        : challengeMeta.detectAutomatedInteractions === true)
    ) {
      return unreachable;
    }

    const riskFlags = [];
    if (data.hp === null) riskFlags.push("host_unreachable");
    if (legacy) riskFlags.push("legacy_widget");
    if (isolated) riskFlags.push("isolated_frame");
    if (data.ce > 0) riskFlags.push("csp_eval_blocked");
    if (challengeMeta.noWasm === true) {
      if (data.wa !== 0)
        return { valid: false, reason: "instr_wasm_available" };
      riskFlags.push("wasm_fallback");
    }

    const interactionFlags = [];
    if (
      challengeMeta.detectAutomatedInteractions === true &&
      data.ia !== null
    ) {
      if (data.ia[0] >= 3)
        interactionFlags.push("interaction_synthetic_clicks");
      if (data.ia[1] >= 3) {
        interactionFlags.push("interaction_synthetic_keydowns");
      }
    }

    if (
      challengeMeta.blockAutomatedInteractions === true &&
      interactionFlags.length
    ) {
      return {
        valid: false,
        reason: "instr_automated_interaction",
        blockedBy: interactionFlags,
      };
    }

    const brands = [data.hp?.nav?.brands, data.p?.mainNav?.brands]
      .map((b) => (isStr(b) ? b : ""))
      .join(",");
    const agent = {
      all: data.ag,
      host: data.hp !== null,
      legacy,
      isolated,
      browser:
        data.p?.mainNav?.brave === true || /(^|,)Brave\//.test(brands)
          ? "brave"
          : /(^|,)Google Chrome\//.test(brands)
            ? "chrome"
            : null,
    };
    const boundFlags = data.ag.includes("automation")
      ? ["automation_globals"]
      : [];
    const trace = data.bh;
    const quick = challengeMeta.blockAutomatedBrowsers
      ? data.ag
          .filter((c) => c.startsWith(QUICK))
          .map((c) => c.slice(QUICK.length))
      : [];

    if (data.p) {
      const vector = {
        ...data.p,
        ...(data.vp && { innerWH: data.vp }),
        cdp: {
          trap: data.ag.includes("cdp_trap") || data.hp?.cdp === true,
          shadow: !data.ag.includes("shadow_patched"),
        },
        geoSpoof: data.ag.includes("geo_spoof"),
        ...(data.hp && { host: data.hp }),
        ...(data.bh && { bhn: data.bh.n, bha: data.bh.a }),
      };
      const d = detectAutomation(vector, {
        fontStackCount: PROBE_FONT_STACKS.length,
        drawing: binding?.dr,
        css: binding?.css,
        headers,
      });
      const mn =
        data.p.mainNav && typeof data.p.mainNav === "object"
          ? data.p.mainNav
          : {};
      const sg =
        data.p.sg && typeof data.p.sg === "object" && !Array.isArray(data.p.sg)
          ? data.p.sg
          : null;
      const entry = (name) => {
        const e = sg && Object.hasOwn(sg, name) ? sg[name] : null;
        return e && typeof e === "object" && !Array.isArray(e) ? e : null;
      };
      const c = (name) => {
        const v = entry(name)?.s === 0 ? (entry(name).v ?? null) : null;
        if (typeof v === "string") return v.slice(0, 256);
        if (!Array.isArray(v)) return v;
        return (name === "fontList" ? v.slice(0, 200) : v).map((x) =>
          typeof x === "string" ? x.slice(0, 256) : x,
        );
      };
      const wn =
        data.p.workerNav && typeof data.p.workerNav === "object"
          ? data.p.workerNav
          : {};
      const farbled = mn.brave === true;
      const ulaa = isUlaa(data.p);
      const coresNoised =
        farbled ||
        ulaa ||
        mn.ddg === true ||
        c("hardwareConcurrency") !== wn.hc;
      const traitNames = [
        "webglRenderer",
        "platform",
        "hardwareConcurrency",
        "languages",
        "touchSupport",
        "webgl2Limits",
        "intlLocale",
        "mathResults",
        "fontList",
        "vendor",
        "vendorGlobals",
        "monochromeDepth",
        "nanSignByte",
        "oscpu",
        "deviceMemory",
        "pdfViewerEnabled",
        "cssTrigonometry",
        "radioFontFamily",
      ];
      const settled =
        sg &&
        traitNames.every(
          (name) =>
            entry(name) && !("e" in entry(name)) && entry(name).s !== -3,
        ) &&
        entry("webglRenderer").s === 0 &&
        (farbled || mn.ddg === true || Number.isInteger(wn.hc));
      const gpu = c("webglRenderer");
      const traits = settled
        ? JSON.stringify([
            typeof gpu === "string" && !ulaa
              ? gpu
                  .slice(0, 200)
                  .replace(/\d+(?:\.\d+)+[\w.~+-]*/g, "")
                  .replace(/\s+/g, " ")
                  .trim()
              : null,
            c("platform"),
            coresNoised ? null : c("hardwareConcurrency"),
            c("languages"),
            c("touchSupport"),
            farbled ? null : c("webgl2Limits"),
            c("intlLocale"),
            c("mathResults"),
            farbled ? null : c("fontList"),
            c("vendor"),
            c("vendorGlobals"),
            c("monochromeDepth"),
            c("nanSignByte"),
            c("oscpu"),
            farbled ? null : c("deviceMemory"),
            c("pdfViewerEnabled"),
            c("cssTrigonometry"),
            c("radioFontFamily"),
          ])
        : null;
      const blocked =
        challengeMeta.blockAutomatedBrowsers && (quick.length > 0 || !d.pass);
      const blockedBy = [...new Set([...quick, ...d.blockedBy])];
      const flagDetails = Object.fromEntries(
        d.checks
          .filter((c) => !c.passed && c.detail)
          .map((c) => [c.id, String(c.detail).slice(0, MAX_FLAG_DETAIL)]),
      );
      return {
        valid: !blocked,
        ...(blocked && { reason: "instr_automated_browser" }),
        riskFlags: [
          ...blockedBy,
          ...d.riskFlags.filter((id) => !quick.includes(id)),
          ...interactionFlags,
          ...boundFlags.filter((id) => !quick.includes(id)),
          ...riskFlags,
        ],
        blockedBy,
        flagDetails,
        checks: d.checks,
        runs: readRuns(binding?.ly, data.p),
        agent,
        trace,
        traits,
        touch: Number(data.p.maxTouchPoints) > 0,
        zone:
          typeof c("timezone") === "string" &&
          c("timezone").length <= 64 &&
          /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(c("timezone"))
            ? c("timezone")
            : null,
      };
    }

    if (challengeMeta.blockAutomatedBrowsers) {
      return quick.length
        ? {
            valid: false,
            reason: "instr_automated_browser",
            blockedBy: quick,
          }
        : { valid: false, reason: "instr_probe_missing" };
    }

    return {
      valid: true,
      riskFlags: [
        "probe_incomplete",
        ...interactionFlags,
        ...boundFlags,
        ...riskFlags,
      ],
      agent,
      trace,
    };
  } catch {
    return failed;
  }
}
