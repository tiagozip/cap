import { busy } from "./loading.svelte.js";

const MAX_LENGTH = 1_500_000;
const LIMIT_MS = 1500;
const PATIENCE_MS = 600;
const CALM_FRAMES = 3;
const PICTURE = "cap_frame_picture";
const ACTS = ["pointerdown", "keydown", "wheel", "touchstart"];
const OPEN =
  "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]:not([hidden])";

const root = document.documentElement;
setTimeout(() => delete root.dataset.holding, PATIENCE_MS);

const drawn = () => document.getElementById("cap-frame");
const main = () => document.getElementById("main");

export const frameUp = () => !!drawn() || "holding" in root.dataset;

const inView = (el) => {
  const { top, bottom, width } = el.getBoundingClientRect();
  return width > 0 && bottom > 0 && top < innerHeight;
};

const ROWS = "#main tr, #main li";

const still = (canvas) => {
  const img = new Image(canvas.width, canvas.height);
  img.className = canvas.className;
  img.style.cssText = canvas.style.cssText;
  if (inView(canvas)) img.src = canvas.toDataURL("image/webp", 0.92);
  return img;
};

const markup = (drawings = false) => {
  const app = document.getElementById("app");
  const below = [...app.querySelectorAll(ROWS)].map(
    (row) => row.getBoundingClientRect().top > innerHeight * 1.5,
  );
  const stills = drawings ? [...app.querySelectorAll("canvas")].map(still) : [];
  const copy = app.cloneNode(true);
  const canvases = [...copy.querySelectorAll("canvas")];
  const rows = [...copy.querySelectorAll(ROWS)];
  for (const [i, img] of stills.entries()) canvases[i].replaceWith(img);
  for (const [i, row] of rows.entries()) if (below[i]) row.remove();
  for (const img of copy.querySelectorAll("img")) img.decoding = "sync";
  return copy.innerHTML;
};

const lateStyles = (early) =>
  [...document.styleSheets]
    .filter((sheet) => !early.includes(sheet))
    .map(({ cssRules }) => [...cssRules].map((r) => r.cssText).join(""))
    .join("");

const save = (store, name, sign, html) => {
  try {
    if (html.length > MAX_LENGTH) store.removeItem(name);
    else store.setItem(name, JSON.stringify({ sign, html }));
  } catch {}
};

const keepPicture = () => {
  const { signs, sheets } = window.CAP_FRAME ?? {};
  if (!signs || frameUp()) return;
  if (!localStorage.getItem("cap_auth")) return;
  const plain =
    main()?.scrollTop < 1 && !document.querySelector(OPEN) && !unfinished();
  if (plain)
    save(
      sessionStorage,
      PICTURE,
      signs.picture(),
      `<style>${lateStyles(sheets)}</style>${markup(true)}`,
    );
  else sessionStorage.removeItem(PICTURE);
};

const unfinished = () =>
  busy() ||
  !main()?.querySelector("h1") ||
  [...main().querySelectorAll('[aria-busy="true"]')].some(inView);

const finished = () =>
  new Promise((resolve) => {
    const started = performance.now();
    let calm = 0;
    let height = 0;
    const done = () => {
      for (const type of ACTS) removeEventListener(type, done, true);
      calm = Number.POSITIVE_INFINITY;
      resolve();
    };
    for (const type of ACTS)
      addEventListener(type, done, { capture: true, passive: true });
    const look = () => {
      if (calm === Number.POSITIVE_INFINITY) return;
      const next = Math.min(main()?.scrollHeight ?? 0, innerHeight * 1.5);
      calm = unfinished() || next !== height ? 0 : calm + 1;
      height = next;
      if (calm >= CALM_FRAMES || performance.now() - started > LIMIT_MS) done();
      else setTimeout(look, 8);
    };
    look();
  });

const reveal = () => {
  delete root.dataset.holding;
  drawn()?.remove();
};

export const settleFrame = async ({ view, siteKey, tab, query }) => {
  const page = window.CAP_FRAME;
  if (!page) return;
  const fits =
    page.styled &&
    page.name &&
    view === "key" &&
    siteKey === page.siteKey &&
    tab === page.tab &&
    !query;
  const html = fits ? markup() : null;
  await finished();
  reveal();
  addEventListener("pagehide", keepPicture);
  if (html)
    setTimeout(() =>
      save(localStorage, page.name, page.signs.page(siteKey), html),
    );
};
