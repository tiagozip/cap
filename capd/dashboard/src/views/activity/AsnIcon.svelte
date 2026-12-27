<script module>
const LIMIT = 500;
const logos = new Map();

const paint = (img) => {
  const s = Math.max(img.naturalWidth, img.naturalHeight, 1);
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const cx = c.getContext("2d");
  cx.drawImage(img, (s - img.naturalWidth) / 2, (s - img.naturalHeight) / 2);
  const data = cx.getImageData(0, 0, s, s);
  const px = data.data;
  const visited = new Uint8Array(s * s);
  const queue = [];
  const enqueue = (x, y) => {
    if (x < 0 || x >= s || y < 0 || y >= s) return;
    const i = y * s + x;
    if (visited[i]) return;
    const o = i * 4;
    if (px[o] < 240 || px[o + 1] < 240 || px[o + 2] < 240) return;
    visited[i] = 1;
    px[o + 3] = 0;
    queue.push(x, y);
  };
  for (let x = 0; x < s; x++) {
    enqueue(x, 0);
    enqueue(x, s - 1);
  }
  for (let y = 0; y < s; y++) {
    enqueue(0, y);
    enqueue(s - 1, y);
  }
  for (let q = 0; q < queue.length; q += 2) {
    const qx = queue[q];
    const qy = queue[q + 1];
    enqueue(qx - 1, qy);
    enqueue(qx + 1, qy);
    enqueue(qx, qy - 1);
    enqueue(qx, qy + 1);
  }
  if (queue.length / 2 / (s * s) > 0.05) {
    const r = Math.max(1, Math.round(s / 18));
    const opaque = new Uint8Array(s * s);
    const near = new Uint8Array(s * s);
    for (let i = 0; i < s * s; i++) opaque[i] = px[i * 4 + 3] > 0 ? 1 : 0;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const i = y * s + x;
        if (!opaque[i]) continue;
        const edge =
          (x && !opaque[i - 1]) ||
          (x < s - 1 && !opaque[i + 1]) ||
          (y && !opaque[i - s]) ||
          (y < s - 1 && !opaque[i + s]);
        if (!edge) continue;
        for (let dy = Math.max(-r, -y); dy <= Math.min(r, s - 1 - y); dy++) {
          const reach = Math.floor(Math.sqrt(r * r - dy * dy));
          const row = (y + dy) * s;
          near.fill(
            1,
            row + Math.max(0, x - reach),
            row + Math.min(s, x + reach + 1),
          );
        }
      }
    }
    for (let i = 0; i < s * s; i++)
      if (near[i] && !opaque[i]) px.fill(255, i * 4, i * 4 + 4);
  }
  cx.putImageData(data, 0, 0);
  let left = s;
  let top = s;
  let right = -1;
  let bottom = -1;
  for (let i = 0; i < s * s; i++) {
    if (px[i * 4 + 3] < 8) continue;
    const x = i % s;
    const y = Math.floor(i / s);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (right < 0) return c.toDataURL();
  const w = right - left + 1;
  const h = bottom - top + 1;
  const side = Math.max(w, h);
  if (side === s) return c.toDataURL();
  const out = document.createElement("canvas");
  out.width = side;
  out.height = side;
  out
    .getContext("2d")
    .drawImage(c, left, top, w, h, (side - w) / 2, (side - h) / 2, w, h);
  return out.toDataURL();
};

const load = (asn) =>
  new Promise((done) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = () => done(null);
    img.onload = () => {
      try {
        done(paint(img));
      } catch {
        done(img.src);
      }
    };
    img.src = `https://tiagozip.github.io/asn-data/logos/${asn}.png`;
  });

const logoOf = (asn) => {
  let entry = logos.get(asn);
  if (!entry) {
    if (logos.size >= LIMIT) logos.delete(logos.keys().next().value);
    entry = { src: undefined };
    entry.ready = load(asn).then((src) => {
      entry.src = src;
      return src;
    });
    logos.set(asn, entry);
  }
  return entry;
};
</script>

<script>
let { asn, size = 18 } = $props();

let src = $state(null);
let pending = $state(import.meta.env.SSR);

$effect(() => {
  if (!asn) return;
  const logo = logoOf(asn);
  if (logo.src !== undefined) {
    src = logo.src;
    pending = false;
    return;
  }
  let cancelled = false;
  pending = true;
  src = null;
  logo.ready.then((next) => {
    if (cancelled) return;
    src = next;
    pending = false;
  });
  return () => {
    cancelled = true;
  };
});
</script>

  <span class="flex shrink-0 items-center justify-center overflow-hidden rounded-[3px] text-muted-foreground" style:width="{size}px" style:height="{size}px" aria-hidden="true">
    {#if src}
      <img class="rounded-[3px] object-contain" style:width="{size}px" style:height="{size}px" {src} alt="" width={size} height={size} />
    {:else if !pending}
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z" /><path d="M2 12h20" /><path d="M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10z" /></svg>
    {/if}
  </span>
