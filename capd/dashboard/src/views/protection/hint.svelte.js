const DAYS = 7;
const DWELL = 250;
let timer;
let last = 0;
let turn = 0;

export const hint = $state({
  anchor: null,
  open: false,
  name: "",
  text: "",
  days: null,
});

const reveal = (next, now) => {
  clearTimeout(timer);
  const show = () => {
    turn += 1;
    Object.assign(hint, { days: null, ...next, open: true });
    next.onshow?.();
  };
  if (now || hint.open || Date.now() - last < 300) show();
  else timer = setTimeout(show, DWELL);
};

export const showHint = (anchor, name, text, now) =>
  reveal({ anchor, name, text }, now);

export const tapHint = (name, text) => (node) => {
  const enter = (e) => e.pointerType === "mouse" && showHint(node, name, text);
  const focus = () =>
    node.matches(":focus-visible") && showHint(node, name, text);
  const click = () => showHint(node, name, text, true);
  const events = {
    pointerenter: enter,
    pointerleave: hideHint,
    focus,
    blur: hideHint,
    click,
  };
  for (const [type, fn] of Object.entries(events))
    node.addEventListener(type, fn);
  return () => {
    if (hint.anchor === node) hideHint();
    for (const [type, fn] of Object.entries(events))
      node.removeEventListener(type, fn);
  };
};

export const hideHint = () => {
  clearTimeout(timer);
  if (!hint.open) return;
  last = Date.now();
  const mine = ++turn;
  queueMicrotask(() => {
    if (mine === turn) hint.open = false;
  });
};

export const byDay = (series) => {
  const days = Array(DAYS).fill(0);
  const span = DAYS / series.length;
  series.forEach((n, i) => {
    const from = i * span;
    const to = from + span;
    for (let day = Math.floor(from); day < Math.min(to, DAYS); day++)
      days[day] += (n * (Math.min(to, day + 1) - Math.max(from, day))) / span;
  });
  return days.map(Math.round);
};

export const weekHint = (name, text, load) => (node) => {
  if (!load) return;
  const show = (now) =>
    reveal(
      {
        anchor: node,
        name,
        text,
        days: [],
        onshow: async () => {
          const series = await load();
          if (hint.anchor === node && hint.name === name)
            hint.days = series?.length ? byDay(series) : null;
        },
      },
      now,
    );
  const enter = (e) => e.pointerType === "mouse" && show();
  const focus = () => node.matches(":focus-visible") && show();
  const click = (e) =>
    e.pointerType === "touch" && !node.closest("a") && show(true);
  node.addEventListener("pointerenter", enter);
  node.addEventListener("pointerleave", hideHint);
  node.addEventListener("focus", focus);
  node.addEventListener("blur", hideHint);
  node.addEventListener("click", click);
  return () => {
    if (hint.anchor === node) hideHint();
    node.removeEventListener("pointerenter", enter);
    node.removeEventListener("pointerleave", hideHint);
    node.removeEventListener("focus", focus);
    node.removeEventListener("blur", hideHint);
    node.removeEventListener("click", click);
  };
};
