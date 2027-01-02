import { randomBytes, randomInt } from "node:crypto";
import { inflateSync } from "node:zlib";

const names = (s) => s.split(" ");
const leaves = (s) => Object.fromEntries(names(s).map((k) => [k, null]));

const NAV = leaves("ua platform languages hc tz brands gl cn brave ddg ulaa");
const SIGNAL = leaves("s v e");
const SIGNAL_NAMES = names(
  "attackGlobals automationMarkers createElementOverride cssTrigonometry deviceMemory eventIsTrusted fontList frameWebdriver getterToStringTrap hardwareConcurrency instanceOverrides intlLocale languages languagesWritable mathRandom mathResults mimeTypePrototypes monochromeDepth nanSignByte navigatorMethodNames nodeProcess oscpu pdfViewerEnabled platform pluginIntegrity pluginPrototypes radioFontFamily requestInitReads strippedBrowser timezone touchSupport userAgent vendor vendorGlobals webgl2Limits webglRenderer",
);

const SHAPE = {
  ...leaves("v el vp ag ia ce lw is wa"),
  p: {
    ...leaves(
      "ua productSub webdriver oscpu deviceMemory uaDataPresent pdfViewerEnabled outerWH isExtended fontWidths maxTouchPoints juggler evalLen langs activeText lies cv dr tzo ws na ig sd no fm em urlq sm mct gp mz voices lc nl mc kbd tm au ck ld",
    ),
    uaData: leaves("mobile brands"),
    plugins: leaves("length"),
    engine: leaves("hasMozInnerScreenX hasChrome"),
    screen: leaves("width height dpr"),
    stealth: leaves("iframe runtime"),
    glsh: leaves("r t"),
    tamper: leaves(
      "getParameterWebGL toDataURL getImageData permissionsQuery fnToString",
    ),
    mainNav: NAV,
    workerNav: NAV,
    sg: Object.fromEntries(SIGNAL_NAMES.map((k) => [k, SIGNAL])),
    hev: leaves("pv ar fv bi fl"),
    gpu: leaves("v a f n"),
    css: null,
  },
  hp: {
    ...leaves("doc cdp au ha ec app dm"),
    nav: leaves("ua platform languages hc brands webdriver ddg"),
  },
  bh: {
    ...leaves("v res now vis last us env n m k"),
    a: leaves("k tr hid pt t u x y cx cy w h sox soy cw ch pr"),
  },
};

const NODES = [];
const nodeIds = new Map();
function addNode(shape) {
  if (nodeIds.has(shape)) return nodeIds.get(shape);
  const id = NODES.length;
  const node = { keys: Object.keys(shape), kids: [] };
  nodeIds.set(shape, id);
  NODES.push(node);
  node.kids = node.keys.map((k) => (shape[k] ? addNode(shape[k]) : -1));
  return id;
}
addNode(SHAPE);
const PROBE_NODE = nodeIds.get(SHAPE.p);
const SIGNALS_NODE = nodeIds.get(SHAPE.p.sg);
const LABELS = [...Object.keys(SHAPE.p.engine), ...Object.keys(SHAPE.p.tamper)];
const POSITIONAL = new Set([0, PROBE_NODE, SIGNALS_NODE]);

export const TOP_KEYS = Object.keys(SHAPE);
export const PROBE_KEYS = Object.keys(SHAPE.p);

const FNV = 16777619;
const nameHash = (seed, k) => {
  let h = seed >>> 0;
  for (let i = 0; i < k.length; i++) {
    h = Math.imul(h ^ k.charCodeAt(i), FNV);
  }
  return h >>> 16;
};

const CSS_LAYOUT = 0x80000000;

function slotOrder(seed) {
  let x = seed | 0;
  return NODES.map(({ keys }, id) => {
    const order = keys.map((_, i) => i);
    if (id === PROBE_NODE && seed < CSS_LAYOUT)
      order.length = keys.indexOf("css");
    for (let i = order.length - 1; i > 0; i--) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      const j = (x >>> 0) % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  });
}

const distinct = (seed) =>
  NODES.every(
    ({ keys }) =>
      new Set(keys.map((k) => nameHash(seed, k))).size === keys.length,
  );

export function makeLayout() {
  let seed;
  do seed = randomInt(CSS_LAYOUT, 0x100000000);
  while (!distinct(seed));
  return [seed, randomBytes(16).toString("hex")];
}

export const isLayout = (ly) =>
  Array.isArray(ly) &&
  ly.length === 2 &&
  Number.isInteger(ly[0]) &&
  typeof ly[1] === "string" &&
  /^[0-9a-f]{32}$/.test(ly[1]);

const isObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const isHole = (v) => isObject(v) && Object.keys(v).length === 0;

export function packLayout([seed], data) {
  const orders = slotOrder(seed);
  const pack = (v, id) => {
    if (v === undefined) return {};
    if (id < 0 || !isObject(v)) return v;
    const { keys, kids } = NODES[id];
    const out = orders[id].map((i) => pack(v[keys[i]], kids[i]));
    const extra = Object.entries(v).filter(([k]) => !keys.includes(k));
    if (extra.length) out.push(Object.fromEntries(extra));
    return out;
  };
  return pack(data, 0);
}

export function unpackLayout([seed], packed) {
  const orders = slotOrder(seed);
  const unpack = (v, id) => {
    if (id < 0 || v === null || typeof v !== "object") return v;
    const { keys, kids } = NODES[id];
    const size = orders[id].length;
    if (!Array.isArray(v) || v.length < size) throw 0;
    if (v.length > size + 1) throw 0;
    const out = {};
    orders[id].forEach((i, slot) => {
      if (!isHole(v[slot])) out[keys[i]] = unpack(v[slot], kids[i]);
    });
    if (v.length > size) {
      const extra = v[size];
      if (!isObject(extra)) throw 0;
      for (const [k, x] of Object.entries(extra)) {
        if (keys.includes(k)) throw 0;
        out[k] = x;
      }
    }
    return out;
  };
  try {
    return Array.isArray(packed) ? unpack(packed, 0) : null;
  } catch {
    return null;
  }
}

const SIGMA = [1634760805, 824206446, 2036477238, 1797285236];
const NONCE_BYTES = 12;

const keyWords = (hex) => {
  const view = new DataView(new ArrayBuffer(16));
  for (let i = 0; i < 4; i++) {
    view.setUint32(i * 4, Number.parseInt(hex.slice(i * 8, i * 8 + 8), 16));
  }
  return [0, 4, 8, 12].map((i) => view.getInt32(i, true));
};

function chacha(key, nonce, bytes) {
  const n = new DataView(nonce.buffer, nonce.byteOffset, NONCE_BYTES);
  const s = [...SIGMA, ...key, ...key, 0];
  for (let i = 0; i < NONCE_BYTES; i += 4) s.push(n.getInt32(i, true));
  const x = new Int32Array(16);
  const out = new Uint8Array(bytes.length);
  const mix = (a, b, c, d, up, down) => {
    x[a] += x[b];
    let t = x[d] ^ x[a];
    x[d] = (t << up) | (t >>> (32 - up));
    x[c] += x[d];
    t = x[b] ^ x[c];
    x[b] = (t << down) | (t >>> (32 - down));
  };
  const quarter = (a, b, c, d) => {
    mix(a, b, c, d, 16, 12);
    mix(a, b, c, d, 8, 7);
  };
  for (let at = 0; at < bytes.length; at += 64) {
    x.set(s);
    for (let r = 0; r < 10; r++) {
      for (let i = 0; i < 4; i++) quarter(i, i + 4, i + 8, i + 12);
      for (let i = 0; i < 4; i++) {
        quarter(i, ((i + 1) & 3) + 4, ((i + 2) & 3) + 8, ((i + 3) & 3) + 12);
      }
    }
    const end = Math.min(64, bytes.length - at);
    for (let i = 0; i < end; i++) {
      const w = (x[i >> 2] + s[i >> 2]) | 0;
      out[at + i] = bytes[at + i] ^ (w >>> ((i & 3) * 8));
    }
    s[12]++;
  }
  return out;
}

export function sealText([, key], text, compressed = null) {
  const nonce = randomBytes(NONCE_BYTES);
  const body = compressed ?? Buffer.from(text, "utf8");
  const plain = Buffer.concat([Buffer.from([compressed ? 1 : 0]), body]);
  return Buffer.concat([nonce, chacha(keyWords(key), nonce, plain)]).toString(
    "base64",
  );
}

export function openText([, key], d, max) {
  if (typeof d !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(d)) return null;
  let raw;
  try {
    raw = Uint8Array.from(atob(d), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (raw.length <= NONCE_BYTES) return null;
  const plain = chacha(
    keyWords(key),
    raw.subarray(0, NONCE_BYTES),
    raw.subarray(NONCE_BYTES),
  );
  const body = plain.subarray(1);
  if (plain[0] === 0) return new TextDecoder().decode(body);
  if (plain[0] !== 1) return null;
  return new TextDecoder().decode(inflateSync(body, { maxOutputLength: max }));
}

export function layoutSlots([seed]) {
  const orders = slotOrder(seed);
  const slots = (id) =>
    Object.fromEntries(orders[id].map((i, slot) => [NODES[id].keys[i], slot]));
  return {
    top: slots(0),
    probe: slots(PROBE_NODE),
    renamed: new Map(LABELS.map((name) => [name, nameHash(seed, name)])),
    signals: orders[SIGNALS_NODE].map((i) => NODES[SIGNALS_NODE].keys[i]),
  };
}

const DEFLATE = `try{var y=new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());if(y.length>0&&y.length<b.length){b=y;z=1}}catch(e){}`;

export function clientSealer([seed, key], { pack, seal, hash, compress }) {
  const orders = slotOrder(seed);
  const table = JSON.stringify(
    NODES.map(({ keys, kids }, id) =>
      orders[id].map((i) => {
        const h = POSITIONAL.has(id) ? 0 : nameHash(seed, keys[i]);
        return kids[i] < 0 ? h : [h, kids[i]];
      }),
    ),
  );
  const k = keyWords(key).join(",");
  return [
    `var ${pack}=(function(){var T=${table},f=function(v,n){if(v===undefined||typeof v==="function")return {};if(n<0||v===null||typeof v!=="object")return v;var t=T[n],o=[],i,j,x={},m=0,c=function(e){return typeof e==="number"?-1:e[1]};if(Array.isArray(v)){for(i=0;i<t.length;i++)o[i]=f(v[i],c(t[i]));return o}for(i=0;i<t.length;i++)o[i]={};var q=Object.keys(v);for(j=0;j<q.length;j++){var h=+q[j]>=0?+q[j]:${hash}(q[j],${seed})>>>16;for(i=0;i<t.length;i++)if((typeof t[i]==="number"?t[i]:t[i][0])===h)break;if(i<t.length)o[i]=f(v[q[j]],c(t[i]));else{x[q[j]]=v[q[j]];m=1}}if(m)o[t.length]=x;return o};return function(v){return f(v,0)}})();`,
    `var ${seal}=async function(s){var b=new TextEncoder().encode(s),z=0;${compress ? DEFLATE : ""}var N=crypto.getRandomValues(new Uint8Array(12)),p=new Uint8Array(b.length+1),w=[${SIGMA.join(",")},${k},${k},0],x=new Int32Array(16),o=new Uint8Array(p.length+12),g=function(a,b,c,d,u,v){x[a]+=x[b];var t=x[d]^x[a];x[d]=t<<u|t>>>32-u;x[c]+=x[d];t=x[b]^x[c];x[b]=t<<v|t>>>32-v},q=function(a,b,c,d){g(a,b,c,d,16,12);g(a,b,c,d,8,7)},i,r,a;p[0]=z;p.set(b,1);o.set(N);for(i=0;i<12;i+=4)w.push(N[i]|N[i+1]<<8|N[i+2]<<16|N[i+3]<<24);for(a=0;a<p.length;a+=64){x.set(w);for(r=0;r<10;r++){for(i=0;i<4;i++)q(i,i+4,i+8,i+12);for(i=0;i<4;i++)q(i,(i+1&3)+4,(i+2&3)+8,(i+3&3)+12)}for(i=0;i<64&&a+i<p.length;i++)o[a+i+12]=p[a+i]^(x[i>>2]+w[i>>2]|0)>>>(i&3)*8;w[12]++}var t="";for(i=0;i<o.length;i+=8192)t+=String.fromCharCode.apply(null,o.subarray(i,i+8192));return btoa(t)};`,
  ];
}
