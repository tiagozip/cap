const box = () => document.querySelector(".VPLocalSearchBox");

const settle = (open) =>
  new Promise((resolve) => {
    const done = () => {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => !!box() === open && done());
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(done, 1000);
  });

const editing = (event) =>
  event.target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName);

const SHADOW = [
  "0 2px 2px -1px #0000004d",
  "0 4px 4px -2px #0000004d",
  "0 8px 8px -4px #0000004d",
  "0 16px 16px -8px #0000004d",
  "0 32px 32px -16px #0000004d",
  "0 48px 64px -24px #00000066",
].join(", ");
const NO_SHADOW = SHADOW.replace(/#[0-9a-f]{8}/g, "#00000000");

const addEsc = () => {
  const bar = document.querySelector(".VPLocalSearchBox .search-bar");
  if (!bar || bar.querySelector(".search-esc")) return;
  const esc = document.createElement("span");
  esc.className = "search-esc";
  esc.textContent = "esc";
  esc.setAttribute("aria-hidden", "true");
  bar.append(esc);
};

export const morphSearch = () => {
  new MutationObserver(addEsc).observe(document.body, { childList: true });
  if (!document.startViewTransition) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = matchMedia("(pointer: coarse)");
  let replaying = false;

  const morph = (event, open, replay) => {
    if (replaying || calm.matches || coarse.matches || !!box() === open) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const root = document.documentElement;
    const corner = getComputedStyle(button() ?? root).borderTopLeftRadius;
    root.classList.add("search-morphing");
    root.classList.toggle("search-opening", open);
    const transition = document.startViewTransition(async () => {
      replaying = true;
      replay();
      replaying = false;
      await settle(open);
      addEsc();
    });
    transition.ready
      .then(() =>
        root.animate(
          {
            boxShadow: open ? [NO_SHADOW, SHADOW] : [SHADOW, NO_SHADOW],
            backgroundColor: open ? ["var(--ground)", "var(--panel)"] : ["var(--panel)", "var(--ground)"],
            borderRadius: open ? [corner, "24px"] : ["24px", corner],
          },
          {
            duration: 280,
            easing: "cubic-bezier(0.2, 0.9, 0.3, 1)",
            fill: "both",
            pseudoElement: "::view-transition-group(search)",
          },
        ),
      )
      .catch(() => {});
    transition.finished.finally(() => root.classList.remove("search-morphing", "search-opening"));
  };

  const button = () => document.querySelector(":is(.VPNavBar, .homev2-search) .DocSearch-Button");
  const backdrop = () => document.querySelector(".VPLocalSearchBox .backdrop");

  document.addEventListener(
    "click",
    (event) => {
      if (event.target.closest?.(":is(.VPNavBar, .homev2-search) .DocSearch-Button")) morph(event, true, () => button()?.click());
      else if (event.target.closest?.(".VPLocalSearchBox .backdrop")) morph(event, false, () => backdrop()?.click());
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event) => {
      const opens =
        (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) ||
        (event.key === "/" && !editing(event));
      if (opens && button()) morph(event, true, () => button().click());
      else if (event.key === "Escape" && backdrop()) morph(event, false, () => backdrop().click());
    },
    true,
  );
};
