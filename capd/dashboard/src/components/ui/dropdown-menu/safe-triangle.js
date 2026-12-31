const STALL = 80;
const STRIDE = 6;
const SLACK = 8;
const EVENTS = ["pointermove", "pointerleave", "pointerenter"];

const within = (x, y, r) =>
  x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

const moveTo = (target, x, y) =>
  target?.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      cancelable: true,
      pointerType: "mouse",
      clientX: x,
      clientY: y,
    }),
  );

export const safeTriangle = (trigger) => {
  let release = () => {};

  const track = (start) => {
    release();
    if (start.pointerType !== "mouse") return;
    const menu = document.getElementById(trigger.getAttribute("aria-controls"));
    const box = menu?.getBoundingClientRect();
    if (!box?.width) return;
    const own = trigger.getBoundingClientRect();
    const left = box.right <= own.left + SLACK;
    if (!left && box.left < own.right - SLACK) return;
    const edge = left ? box.right : box.left;
    const run = Math.abs(start.clientX - edge);
    const gone = (x) => (left ? start.clientX - x : x - start.clientX);
    let last = start;
    let farthest = 0;
    let timer;

    const inside = ({ clientX: x, clientY: y }) => {
      const share = run > 0 ? gone(x) / run : 1;
      if (share < 0) return false;
      const reach = Math.min(1, share);
      return (
        y >= start.clientY + (box.top - start.clientY) * reach - SLACK &&
        y <= start.clientY + (box.bottom - start.clientY) * reach + SLACK
      );
    };

    const settle = () => {
      release();
      const { clientX: x, clientY: y } = last;
      const under = document.elementFromPoint(x, y);
      if (menu.contains(under) || trigger.contains(under)) return;
      moveTo(document, -9999, -9999);
      moveTo(under, x, y);
    };

    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, STALL);
    };

    const follow = (e) => {
      if (
        !menu.isConnected ||
        within(e.clientX, e.clientY, box) ||
        trigger.contains(e.target)
      )
        return release();
      last = e;
      e.stopPropagation();
      if (!inside(e)) return settle();
      if (gone(e.clientX) < farthest + STRIDE) return;
      farthest = gone(e.clientX);
      arm();
    };

    release = () => {
      clearTimeout(timer);
      for (const name of EVENTS) removeEventListener(name, follow, true);
      release = () => {};
    };
    for (const name of EVENTS) addEventListener(name, follow, true);
    arm();
  };

  trigger.addEventListener("pointerleave", track);
  return () => {
    release();
    trigger.removeEventListener("pointerleave", track);
  };
};
