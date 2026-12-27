const NAME = "cap_sidebar_width";

export const LIMITS = { min: 200, max: 360, usual: 240, fold: 140 };

export const clampWidth = (px) =>
  Math.round(
    Math.min(
      LIMITS.max,
      Math.max(LIMITS.min, innerWidth * 0.4),
      Math.max(LIMITS.min, px),
    ),
  );

const read = () => {
  const px = Number.parseFloat(localStorage.getItem(NAME));
  return Number.isFinite(px)
    ? Math.min(LIMITS.max, Math.max(LIMITS.min, Math.round(px)))
    : null;
};

export const sidebarWidth = $state({ px: read() });

export const widthStyle = () =>
  sidebarWidth.px
    ? `min(${sidebarWidth.px}px, max(${LIMITS.min}px, 40vw))`
    : "15rem";

export const saveWidth = (px) => {
  sidebarWidth.px = px;
  try {
    if (px === null) localStorage.removeItem(NAME);
    else localStorage.setItem(NAME, px);
  } catch {}
};
