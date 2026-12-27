import { frameUp } from "./frame.js";
import { busy } from "./loading.svelte.js";

const FADE_MS = 100;
const SETTLED_MS = 1000;
const LIMIT_MS = 20_000;
const ACTS = ["pointerdown", "keydown", "wheel", "popstate", "hashchange"];
const FRAME = "h1, header";

const joins = (node, added) =>
  node.matches("tr, li") && !added.has(node.parentElement.firstElementChild);

const elements = (nodes) =>
  nodes.filter((n) => n.nodeType === Node.ELEMENT_NODE);

const fade = (node) => node.animate([{ opacity: 0, offset: 0 }], FADE_MS);

const fadeOnceLoaded = (img) => {
  const asked = performance.now();
  img.addEventListener(
    "load",
    () => {
      if (performance.now() - asked > FADE_MS) fade(img);
    },
    { once: true },
  );
};

export function fadeArrivals(roots) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const started = performance.now();
  const framed = () => roots[0].querySelector(FRAME);
  let last = started;

  const watcher = new MutationObserver((records) => {
    const added = new Set(
      elements(records.flatMap((r) => [...r.addedNodes])).filter(
        (n) => n.isConnected,
      ),
    );
    if (!added.size) return;
    last = performance.now();
    if (frameUp()) return;
    const replaced = new Set(
      elements(records.flatMap((r) => [...r.removedNodes]))
        .map((n) => n.textContent.trim())
        .filter(Boolean),
    );
    for (const node of added) {
      let up = node.parentElement;
      while (up && !roots.includes(up) && !added.has(up)) up = up.parentElement;
      if (
        added.has(up) ||
        joins(node, added) ||
        replaced.has(node.textContent.trim())
      )
        continue;
      fade(node);
      for (const img of node.matches("img")
        ? [node]
        : node.querySelectorAll("img"))
        if (!img.complete) fadeOnceLoaded(img);
    }
  });

  const stop = () => {
    watcher.disconnect();
    clearInterval(timer);
    for (const type of ACTS) removeEventListener(type, stop, true);
  };
  const timer = setInterval(() => {
    const now = performance.now();
    if (
      now - started > LIMIT_MS ||
      (framed() && !busy() && now - last > SETTLED_MS)
    )
      stop();
  }, 250);

  for (const type of ACTS)
    addEventListener(type, stop, { capture: true, passive: true });
  for (const root of roots)
    watcher.observe(root, { childList: true, subtree: true });
}
