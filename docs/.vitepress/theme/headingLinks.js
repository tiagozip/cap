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
  if (!location.hash) return;
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  const entry = target?.closest("details.ref");
  if (entry && !entry.open) {
    entry.open = true;
    target.scrollIntoView();
  }
};

export const watchHeadingLinks = () => {
  window.addEventListener("hashchange", revealEntry);
  requestAnimationFrame(revealEntry);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  document.addEventListener("click", (event) => {
    const link = event.target.closest?.(".vp-doc :is(h2, h3) > .header-anchor");
    if (!link) return;
    navigator.clipboard?.writeText(link.href).catch(() => {});
    link.classList.add("copied");
    clearTimeout(timers.get(link));
    timers.set(
      link,
      setTimeout(() => link.classList.remove("copied"), 1600),
    );
    if (!calm.matches) sweep(link.parentElement);
  });
};
