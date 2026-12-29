export const WIDTH = 240;
export const HEIGHT = 72;
const BLOCK = 8;
const SPOTS = 48;

const FLAGS = [
  [0x5bcefa, 0xf5a9b8, 0xffffff, 0xf5a9b8, 0x5bcefa],
  [0xd60270, 0xd60270, 0x9b4f96, 0x0038a8, 0x0038a8],
  [0xff218c, 0xffd800, 0x21b1ff],
  [0xd52d00, 0xff9a56, 0xffffff, 0xd362a4, 0xa30262],
  [0xfcf434, 0xffffff, 0x9c59d1, 0x2c2c2c],
  [0xe40303, 0xff8c00, 0xffed00, 0x008026, 0x004dff, 0x750787],
];

const CAT = [65, 99, 127, 93, 127, 107, 62];
const PAW = [34, 85, 73, 65, 28, 62, 54];
const CROWN = [192, 2040, 4092, 4094, 8190, 8190, 7936, 6144];
const BRIM = [0, 0, 0, 0, 0, 508, 255, 123];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const GLYPHS = [
  11245, 27566, 14627, 27502, 31143, 31140, 14699, 23533, 29847, 4714, 23469,
  18727, 24557, 27501, 31599, 27556, 11097, 27565, 14478, 29842, 23407, 23402,
  23549, 23213, 23186, 29351, 15214, 11415, 25255, 25230, 23497, 31118, 14831,
  29330, 31727, 31694,
];
const WORDS = ["CAP", "MEOW", "PURR", "MRRP", "NYA"];

const BLENDS = {
  "source-over": (_, over) => over,
  difference: (under, over) => Math.abs(under - over),
  multiply: (under, over) => (under * over) / 255,
  screen: (under, over) => under + over - (under * over) / 255,
};
const MODES = Object.keys(BLENDS);
const MIXES = Object.values(BLENDS);

const FLAT = 0;
const LINEAR = 1;
const SPRITE = 2;
const LINE = 3;
const BALL = 4;
const COPY = 5;

export const clientDrawing = ({ ops, spots }) =>
  `function(){var c=document.createElement("canvas");c.width=${WIDTH};c.height=${HEIGHT};var x=c.getContext("2d",{willReadFrequently:true}),H=function(n){return "#"+(n+16777216).toString(16).slice(1)},G=function(g,p,q){g.addColorStop(0,H(p));g.addColorStop(1,H(q));return g};${JSON.stringify(ops)}.forEach(function(o){var k=o[0],a=o[4],b=o[5],d=o[6],e=o[7],f=o[8],i;x.globalCompositeOperation=${JSON.stringify(MODES)}[o[1]];x.globalAlpha=o[2]/100;x.fillStyle=x.strokeStyle=H(o[3]);if(k===${FLAT})x.fillRect(a,b,d,e);else if(k===${LINEAR}){x.fillStyle=G(x.createLinearGradient(o[9],o[10],o[11],o[12]),o[3],f);x.fillRect(a,b,d,e)}else if(k===${SPRITE}){for(i=0;i<f*e.length;i++)if(e[i/f|0]>>f-1-i%f&1)x.fillRect(a+i%f*d,b+(i/f|0)*d,d,d)}else if(k===${LINE}){x.lineWidth=f;x.beginPath();x.moveTo(a,b);x.lineTo(d,e);x.stroke()}else if(k===${BALL}){x.fillStyle=G(x.createRadialGradient(a,b,0,a,b,d),o[3],e);x.beginPath();x.arc(a,b,d,0,6.2832);x.fill()}else x.drawImage(c,a,b,d,e,f,o[9],d,e)});var p=x.getImageData(0,0,${WIDTH},${HEIGHT}).data,r="";${JSON.stringify(spots)}.forEach(function(s){for(var h=0;h<3;h++){for(var t=0,i=0;i<${BLOCK * BLOCK};i++)t+=p[((s/${WIDTH}|0)+(i/${BLOCK}|0))*${WIDTH * 4}+(s%${WIDTH}+i%${BLOCK})*4+h];r+=String.fromCharCode(Math.round(t/${BLOCK * BLOCK}))}});return btoa(r)}`;

const clamp = (v) => Math.max(0, Math.min(1, v));

function boundsOf([kind, , , , a, b, c, d, e, f]) {
  if (kind === LINE) {
    return [
      Math.min(a, c) - e,
      Math.min(b, d) - e,
      Math.max(a, c) + e,
      Math.max(b, d) + e,
    ];
  }
  if (kind === BALL) return [a - c - 1, b - c - 1, a + c + 1, b + c + 1];
  if (kind === SPRITE) return [a, b, a + c * e, b + c * d.length];
  if (kind === COPY) return [e, f, e + c, f + d];
  return [a, b, a + c, b + d];
}

function sampler([kind, , , , a, b, c, d, e, ...ends]) {
  if (kind === LINE) {
    const length = Math.sqrt((c - a) ** 2 + (d - b) ** 2);
    const dx = (c - a) / length;
    const dy = (d - b) / length;
    return (x, y, out) => {
      const along = (x - a) * dx + (y - b) * dy;
      const off = Math.abs((x - a) * dy - (y - b) * dx);
      out.covered =
        clamp(e / 2 + 0.5 - off) *
        clamp(along + 0.5) *
        clamp(length - along + 0.5);
    };
  }
  if (kind === BALL) {
    return (x, y, out) => {
      const distance = Math.sqrt((x - a) ** 2 + (y - b) ** 2);
      out.covered = clamp(c + 0.5 - distance);
      out.at = clamp(distance / c);
    };
  }
  if (kind === SPRITE) {
    return (x, y, out) => {
      const row = d[Math.floor((y - b) / c)];
      out.covered = (row >> (e - 1 - Math.floor((x - a) / c))) & 1;
    };
  }
  if (kind === LINEAR) {
    const [x0, y0, x1, y1] = ends;
    const square = (x1 - x0) ** 2 + (y1 - y0) ** 2;
    const dx = (x1 - x0) / square;
    const dy = (y1 - y0) / square;
    return (x, y, out) => {
      out.at = clamp((x - x0) * dx + (y - y0) * dy);
    };
  }
  return null;
}

const channels = (color) => [color >> 16, (color >> 8) & 255, color & 255];

function prepare(op) {
  const [kind, mode, alpha, from] = op;
  const to = kind === LINEAR ? op[8] : kind === BALL ? op[7] : from;
  const start = channels(from);
  return {
    op,
    bounds: boundsOf(op),
    sample: sampler(op),
    mix: MIXES[mode],
    alpha: alpha / 100,
    start,
    step: channels(to).map((v, i) => v - start[i]),
  };
}

function render(shapes, count, x, y, width, height) {
  const pixels = new Float64Array(width * height * 3);
  const hit = { covered: 1, at: 0 };
  for (let i = 0; i < count; i++) {
    const { op, bounds, sample, mix, alpha, start, step } = shapes[i];
    const left = Math.max(x, bounds[0]);
    const top = Math.max(y, bounds[1]);
    const right = Math.min(x + width, bounds[2]);
    const bottom = Math.min(y + height, bounds[3]);
    if (left >= right || top >= bottom) continue;
    if (op[0] === COPY) {
      const w = right - left;
      const source = render(
        shapes,
        i,
        left - op[8] + op[4],
        top - op[9] + op[5],
        w,
        bottom - top,
      );
      for (let row = top; row < bottom; row++) {
        const from = (row - top) * w * 3;
        pixels.set(
          source.subarray(from, from + w * 3),
          ((row - y) * width + left - x) * 3,
        );
      }
      continue;
    }
    hit.covered = 1;
    hit.at = 0;
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        sample?.(col + 0.5, row + 0.5, hit);
        if (!hit.covered) continue;
        const strength = hit.covered * alpha;
        const at = ((row - y) * width + col - x) * 3;
        for (let j = 0; j < 3; j++) {
          const under = pixels[at + j];
          const color = start[j] + step[j] * hit.at;
          pixels[at + j] = under + (mix(under, color) - under) * strength;
        }
      }
    }
  }
  return pixels;
}

const TOLERANCE = 16;

export function checkDrawing(seed, answer) {
  if (typeof answer !== "string" || !/^[A-Za-z0-9+/]{192}$/.test(answer)) {
    return "missing";
  }
  const got = Uint8Array.from(atob(answer), (c) => c.charCodeAt(0));
  if (got.every((v, i) => v === got[i % 3])) return "blank";
  const wanted = drawingColors(makeDrawing(seed));
  return wanted.every((v, i) => Math.abs(v - got[i]) <= TOLERANCE)
    ? "match"
    : "wrong";
}

export function drawingColors({ ops, spots }) {
  const shapes = ops.map(prepare);
  return spots.flatMap((spot) => {
    const pixels = render(
      shapes,
      shapes.length,
      spot % WIDTH,
      Math.floor(spot / WIDTH),
      BLOCK,
      BLOCK,
    );
    const sum = [0, 0, 0];
    for (let i = 0; i < pixels.length; i++) sum[i % 3] += pixels[i];
    return sum.map((v) => Math.round(v / (BLOCK * BLOCK)));
  });
}

export function makeDrawing(seed) {
  let state = seed | 0;
  const randomInt = (max) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };
  const color = () => randomInt(0x1000000);
  const between = (min, max) => min + randomInt(max - min + 1);
  const blend = () => randomInt(MODES.length);

  const stamp = (rows, width, size, x, y) => [
    SPRITE,
    0,
    between(75, 100),
    color(),
    x,
    y,
    size,
    rows,
    width,
  ];
  const place = (width, height) => [
    randomInt(WIDTH - width),
    randomInt(HEIGHT - height),
  ];
  const animal = () => {
    const size = between(2, 5);
    const rows = randomInt(2) ? CAT : PAW;
    return stamp(rows, 7, size, ...place(7 * size, 7 * size));
  };
  const cap = () => {
    const size = between(2, 4);
    const at = place(13 * size, 8 * size);
    return [stamp(CROWN, 13, size, ...at), stamp(BRIM, 13, size, ...at)];
  };
  const text = (word) => {
    const size = between(2, 3);
    const width = word.length * 4 - 1;
    const glyphs = [...word].map((letter) => GLYPHS[LETTERS.indexOf(letter)]);
    const rows = [12, 9, 6, 3, 0].map(
      (shift) =>
        glyphs.reduce(
          (row, glyph) => row * 16 + ((glyph >> shift) & 7) * 2,
          0,
        ) / 2,
    );
    return stamp(rows, width, size, ...place(width * size, 5 * size));
  };
  const code = () =>
    Array.from({ length: 7 }, () => LETTERS[randomInt(LETTERS.length)]).join(
      "",
    );
  const line = () => [
    LINE,
    0,
    between(50, 100),
    color(),
    between(5, 100),
    between(5, HEIGHT - 5),
    between(140, WIDTH - 5),
    between(5, HEIGHT - 5),
    between(2, 5),
  ];
  const ball = () => [
    BALL,
    blend(),
    between(50, 100),
    color(),
    randomInt(WIDTH),
    randomInt(HEIGHT),
    between(8, 24),
    color(),
  ];
  const gradient = () => {
    const w = between(80, 200);
    const h = between(28, 64);
    const x = randomInt(WIDTH - w);
    const y = randomInt(HEIGHT - h);
    const [y0, y1] = randomInt(2) ? [y, y + h] : [y + h, y];
    return [
      LINEAR,
      blend(),
      between(40, 90),
      color(),
      x,
      y,
      w,
      h,
      color(),
      x,
      y0,
      x + w,
      y1,
    ];
  };
  const copied = () => {
    const w = between(20, 60);
    const h = between(16, 36);
    return [COPY, 0, 100, 0, ...place(w, h), w, h, ...place(w, h)];
  };

  const flag = FLAGS[randomInt(FLAGS.length)];
  const vertical = randomInt(2) === 1;
  const size = vertical ? WIDTH : HEIGHT;
  const stripes = flag.map((stripe, i) => {
    const at = Math.floor((size * i) / flag.length);
    const length = Math.floor((size * (i + 1)) / flag.length) - at;
    const box = vertical ? [at, 0, length, HEIGHT] : [0, at, WIDTH, length];
    return [FLAT, 0, 100, stripe, ...box];
  });
  return {
    ops: [
      ...stripes,
      gradient(),
      ball(),
      line(),
      ...cap(),
      text(code()),
      ball(),
      line(),
      animal(),
      gradient(),
      copied(),
      ball(),
      line(),
      text(WORDS[randomInt(WORDS.length)]),
      animal(),
      ball(),
      ...cap(),
      text(code()),
    ],
    spots: Array.from(
      { length: SPOTS },
      () =>
        randomInt(HEIGHT - BLOCK + 1) * WIDTH + randomInt(WIDTH - BLOCK + 1),
    ),
  };
}
