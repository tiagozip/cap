import { tick } from "svelte";
import { cubicOut } from "svelte/easing";

export const calm = () =>
  !matchMedia("(prefers-reduced-motion: no-preference)").matches;

const easeOut = () =>
  getComputedStyle(document.documentElement)
    .getPropertyValue("--ease-out")
    .trim() || "ease-out";

const px = (el, property) =>
  Number.parseFloat(getComputedStyle(el)[property]) || 0;

const OPEN = 180;
const CLOSE = 140;

const fade = () => ({ duration: CLOSE, css: (t) => `opacity:${t}` });

const paced =
  ({ heavy, ...shape }) =>
  ({ direction }) => ({
    delay: direction === "in" && heavy ? 1 : 0,
    duration: direction === "out" ? CLOSE : OPEN,
    easing: cubicOut,
    ...shape,
  });

const ruleAbove = (node) => {
  const above = node.previousElementSibling;
  return above && above.offsetHeight > px(above, "minHeight") ? 1 : 0;
};

export const unfold = (node) => {
  if (calm()) return fade();
  const box = node.parentElement;
  const alone = [...box.children].every((c) => c === node || !c.offsetHeight);
  const padded = alone && box.classList.contains("empty:pt-0");
  if (padded) box.style.paddingTop = "";
  const pad = padded ? px(box, "paddingTop") : 0;
  const gap = alone
    ? 0
    : px(box, "rowGap") +
      (box.classList.contains("divide-y") && node === box.lastElementChild
        ? ruleAbove(node)
        : 0);
  const height = node.offsetHeight;
  const wrapped =
    node.classList.contains("grid") && node.childElementCount === 1;
  const [top, bottom, above, below, ...edges] = [
    "paddingTop",
    "paddingBottom",
    "marginTop",
    "marginBottom",
    "borderTopWidth",
    "borderBottomWidth",
  ].map((side) => px(node, side));
  const lines = edges[0] + edges[1];
  const size = (t) => {
    if (height > innerHeight) return `max-height:${t * innerHeight}px`;
    if (wrapped) return `grid-template-rows:${t}fr`;
    return `height:${t * height}px;padding-top:${t * top}px;padding-bottom:${t * bottom}px`;
  };
  const far = node.getBoundingClientRect().top > innerHeight;
  const frame = (t, u) =>
    `${size(t)};min-height:0;overflow:clip;overflow-clip-margin:4px;margin-top:${above * t - gap * u}px;margin-bottom:${below * t - lines * u}px;opacity:${t}`;
  return paced({
    heavy: far || height > 300,
    css: (t, u) => (far ? frame(0, 1) : frame(t, u)),
    tick: pad
      ? (t) => {
          box.style.paddingTop = t < 1 ? `${pad * t}px` : "";
        }
      : undefined,
  });
};

export const unfoldRow = (row) => {
  if (calm()) return fade();
  const { top, height } = row.getBoundingClientRect();
  const far = top > innerHeight;
  return paced({
    heavy: true,
    css: (t) => `--unfold:${far ? 0 : t};--row-size:${height}px;opacity:${t}`,
    tick: (t) => row.toggleAttribute("data-unfolding", t < 1),
  });
};

const growing = new WeakMap();

const grow = (box, from, rows) => {
  const to = box.getBoundingClientRect().height;
  if (Math.abs(to - from) < 0.5) return;
  const opening = to > from;
  const gone = opening ? [] : rows.filter(([row]) => !row.isConnected);
  for (const [row, parent, above] of gone) {
    row.inert = true;
    if (above?.isConnected) above.after(row);
    else parent.prepend(row);
  }
  const most = Math.min(from, to) + innerHeight;
  const run = box.animate(
    [from, to].map((h) => ({
      height: `${Math.min(h, most)}px`,
      overflow: "clip",
      overflowClipMargin: "4px",
    })),
    {
      duration: opening ? OPEN : CLOSE,
      easing: "cubic-bezier(0.215, 0.61, 0.355, 1)",
    },
  );
  const finish = () => {
    growing.delete(box);
    run.cancel();
    for (const [row] of gone) row.remove();
  };
  growing.set(box, finish);
  run.onfinish = finish;
};

export const unroll = async (target, change) => {
  if (!target || calm()) {
    change();
    return;
  }
  const starts = [target].flat().map((box) => {
    const from = box.getBoundingClientRect().height;
    growing.get(box)?.();
    const rows = [...box.querySelectorAll("li, tr, label")].map((row) => [
      row,
      row.parentElement,
      row.previousElementSibling,
    ]);
    return [box, from, rows];
  });
  change();
  await tick();
  for (const [box, from, rows] of starts)
    if (box.isConnected) grow(box, from, rows);
};

export const rise = () => {
  if (calm()) return { duration: 120, css: (t) => `opacity:${t}` };
  return ({ direction }) => ({
    duration: direction === "out" ? 100 : 140,
    easing: cubicOut,
    css: (t, u) =>
      `opacity:${t};transform:translateY(${u * (direction === "out" ? 4 : 8)}px)`,
  });
};

const stop = (el) => {
  for (const a of el.getAnimations()) if (a.id === "settle") a.cancel();
};

const play = (el, frames) =>
  el.animate(frames, { id: "settle", duration: 140, easing: easeOut() });

export const settle = async (box, change) => {
  if (!box || calm()) {
    change();
    return;
  }
  const rows = () => [...box.querySelectorAll("[data-row]")];
  const before = box.getBoundingClientRect();
  const tops = new Map(
    rows().map((r) => [
      r.dataset.row,
      r.getBoundingClientRect().top - before.top,
    ]),
  );
  change();
  await tick();
  if (!box.isConnected) return;
  const now = rows();
  stop(box);
  now.forEach(stop);
  const after = box.getBoundingClientRect();
  const moves = now.map((r) => {
    const old = tops.get(r.dataset.row);
    const top = r.getBoundingClientRect().top - after.top;
    return [r, old === undefined ? null : old - top];
  });
  if (Math.abs(before.height - after.height) > 0.5)
    play(box, [
      { height: `${before.height}px`, overflow: "clip" },
      { height: `${after.height}px`, overflow: "clip" },
    ]);
  for (const [r, by] of moves) {
    if (by === null) play(r, [{ opacity: 0 }, { opacity: 1 }]);
    else if (Math.abs(by) > 0.5)
      play(r, [{ transform: `translateY(${by}px)` }, { transform: "none" }]);
  }
};
