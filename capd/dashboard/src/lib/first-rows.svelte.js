const STEP = 8;

export const rowsInView = (top, row) =>
  Math.max(6, Math.ceil((window.innerHeight - top) / row));

export const firstRows = (count, total) => {
  const start = () => (typeof count === "function" ? count() : count);
  let room = $state(start());
  let frame = 0;
  let timer = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  const grow = () => {
    frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        const next = room + STEP;
        room = next < total() ? next : Number.POSITIVE_INFINITY;
        if (next < total()) grow();
      });
    });
  };
  $effect(() => stop);
  return {
    get room() {
      return room;
    },
    restart() {
      stop();
      room = start();
      grow();
    },
  };
};
