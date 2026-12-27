export const aboveKeyboard = (el) => {
  const view = window.visualViewport;
  if (!view) return;
  const fit = () => {
    const hidden =
      view.scale > 1.01 ? 0 : innerHeight - view.height - view.offsetTop;
    el.style.setProperty("--keyboard", `${Math.max(0, hidden)}px`);
  };
  fit();
  view.addEventListener("resize", fit);
  view.addEventListener("scroll", fit);
  return () => {
    view.removeEventListener("resize", fit);
    view.removeEventListener("scroll", fit);
  };
};
