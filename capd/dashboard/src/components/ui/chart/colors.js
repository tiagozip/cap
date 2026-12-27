let probeCanvas;
let look = "";
const cache = new Map();

const paint = (css) => {
  probeCanvas ??= Object.assign(document.createElement("canvas"), {
    width: 1,
    height: 1,
  });
  const ctx = probeCanvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "#000";
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
};

const FLAGGED = {
  "var(--chart-3)": "var(--flag-swatch, var(--chart-3))",
  "var(--destructive)": "var(--flag-bad, var(--destructive))",
  "var(--faint-foreground)": "var(--flag-fail, var(--faint-foreground))",
  "var(--warning)": "var(--flag-warn, var(--warning))",
};

export const isFlagged = (s) => s.color === "var(--chart-3)" && !s.plain;

export const swatchFill = (color) => FLAGGED[color] ?? color;

export const seriesTone = (s) =>
  s.plain || s.color === "var(--chart-3)" ? s.color : swatchFill(s.color);

const pictures = new Map();

export const flagPicture = (root, onready) => {
  const css = getComputedStyle(root).getPropertyValue("--flag-image").trim();
  if (!css) return null;
  if (pictures.has(css)) {
    const known = pictures.get(css);
    return !known || known.complete ? known : undefined;
  }
  const image = new Image();
  pictures.set(css, image);
  image.onload = onready;
  image.onerror = () => {
    pictures.set(css, null);
    onready();
  };
  image.src = css.slice(5, -2);
  return undefined;
};

export const createResolver = (root) => {
  const scope = root.closest("[data-flag]")?.dataset.flag ?? "";
  const probe = document.createElement("span");
  probe.style.display = "none";
  probe.style.forcedColorAdjust = "none";
  root.appendChild(probe);
  const now = [...document.documentElement.attributes]
    .map((a) => `${a.name}=${a.value}`)
    .join();
  if (now !== look) {
    look = now;
    cache.clear();
  }
  const resolve = (value) => {
    if (typeof value !== "string") return value;
    const css = value.startsWith("--") ? `var(${value})` : value;
    if (
      !css.includes("var(") &&
      !css.includes("color-mix(") &&
      !css.includes("oklch(")
    )
      return value;
    const key = `${scope}|${css}`;
    if (cache.has(key)) return cache.get(key);
    probe.style.color = "";
    probe.style.color = css;
    const computed = getComputedStyle(probe).color;
    const out = paint(computed);
    cache.set(key, out);
    return out;
  };
  return {
    resolve,
    dispose: () => probe.remove(),
  };
};
