import { getScrollOffset } from "vitepress";
import { markRow } from "./rowLinks.js";

const timers = new WeakMap();

const sweep = (heading) => {
  heading.querySelector(":scope > .heading-shine")?.remove();
  const copy = document.createElement("span");
  copy.className = "heading-shine";
  copy.setAttribute("aria-hidden", "true");
  copy.innerHTML = heading.innerHTML;
  const range = document.createRange();
  range.selectNodeContents(heading);
  const width = range.getBoundingClientRect().right - heading.getBoundingClientRect().left;
  heading.append(copy);
  copy
    .animate([{ maskPosition: "-160px 0" }, { maskPosition: `${width}px 0` }], {
      duration: Math.min(1100, Math.max(750, (width + 160) * 2.6)),
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    })
    .finished.then(() => copy.remove(), () => {});
};

export const revealEntry = () => {
  markRow();
  if (!location.hash) return;
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  const entry = target?.closest("details.ref");
  if (entry && !entry.open) {
    entry.open = true;
    target.scrollIntoView();
  }
};

let release;

export const holdTarget = () => {
  release?.();
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  const page = target && target.closest(".vp-doc");
  if (!page) return;
  const align = () => {
    const padding = Number.parseInt(getComputedStyle(target).paddingTop, 10) || 0;
    const off = target.getBoundingClientRect().top - getScrollOffset() + padding;
    if (Math.abs(off) > 2) window.scrollBy({ top: off, behavior: "instant" });
  };
  const observer = new ResizeObserver(align);
  const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
  const timer = setTimeout(() => release?.(), 2500);
  release = () => {
    clearTimeout(timer);
    observer.disconnect();
    for (const name of inputs) window.removeEventListener(name, release, true);
    release = undefined;
  };
  for (const name of inputs) window.addEventListener(name, release, { capture: true, passive: true });
  observer.observe(page);
};

export const watchHeadingLinks = () => {
  window.addEventListener("hashchange", revealEntry);
  requestAnimationFrame(revealEntry);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  document.addEventListener("click", (event) => {
    const link = event.target.closest?.(".vp-doc :is(:is(h2, h3) > .header-anchor, .row-link)");
    if (!link) return;
    navigator.clipboard?.writeText(link.href).catch(() => {});
    link.classList.add("copied");
    clearTimeout(timers.get(link));
    timers.set(
      link,
      setTimeout(() => link.classList.remove("copied"), 1600),
    );
    if (!calm.matches && !link.matches(".row-link")) sweep(link.parentElement);
  });
};
