export function watchSidebarMotion() {
  let pressed = 0;
  const easing = "cubic-bezier(0.23, 1, 0.32, 1)";
  document.addEventListener(
    "click",
    (e) => {
      if (e.target.closest?.(".VPSidebar .item")) pressed = performance.now();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target.closest?.(".VPSidebar .item")) pressed = performance.now();
    },
    true,
  );

  new MutationObserver((records) => {
    if (performance.now() - pressed > 400 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const { target, oldValue } of records) {
      if (!target.classList?.contains("VPSidebarItem")) continue;
      const was = oldValue?.split(" ").includes("collapsed");
      const is = target.classList.contains("collapsed");
      const items = target.querySelector(":scope > .items");
      if (was === is || !items) continue;
      items.getAnimations().forEach((a) => a.cancel());
      items.classList.add("is-animating");
      const done = () => items.classList.remove("is-animating", "is-closing");
      if (is) {
        items.classList.add("is-closing");
        const height = items.scrollHeight;
        items.animate(
          [
            { height: `${height}px`, opacity: 1 },
            { height: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 },
          ],
          { duration: 150, easing },
        ).onfinish = done;
      } else {
        items.classList.remove("is-closing");
        items.animate(
          [
            { height: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 },
            { height: `${items.scrollHeight}px`, opacity: 1 },
          ],
          { duration: 200, easing },
        ).onfinish = done;
      }
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
}
