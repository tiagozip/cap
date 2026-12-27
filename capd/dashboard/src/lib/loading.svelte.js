const ACTED_WITHIN = 1000;

let open = 0;
let acted = performance.now();

const act = () => {
  acted = performance.now();
};
for (const type of ["pointerdown", "keydown", "input", "popstate"])
  addEventListener(type, act, { capture: true, passive: true });

export const begin = () => {
  open += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    open -= 1;
  };
};

export const busy = () => open > 0;

export const asked = () => busy() || performance.now() - acted < ACTED_WITHIN;

export const sinceActed = () => performance.now() - acted;

export const acting = () => performance.now() - acted < 300;
