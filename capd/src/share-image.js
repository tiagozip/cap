import { deflateSync, inflateSync } from "node:zlib";
import glyphs from "./share-glyphs.json" with { type: "json" };

const WIDTH = 1200;
const HEIGHT = 630;
const EDGE = 64;
const CHART_TOP = 424;
const MAX_BARS = 60;

const INK = 0;
const SOFT = 1;
const PASSED = 2;
const STOPPED = 3;
const COLORS = [
  [23, 23, 23],
  [102, 102, 102],
  [48, 100, 230],
  [210, 15, 57],
];
const LOGO = COLORS.length * 16;

const palette = Buffer.from([
  ...COLORS.flatMap((color) =>
    Array.from({ length: 16 }, (_, a) =>
      color.map((c) => Math.round(255 + ((c - 255) * a) / 15)),
    ).flat(),
  ),
  ...Buffer.from(glyphs.logo.palette, "base64"),
]);

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
};

const png = (pixels) => {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(WIDTH, 0);
  head.writeUInt32BE(HEIGHT, 4);
  head.set([8, 3, 0, 0, 0], 8);
  const raw = Buffer.alloc((WIDTH + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++)
    raw.set(pixels.subarray(y * WIDTH, (y + 1) * WIDTH), y * (WIDTH + 1) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("PLTE", palette),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const fonts = new Map();

const fontOf = (id) => {
  if (fonts.has(id)) return fonts.get(id);
  const font = new Map();
  const boxes = glyphs[id].boxes.split(" ");
  let at = 0;
  for (const [i, char] of [...glyphs[id].chars].entries()) {
    const [advance, x, y, width, height] = boxes[i].split(",").map(Number);
    font.set(char, { advance, x, y, width, height, at });
    at += width * height;
  }
  const out = {
    glyphs: font,
    alpha: inflateSync(Buffer.from(glyphs[id].alpha, "base64")),
  };
  fonts.set(id, out);
  return out;
};

const widthOf = (id, text) =>
  [...text].reduce((sum, c) => sum + fontOf(id).glyphs.get(c).advance, 0);

const write = (pixels, id, text, left, baseline, color) => {
  const { glyphs: font, alpha } = fontOf(id);
  let pen = left;
  for (const char of text) {
    const g = font.get(char);
    const x0 = Math.round(pen) + g.x;
    for (let i = 0; i < g.width * g.height; i++) {
      const n = g.at + i;
      const a = n % 2 ? alpha[n >> 1] & 15 : alpha[n >> 1] >> 4;
      if (!a) continue;
      const x = x0 + (i % g.width);
      const y = baseline + g.y + Math.floor(i / g.width);
      if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) continue;
      const to = y * WIDTH + x;
      pixels[to] = Math.max(pixels[to] & 15, a) + color * 16;
    }
    pen += g.advance;
  }
  return pen;
};

const fit = (id, text, room) => {
  const chars = [...text];
  if (chars.some((c) => !fontOf(id).glyphs.has(c))) return "";
  if (widthOf(id, text) <= room) return text;
  while (chars.length && widthOf(id, `${chars.join("")}…`) > room) chars.pop();
  return `${chars.join("").trimEnd()}…`;
};

const group = (series) => {
  const size = Math.ceil(series.length / MAX_BARS);
  const out = [];
  for (let i = 0; i < series.length; i += size) {
    const part = series.slice(i, i + size);
    out.push({
      passed: part.reduce((sum, d) => sum + d.passed, 0),
      stopped: part.reduce((sum, d) => sum + d.stopped, 0),
    });
  }
  return out;
};

const drawChart = (pixels, series) => {
  const bars = group(series);
  const peak = Math.max(1, ...bars.map((b) => b.passed + b.stopped));
  const wide = WIDTH - EDGE * 2;
  const gap = Math.max(
    3,
    Math.min(20, Math.round((wide / bars.length) * 0.22)),
  );
  const step = (wide + gap) / bars.length;
  const room = HEIGHT - CHART_TOP;
  const fill = (from, to, top, bottom, color) => {
    for (let y = top; y < bottom; y++)
      pixels.fill(color * 16 + 15, y * WIDTH + from, y * WIDTH + to);
  };
  for (const [i, { passed, stopped }] of bars.entries()) {
    if (!passed && !stopped) continue;
    const from = Math.round(EDGE + i * step);
    const to = Math.round(EDGE + (i + 1) * step - gap);
    const red = stopped ? Math.max(4, Math.round((stopped / peak) * room)) : 0;
    const blue = passed ? Math.max(4, Math.round((passed / peak) * room)) : 0;
    const split = Math.max(CHART_TOP + red, HEIGHT - blue);
    if (red) fill(from, to, split - red, blue ? split - 2 : HEIGHT, STOPPED);
    if (blue) fill(from, to, split, HEIGHT, PASSED);
  }
};

const drawLogo = (pixels, left, top) => {
  const { width, height, pixels: packed } = glyphs.logo;
  const logo = inflateSync(Buffer.from(packed, "base64"));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      pixels[(top + y) * WIDTH + left + x] = LOGO + logo[y * width + x];
};

export const shareImage = ({ name, number, text, series }) => {
  const pixels = new Uint8Array(WIDTH * HEIGHT);
  const brand = widthOf("name", "Cap");
  const logoLeft = Math.round(WIDTH - EDGE - brand - 14 - glyphs.logo.width);
  drawChart(pixels, series);
  drawLogo(pixels, logoLeft, 58);
  write(pixels, "name", "Cap", WIDTH - EDGE - brand, 100, INK);
  write(
    pixels,
    "name",
    fit("name", name, logoLeft - EDGE - 48),
    EDGE,
    100,
    INK,
  );
  write(pixels, "number", number, EDGE - 8, 300, INK);
  write(pixels, "text", fit("text", text, WIDTH - EDGE * 2), EDGE, 368, SOFT);
  return png(pixels);
};
