import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { chromium } from "../../widget/node_modules/playwright/index.mjs";

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const base64 = async (path) =>
  Buffer.from(await Bun.file(file(path)).arrayBuffer()).toString("base64");

const range = (from, to) =>
  Array.from({ length: to - from + 1 }, (_, i) =>
    String.fromCodePoint(from + i),
  );
const ascii = range(0x20, 0x7e);
const latin = [...range(0xa1, 0xac), ...range(0xae, 0x17f)];
const SETS = {
  number: { size: 168, weight: 600, chars: [..."0123456789,.kMB"] },
  name: { size: 44, weight: 600, chars: [...ascii, ...latin, ..."–—‘’“”…"] },
  text: { size: 36, weight: 400, chars: ascii },
};
const LOGO = 52;

const browser = await chromium.launch();
const page = await browser.newPage();
const { sets, logo } = await page.evaluate(
  async ({ SETS, LOGO, fonts, image }) => {
    for (const [name, font] of Object.entries(fonts)) {
      const face = new FontFace(name, `url(data:font/woff2;base64,${font})`, {
        weight: "400 700",
      });
      document.fonts.add(await face.load());
    }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const sets = {};
    for (const [id, { size, weight, chars }] of Object.entries(SETS)) {
      const pad = size;
      canvas.width = size * 3;
      canvas.height = size * 3;
      ctx.font = `${weight} ${size}px Plex, PlexExt`;
      const glyphs = [];
      const alpha = [];
      for (const char of chars) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillText(char, pad, pad * 2);
        const { data, width, height } = ctx.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        );
        let left = width;
        let right = -1;
        let top = height;
        let bottom = -1;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 9) continue;
          const x = ((i - 3) / 4) % width;
          const y = Math.floor((i - 3) / 4 / width);
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
        const w = Math.max(0, right - left + 1);
        const h = Math.max(0, bottom - top + 1);
        glyphs.push([
          char,
          Math.round(ctx.measureText(char).width * 10) / 10,
          w && left - pad,
          h && top - pad * 2,
          w,
          h,
        ]);
        for (let y = top; y <= bottom; y++)
          for (let x = left; x <= right; x++)
            alpha.push(Math.round(data[(y * width + x) * 4 + 3] / 17));
      }
      sets[id] = { glyphs, alpha };
    }
    const img = new Image();
    img.src = `data:image/webp;base64,${image}`;
    await img.decode();
    const wide = Math.round((LOGO * img.width) / img.height);
    canvas.width = wide;
    canvas.height = LOGO;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, wide, LOGO);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, wide, LOGO);
    return {
      sets,
      logo: {
        width: wide,
        height: LOGO,
        rgba: [...ctx.getImageData(0, 0, wide, LOGO).data],
      },
    };
  },
  {
    SETS,
    LOGO,
    fonts: {
      Plex: await base64("../dashboard/src/fonts/ibm-plex-sans.woff2"),
      PlexExt: await base64(
        "../dashboard/src/fonts/ibm-plex-sans-latin-ext.woff2",
      ),
    },
    image: await base64("../public/logo-small.webp"),
  },
);
await browser.close();

const pack = (alpha) => {
  const bytes = Buffer.alloc(Math.ceil(alpha.length / 2));
  for (const [i, a] of alpha.entries()) bytes[i >> 1] |= i % 2 ? a : a << 4;
  return deflateSync(bytes, { level: 9 }).toString("base64");
};

const palette = [];
const nearest = (color) => {
  let best = 0;
  let gap = Number.POSITIVE_INFINITY;
  for (const [i, c] of palette.entries()) {
    const d = c.reduce((sum, v, k) => sum + (v - color[k]) ** 2, 0);
    if (d < gap) [best, gap] = [i, d];
  }
  return [best, gap];
};
const pixels = [];
for (const step of [36, 14]) {
  for (let i = 0; i < logo.rgba.length; i += 4) {
    const color = logo.rgba.slice(i, i + 3);
    if (palette.length < 160 && nearest(color)[1] > step ** 2)
      palette.push(color);
  }
}
for (let i = 0; i < logo.rgba.length; i += 4)
  pixels.push(nearest(logo.rgba.slice(i, i + 3))[0]);

const out = {
  ...Object.fromEntries(
    Object.entries(sets).map(([id, { glyphs, alpha }]) => [
      id,
      {
        chars: glyphs.map(([char]) => char).join(""),
        boxes: glyphs.map(([, ...box]) => box.join(",")).join(" "),
        alpha: pack(alpha),
      },
    ]),
  ),
  logo: {
    width: logo.width,
    height: logo.height,
    palette: Buffer.from(palette.flat()).toString("base64"),
    pixels: deflateSync(Buffer.from(pixels), { level: 9 }).toString("base64"),
  },
};
writeFileSync(file("../src/share-glyphs.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(palette.length, "logo colors", JSON.stringify(out).length, "bytes");
