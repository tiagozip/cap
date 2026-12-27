import { warm } from "../place.js";

const OWN = "a, button, input, label, select, [role=menu]";
const POINT_MS = 60;

export const rowPress = (row) => {
  let timer;
  const link = () => row.querySelector("a[data-open]");
  const prepare = () => {
    clearTimeout(timer);
    const target = link();
    if (target) warm(target);
  };
  const point = () => {
    clearTimeout(timer);
    if (link()) timer = setTimeout(prepare, POINT_MS);
  };
  const leave = () => clearTimeout(timer);
  const press = (e) => {
    if (e.defaultPrevented || e.target.closest(OWN)) return;
    if (getSelection()?.toString()) return;
    const { metaKey, ctrlKey, shiftKey } = e;
    row.querySelector("[data-open]")?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        metaKey,
        ctrlKey,
        shiftKey,
      }),
    );
  };
  const listeners = {
    click: press,
    pointerenter: point,
    pointerleave: leave,
    pointerdown: prepare,
    focusin: point,
    focusout: leave,
  };
  for (const [type, run] of Object.entries(listeners))
    row.addEventListener(type, run);
  return () => {
    clearTimeout(timer);
    for (const [type, run] of Object.entries(listeners))
      row.removeEventListener(type, run);
  };
};
