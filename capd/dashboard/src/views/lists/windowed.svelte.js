export const windowed = (height, spare = 8) => {
  let from = $state(0);
  let size = $state(24);
  const scrollerOf = (node) => {
    const { overflowY } = getComputedStyle(node);
    return !node.parentElement || /auto|scroll/.test(overflowY)
      ? node
      : scrollerOf(node.parentElement);
  };
  return {
    height,
    get size() {
      return size;
    },
    rows(list) {
      const start = Math.max(0, Math.min(from, list.length - size));
      return { start, items: list.slice(start, start + size) };
    },
    follow(body) {
      const scroller = scrollerOf(
        body.closest("[data-slot=table-container]").parentElement,
      );
      const measure = () => {
        const hidden =
          scroller.getBoundingClientRect().top -
          body.getBoundingClientRect().top;
        from = Math.max(0, Math.floor(hidden / height) - spare);
        size = Math.ceil(scroller.clientHeight / height) + spare * 2;
      };
      const ro = new ResizeObserver(measure);
      ro.observe(scroller);
      ro.observe(body);
      scroller.addEventListener("scroll", measure, { passive: true });
      return () => {
        ro.disconnect();
        scroller.removeEventListener("scroll", measure);
      };
    },
  };
};
