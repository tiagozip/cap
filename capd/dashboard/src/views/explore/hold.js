export const hold = (fn) => (node) => {
  let timer = 0;
  let start = null;
  let fired = false;
  const cancel = () => {
    clearTimeout(timer);
    start = null;
  };
  const down = (ev) => {
    if (ev.pointerType !== "touch") return;
    fired = false;
    start = [ev.clientX, ev.clientY];
    timer = setTimeout(() => {
      fired = true;
      fn({
        currentTarget: node,
        clientX: start[0],
        clientY: start[1],
        preventDefault() {},
      });
      start = null;
    }, 450);
  };
  const move = (ev) => {
    if (start && Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) > 8)
      cancel();
  };
  const click = (ev) => {
    if (!fired) return;
    fired = false;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  };
  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", cancel);
  node.addEventListener("pointercancel", cancel);
  node.addEventListener("click", click, true);
  return () => {
    cancel();
    node.removeEventListener("pointerdown", down);
    node.removeEventListener("pointermove", move);
    node.removeEventListener("pointerup", cancel);
    node.removeEventListener("pointercancel", cancel);
    node.removeEventListener("click", click, true);
  };
};
