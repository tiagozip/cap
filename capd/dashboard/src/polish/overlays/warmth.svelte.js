export const warmth = $state({ on: false });

let cool;

export const tooltipOpened = (open) => {
  clearTimeout(cool);
  if (open) {
    warmth.on = true;
    return;
  }
  cool = setTimeout(() => {
    warmth.on = false;
  }, 400);
};
