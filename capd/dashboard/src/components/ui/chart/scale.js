import { locale } from "../../../lib/locale.js";

const MINUTE = 60_000;
const HOUR = 3_600_000;
export const DAY = 86_400_000;

export const niceScale = (peak, most = 6) => {
  if (!(peak > 0)) return { max: 4, ticks: [0, 1, 2, 3, 4] };
  const top = peak * 1.04;
  const mag = 10 ** Math.floor(Math.log10(top / most));
  const [step, count] = [1, 2, 2.5, 5, 10, 20, 25, 50]
    .map((m) => Math.max(1, m * mag))
    .filter(Number.isInteger)
    .map((st) => [st, Math.max(2, Math.ceil(top / st))])
    .filter(([, n]) => n <= most)
    .reduce((best, c) => (c[0] * c[1] < best[0] * best[1] ? c : best));
  return {
    max: step * count,
    ticks: Array.from({ length: count + 1 }, (_, i) => i * step),
  };
};

const SPANS = [
  ...[1, 2, 5, 10, 15, 30].map((m) => m * MINUTE),
  ...[1, 2, 3, 4, 6, 8, 12].map((h) => h * HOUR),
  ...[1, 2, 3, 7, 14, 28, 56, 91, 182, 364].map((d) => d * DAY),
];

export const strideFor = (count, bucket, width, room) => {
  if (!width || !count) return 1;
  const slots = Math.max(
    1,
    Math.floor(width / (room ?? (width < 480 ? 7 : 5))),
  );
  const need = Math.ceil(count / slots);
  if (need <= 1) return 1;
  const span = SPANS.find((s) => s >= need * bucket && s % bucket === 0);
  return span ? span / bucket : need;
};

export const groupRows = (rows, bucket, stride, merge) => {
  if (stride <= 1) return rows.map((r) => ({ ...r, end: r.b + bucket }));
  const out = [];
  for (let i = 0; i < rows.length; i += stride) {
    const part = rows.slice(i, i + stride);
    out.push({ ...merge(part), b: part[0].b, end: part.at(-1).b + bucket });
  }
  return out;
};

export const sumRows = (part) => {
  const out = {};
  for (const r of part)
    for (const [k, v] of Object.entries(r))
      if (typeof v === "number") out[k] = (out[k] ?? 0) + v;
  return out;
};

const minuteFmt = new Intl.DateTimeFormat(locale, {
  hour: "numeric",
  minute: "2-digit",
});
const hourFmt = new Intl.DateTimeFormat(locale, { hour: "numeric" });
const dayFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
});
const utcDayFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const longFmt = new Intl.DateTimeFormat(locale, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const utcLongDayFmt = new Intl.DateTimeFormat(locale, {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export const spanLabel = (from, end, bucket) => {
  if (bucket >= DAY)
    return end - from > DAY
      ? `${utcLongDayFmt.format(from)} to ${utcLongDayFmt.format(end - DAY)}, UTC`
      : `${utcLongDayFmt.format(from)}, UTC`;
  const same = new Date(from).toDateString() === new Date(end).toDateString();
  return `${longFmt.format(from)} to ${(same || end - from <= 12 * HOUR ? minuteFmt : longFmt).format(end)}`;
};

export const shortSpan = (from, end, bucket) => {
  if (bucket >= DAY)
    return `${utcDayFmt.format(from)} to ${utcDayFmt.format(end - DAY)}`;
  const at = (t) => `${dayFmt.format(t)}, ${hourFmt.format(t)}`;
  return `${at(from)} to ${at(end)}`;
};

const STEPS = [
  ...[1, 5, 10, 15, 30].map((m) => m * MINUTE),
  ...[1, 2, 3, 4, 6, 12].map((h) => h * HOUR),
  ...[1, 2, 7, 14, 28, 56, 91, 182, 364].map((d) => d * DAY),
];

export const timeTicks = (rows, bucket, width) => {
  if (!rows.length) return [];
  const most = Math.max(2, Math.min(9, Math.floor((width || 800) / 64)));
  const span = rows[0].end - rows[0].b;
  if (bucket > DAY || span > DAY) {
    const every = Math.ceil(rows.length / most);
    return rows
      .filter((_, i) => i % every === Math.floor((every - 1) / 2))
      .map((r) => ({
        key: r.b,
        at: r.b + span / 2,
        label: utcDayFmt.format(r.b),
      }));
  }
  const start = rows[0].b;
  const total = rows.length * span;
  const daily = bucket >= DAY;
  const step =
    STEPS.find((s) => s >= bucket && total / s <= most) ?? STEPS.at(-1);
  const wall = (t) =>
    daily ? t : t - new Date(t).getTimezoneOffset() * MINUTE;
  const phase = step % (7 * DAY) === 0 ? 4 * DAY : 0;
  const out = [];
  let t = start;
  while (t < start + total && out.length < 16) {
    const off = (((wall(t) - phase) % step) + step) % step;
    if (off) {
      t += step - off;
      if ((((wall(t) - phase) % step) + step) % step > step / 2) t += HOUR;
      if (t >= start + total) break;
    }
    const d = new Date(t);
    const midnight = !d.getHours() && !d.getMinutes();
    out.push({
      key: t,
      at: daily ? t + span / 2 : t,
      label: daily
        ? utcDayFmt.format(t)
        : (step >= DAY || midnight
            ? dayFmt
            : step >= HOUR
              ? hourFmt
              : minuteFmt
          ).format(t),
    });
    t += step;
  }
  return out;
};
