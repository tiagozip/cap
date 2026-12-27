export const percent = (n, total) => {
  const v = (n / total) * 100;
  if (v > 0 && v < 1) return "<1%";
  return `${Math.round(v)}%`;
};
