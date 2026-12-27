const MARGIN = "1200px 0px";
const waiting = new WeakMap();
let watcher = null;

const watch = (root) => {
  if (watcher?.root === root) return watcher;
  watcher?.disconnect();
  watcher = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        waiting.get(target)?.();
        watcher.unobserve(target);
      }
    },
    { root, rootMargin: MARGIN },
  );
  return watcher;
};

export const whenNear = (run) => (node) => {
  const io = watch(node.closest("#main"));
  waiting.set(node, run);
  io.observe(node);
  return () => io.unobserve(node);
};
