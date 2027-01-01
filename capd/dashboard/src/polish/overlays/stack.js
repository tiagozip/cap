const DURATION = 380;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const SETTLE = "cubic-bezier(0.23, 1, 0.32, 1)";
const SHIFT = 40;
const PEEK = 14;
const STEP = 0.05;
const HANDOFF = 80;
const PHONE = 640;

const layers = [];
const cameFrom = new WeakMap();
const sliding = new WeakMap();
let gone = null;

const calm = matchMedia("(prefers-reduced-motion: reduce)");

const overlayOf = (node) => {
  const el = node.previousElementSibling;
  return el?.dataset.slot === "dialog-overlay" ? el : null;
};

const arrange = () => {
  let front = 0;
  for (let i = layers.length - 1; i >= 0; i--) {
    const { node, height } = layers[i];
    const depth = layers.length - 1 - i;
    const rest =
      innerWidth < PHONE
        ? innerHeight -
          height -
          (Number.parseFloat(getComputedStyle(node).bottom) || 0)
        : (innerHeight - height) / 2;
    if (!depth) {
      delete node.dataset.behind;
      front = rest;
      continue;
    }
    const scale = 1 - depth * STEP;
    const top = rest + (height * (1 - scale)) / 2;
    front = Math.max(4, Math.min(top, front - PEEK));
    node.style.setProperty("--dialog-origin", "center");
    node.style.setProperty("--behind-y", `${front - top}px`);
    node.style.setProperty("--behind-scale", scale);
    node.dataset.behind = "";
  }
};

addEventListener("resize", arrange, { passive: true });

export const capture = (node, size) => {
  sliding.get(node)?.();
  const shot = node.cloneNode(true);
  const fields = node.querySelectorAll("input, textarea, select");
  shot.querySelectorAll("input, textarea, select").forEach((el, i) => {
    el.removeAttribute("name");
    if (el.type !== "file") el.value = fields[i].value;
    el.checked = fields[i].checked;
  });
  const drawn = node.querySelectorAll("canvas");
  shot.querySelectorAll("canvas").forEach((el, i) => {
    if (drawn[i].width && drawn[i].height)
      el.getContext("2d")?.drawImage(drawn[i], 0, 0);
  });
  for (const el of shot.querySelectorAll("[id], [for], [form], [role]"))
    for (const name of ["id", "for", "form", "role"]) el.removeAttribute(name);
  for (const el of [...shot.children])
    if (el.matches("[data-slot=dialog-close], [data-leaving], [data-still]"))
      el.remove();
  const scrolled = [...node.children].map((el) => el.scrollTop);
  const width = size?.width ?? node.offsetWidth;
  const height = size?.height ?? node.offsetHeight;
  const page = document.createElement("div");
  page.className = shot.className;
  page.append(...shot.childNodes);
  page.dataset.leaving = "";
  page.inert = true;
  page.setAttribute("aria-hidden", "true");
  Object.assign(page.style, {
    position: "absolute",
    inset: "0 auto auto 50%",
    width: `${width}px`,
    height: `${height}px`,
    maxWidth: "none",
    maxHeight: "none",
    translate: "-50%",
    background: "none",
    pointerEvents: "none",
  });
  return { page, width, height, scrolled };
};

export const slide = (node, shot, back) => {
  sliding.get(node)?.();
  if (calm.matches) return;
  const width = node.offsetWidth;
  const height = node.offsetHeight;
  const entering = [...node.children].filter(
    (el) => !el.matches("[data-slot=dialog-close], [data-still]"),
  );
  const kept = entering.map((el) => el.getAttribute("style"));
  const sizes = entering.map((el) => [el.offsetWidth, el.offsetHeight]);
  entering.forEach((el, i) => {
    el.style.flexShrink = "0";
    if (getComputedStyle(el).position === "absolute") return;
    el.style.width = `${sizes[i][0]}px`;
    el.style.maxWidth = "none";
    if (el.scrollHeight > el.clientHeight + 1)
      el.style.height = `${sizes[i][1]}px`;
  });
  const held =
    shot.page.querySelector("[data-hold]") && node.querySelector("[data-hold]");
  const still = held?.cloneNode(true);
  if (held) {
    const frame = node.getBoundingClientRect();
    const box = held.getBoundingClientRect();
    still.dataset.leaving = "";
    still.inert = true;
    still.setAttribute("aria-hidden", "true");
    Object.assign(still.style, {
      position: "absolute",
      margin: 0,
      left: `${box.left - frame.left}px`,
      top: `${box.top - frame.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      pointerEvents: "none",
    });
  }
  node.style.overflow = "clip";
  node.append(shot.page);
  [...shot.page.children].forEach((el, i) => {
    el.scrollTop = shot.scrolled[i] ?? 0;
  });
  const from = back ? -SHIFT : SHIFT;
  const grow = height - shot.height;
  const aside = (shot.width - width) / 2;
  const timing = { duration: DURATION, easing: EASE, fill: "both" };
  const isFooter = (el) => el.matches("[data-slot=dialog-footer]");
  const leaving = [...shot.page.children];
  const swapped = entering.some(isFooter) && leaving.some(isFooter);
  const runs = [
    node.animate(
      {
        width: [`${shot.width}px`, `${width}px`],
        height: [`${shot.height}px`, `${height}px`],
        maxWidth: ["none", "none"],
      },
      timing,
    ),
  ];
  const clip = (bottom) => `inset(-4rem -4rem ${bottom}px)`;
  for (const el of leaving) {
    const footer = isFooter(el);
    runs.push(
      el.animate(
        { opacity: [1, 0] },
        { duration: footer ? 160 : 90, easing: "ease-out", fill: "both" },
      ),
      el.animate(
        footer
          ? { translate: ["0 0", `0 ${grow}px`] }
          : {
              transform: ["none", `translateX(${-from}px)`],
              clipPath: [clip(0), clip(Math.max(0, -grow))],
            },
        timing,
      ),
    );
  }
  for (const el of entering) {
    const footer = isFooter(el);
    runs.push(
      el.animate(
        footer
          ? { translate: [`${aside}px ${-grow}px`, "0 0"] }
          : {
              translate: [`${aside}px 0`, "0 0"],
              clipPath: [clip(Math.max(0, grow)), clip(0)],
            },
        timing,
      ),
    );
    if (footer && swapped) continue;
    const late = { delay: 70, easing: SETTLE, fill: "both" };
    runs.push(el.animate({ opacity: [0, 1] }, { ...late, duration: 220 }));
    if (!footer)
      runs.push(
        el.animate(
          { transform: [`translateX(${from}px)`, "none"] },
          { ...late, duration: DURATION - 70 },
        ),
      );
  }
  if (held) {
    shot.page.querySelector("[data-hold]").style.opacity = 0;
    node.append(still);
    held.style.opacity = 0;
    runs.push(still.animate({ translate: [`${aside}px 0`, "0 0"] }, timing));
  }
  const finish = () => {
    if (sliding.get(node) !== finish) return;
    sliding.delete(node);
    for (const run of runs) run.cancel();
    shot.page.remove();
    still?.remove();
    held?.style.removeProperty("opacity");
    node.style.removeProperty("overflow");
    entering.forEach((el, i) => {
      for (const name of ["flex-shrink", "width", "max-width", "height"])
        el.style.removeProperty(name);
      if (kept[i]) el.setAttribute("style", kept[i]);
    });
  };
  sliding.set(node, finish);
  runs[0].onfinish = finish;
};

const settle = (layer) => {
  const at = layers.indexOf(layer);
  if (at < 0) return;
  const { node, key } = layer;
  const old = gone;
  const overlay = overlayOf(node);
  if (at > 0 && !layer.dim && overlay) overlay.style.background = "transparent";
  arrange();
  if (
    !old ||
    old.at !== at ||
    old.node === node ||
    performance.now() - old.when > HANDOFF
  )
    return;
  gone = null;
  const back = cameFrom.get(old.key) === key;
  if (!back) cameFrom.set(key, old.key);
  node.style.animation = "none";
  if (overlay) overlay.style.animation = "none";
  old.node.style.visibility = "hidden";
  const oldOverlay = overlayOf(old.node);
  if (oldOverlay) oldOverlay.style.visibility = "hidden";
  slide(node, capture(old.node, old), back);
};

export const stack = (node, key, dim) => {
  const layer = { node, key, dim, width: 0, height: 0 };
  const measure = () => {
    if (!node.isConnected) return;
    layer.width = node.offsetWidth;
    layer.height = node.offsetHeight;
  };
  measure();
  node.style.removeProperty("visibility");
  overlayOf(node)?.style.removeProperty("visibility");
  const watch = new ResizeObserver(() => {
    measure();
    arrange();
  });
  watch.observe(node);
  layers.push(layer);
  queueMicrotask(() => settle(layer));
  return () => {
    watch.disconnect();
    const at = layers.indexOf(layer);
    layers.splice(at, 1);
    gone = { ...layer, at, when: performance.now() };
    arrange();
  };
};
