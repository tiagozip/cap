let loads = 0;
let era = 0;

export const memo = (fn) => {
  let at = -1;
  let value;
  return () => {
    if (loads) return fn();
    if (at !== era) {
      value = fn();
      at = era;
    }
    return value;
  };
};

export const loading = () => {
  const effects = [];
  loads++;
  return {
    run: (effect) => effects.push(effect),
    settle: async () => {
      for (const effect of effects)
        try {
          effect();
        } catch {}
      await new Promise((done) => {
        setImmediate(done);
      });
      loads--;
      era++;
    },
  };
};
