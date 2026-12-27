const rateOf = (s) =>
  s.challenges ? ((s.flagged ?? 0) + (s.blocked ?? 0)) / s.challenges : 0;

const middle = (list) => {
  const sorted = list.filter((v) => v > 0).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

export function findSpikes(series, view = series) {
  const usual = middle(series.map(rateOf));
  const volume = middle(series.map((s) => s.challenges ?? 0));
  if (!usual || series.length < 12) return [];
  const bar = Math.max(usual * 2, usual + 0.1);
  const runs = [];
  view.forEach((s, i) => {
    const rate = rateOf(s);
    if (rate < bar || (s.challenges ?? 0) < volume * 0.3) return;
    const last = runs.at(-1);
    if (last && last.end === i - 1) {
      last.end = i;
      if (rate > last.rate) Object.assign(last, { at: i, rate });
    } else runs.push({ start: i, at: i, end: i, rate, usual });
  });
  return runs.sort((a, b) => b.rate - a.rate).slice(0, 3);
}

export const ceilingOf = (values) => {
  const seen = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (seen.length < 12) return null;
  const usual = seen[Math.floor(seen.length * 0.95)];
  return seen.at(-1) > usual * 4 ? usual * 2 : null;
};
