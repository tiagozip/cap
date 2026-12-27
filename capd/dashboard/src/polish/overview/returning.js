let backAt = Number.NEGATIVE_INFINITY;

window.addEventListener("popstate", () => {
  backAt = performance.now();
});

export const cameBack = () => performance.now() - backAt < 3000;

export const kept = new Map();

const ROWS = 9;

const savedRows = (siteKey) => {
  try {
    return JSON.parse(localStorage.getItem(`cap_overview_rows:${siteKey}`));
  } catch {
    return null;
  }
};

export const rowsBefore = (siteKey, place) =>
  savedRows(siteKey)?.[place] ?? ROWS;

export const noteRows = (siteKey, place, count) => {
  const saved = savedRows(siteKey);
  if ((saved?.[place] ?? ROWS) === count) return;
  try {
    localStorage.setItem(
      `cap_overview_rows:${siteKey}`,
      JSON.stringify({ ...saved, [place]: count }),
    );
  } catch {}
};
