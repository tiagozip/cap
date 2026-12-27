const DAYS = 14;
const MIN_DAYS = 7;
const MIN_EXPECTED = 20;
const MIN_DAILY = 50;

export const HISTORY_HOURS = (DAYS + 1) * 24;

const median = (list) => {
  const sorted = list.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return Math.round(
    sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
  );
};

const earlier = (hourly, first, start, length) => {
  const sums = [];
  for (let day = 1; day <= DAYS; day++) {
    const from = start - day * 24;
    if (from < first) break;
    let sum = 0;
    for (let i = from; i < from + length; i++) sum += hourly[i];
    sums.push(sum);
  }
  return sums;
};

const steady = (sums) =>
  sums.every((n, i) => n > 0 || (i + 1) % 7) &&
  sums.filter((n) => !n).length < 2;

export function siteStatus({ solves, history, lastHour }) {
  const first = history.findIndex((n) => n > 0);
  if (first < 0) return null;
  const last = lastHour ?? history.findLastIndex((n) => n > 0);
  const hours = HISTORY_HOURS - last - 1;
  if (hours > 0) {
    const sums = earlier(history, first, last + 1, Math.min(hours, 24));
    if (sums.length >= MIN_DAYS && steady(sums)) {
      const usual = median(sums);
      if (usual >= MIN_EXPECTED) return { kind: "quiet", hours, usual };
    }
  }
  const days = earlier(history, first, HISTORY_HOURS, 24);
  if (days.length < MIN_DAYS) return null;
  const usual = median(days);
  return usual >= MIN_DAILY && solves <= usual / 2 && solves < Math.min(...days)
    ? { kind: "down", usual }
    : null;
}
