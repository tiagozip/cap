const DWELL = 350;
const FETCH = 80;
const LINGER = 90;
const WARM = 250;
const MARK = "[data-entity]";

const specs = new WeakMap();
const parts = () =>
  Promise.all([import("./facts.svelte.js"), import("./HoverCards.svelte")]);

export const card = $state({
  anchor: null,
  spec: null,
  open: false,
  used: false,
});

let over = null;
let opening;
let fetching;
let closing;
let watching;
let closedAt = 0;
let turn = 0;
let pinned = false;
let shown = false;
let spot = "";
let parked = null;

const boxOf = (el) =>
  getComputedStyle(el).display === "contents"
    ? (el.firstElementChild ?? el.parentElement)
    : el;

const prepare = (el) => {
  card.used = true;
  parts().then(
    ([facts]) => facts.load(specs.get(el)),
    () => {},
  );
};

export const hideCard = () => {
  turn += 1;
  over = null;
  pinned = false;
  clearTimeout(opening);
  clearTimeout(fetching);
  clearTimeout(closing);
  clearInterval(watching);
  if (!shown) return;
  shown = false;
  card.open = false;
  closedAt = performance.now();
};

export const showCard = async (el, { pin = false } = {}) => {
  const spec = specs.get(el);
  if (!spec) return;
  const mine = ++turn;
  clearTimeout(opening);
  clearTimeout(closing);
  card.used = true;
  const loaded = await parts().catch(() => null);
  const worth = loaded && (await loaded[0].ready(spec));
  if (mine !== turn) return;
  if (!worth || !el.isConnected) return hideCard();
  pinned = pin;
  card.anchor = boxOf(el);
  card.spec = spec;
  shown = true;
  card.open = true;
  clearInterval(watching);
  watching = setInterval(() => !card.anchor?.isConnected && reset(), 200);
};

const enter = (el) => {
  over = el;
  turn += 1;
  clearTimeout(opening);
  clearTimeout(fetching);
  clearTimeout(closing);
  fetching = setTimeout(prepare, FETCH, el);
  if (shown || performance.now() - closedAt < WARM) showCard(el);
  else opening = setTimeout(showCard, DWELL, el);
};

const leave = () => {
  if (!over && !shown) return;
  over = null;
  turn += 1;
  clearTimeout(opening);
  clearTimeout(fetching);
  clearTimeout(closing);
  if (shown && !pinned) closing = setTimeout(hideCard, LINGER);
};

const reset = () => {
  hideCard();
  closedAt = 0;
};

const pointed = (e) => {
  if (e.pointerType === "touch" || e.buttons) return;
  const el = e.target.closest?.(MARK);
  if (el && el === over) return;
  const at = `${e.clientX},${e.clientY}`;
  const replaced = over && !over.isConnected;
  parked = at === spot && !replaced ? el : null;
  spot = at;
  if (parked) return;
  if (el) enter(el);
  else if (over) leave();
};

const focused = ({ target }) => {
  if (!target.matches?.(":focus-visible")) return;
  const el =
    target.closest(MARK) ??
    (target.matches("a, button") ? target.querySelector(MARK) : null);
  if (el) enter(el);
};

const moved = (e) => {
  spot = `${e.clientX},${e.clientY}`;
  if (!parked) return;
  const el = parked;
  parked = null;
  if (el.isConnected && el.contains(e.target)) enter(el);
};

const dropped = () => {
  const el = over;
  reset();
  over = el;
};

const scrolled = () => !pinned && reset();

let listening = false;
const listen = () => {
  if (listening) return;
  listening = true;
  const quiet = { capture: true, passive: true };
  document.addEventListener("pointerover", pointed, quiet);
  document.addEventListener("pointermove", moved, quiet);
  document.addEventListener("pointerdown", dropped, quiet);
  document.addEventListener("click", dropped, quiet);
  document.addEventListener("contextmenu", dropped, quiet);
  document.addEventListener("focusin", focused, quiet);
  document.addEventListener("focusout", () => !pinned && leave(), quiet);
  document.addEventListener("scroll", scrolled, quiet);
  document.documentElement.addEventListener("pointerleave", leave, quiet);
  addEventListener("blur", reset);
  addEventListener("hashchange", reset);
  addEventListener("popstate", reset);
};

export const entityHover = (kind, value, options) => (node) => {
  if (!kind || value == null || value === "") return;
  listen();
  specs.set(node, { kind, value: String(value), ...options });
  node.dataset.entity = kind;
  return () => {
    specs.delete(node);
    delete node.dataset.entity;
  };
};
