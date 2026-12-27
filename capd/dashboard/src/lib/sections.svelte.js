import { untrack } from "svelte";
import { app, pageHref, pageQuery, swap } from "./state.svelte.js";
import { showSection } from "./utils.js";

const queried = () => pageQuery().get("section") ?? "";
const linked = () => new URLSearchParams(app.route.query).get("section");

export function trackSections({
  ids,
  path,
  body,
  top = true,
  prefix = "sec-",
  asked = queried,
  routed = linked,
  pathOf = (id) => `${path()}?section=${id}`,
}) {
  let current = $state(untrack(asked));
  let jumping = 0;

  const show = (id) => {
    current = id;
    swap(pathOf(id));
    const el = document.getElementById(`${prefix}${id}`);
    if (!el) return;
    jumping = Date.now();
    showSection(el, top && id === ids()[0]);
  };

  $effect.pre(() => {
    if (!ids().includes(current)) current = ids()[0];
  });

  let first = true;
  $effect(() => {
    const next = routed();
    if (next && !first) untrack(() => show(next));
    first = false;
  });

  $effect(() => {
    const start = untrack(asked);
    if (!start) return;
    requestAnimationFrame(() => show(start));
    const el = document.getElementById(body);
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (asked() === start) show(start);
      else ro.disconnect();
    });
    ro.observe(el);
    const stop = () => ro.disconnect();
    const timer = setTimeout(stop, 10_000);
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
    for (const name of inputs)
      addEventListener(name, stop, {
        passive: true,
        capture: true,
        once: true,
      });
    return () => {
      clearTimeout(timer);
      stop();
      for (const name of inputs)
        removeEventListener(name, stop, { capture: true });
    };
  });

  $effect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    const known = ids();
    let frame = 0;
    const read = () => {
      frame = 0;
      if (Date.now() - jumping < 150) return;
      const top = 96;
      const view = main.clientHeight;
      const max = main.scrollHeight - view;
      const reach = Math.min(view, max);
      const left = max - main.scrollTop;
      const line =
        main.getBoundingClientRect().top +
        top +
        (left < reach ? (1 - left / reach) * (view - top) : 0);
      const passed = ids().filter((id) => {
        const el = document.getElementById(`${prefix}${id}`);
        return el?.offsetHeight && el.getBoundingClientRect().top <= line;
      });
      current = passed.at(-1) ?? ids()[0];
    };
    const scroll = () => {
      if (Date.now() - jumping < 150) jumping = Date.now();
      else frame ||= requestAnimationFrame(read);
    };
    main.addEventListener("scroll", scroll, { passive: true });
    if (known.length) frame = requestAnimationFrame(read);
    return () => {
      cancelAnimationFrame(frame);
      main.removeEventListener("scroll", scroll);
    };
  });

  return {
    get current() {
      return current;
    },
    set current(id) {
      current = id;
    },
    href: (id) => pageHref(pathOf(id)),
    show,
  };
}
