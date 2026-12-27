import { locale } from "../../lib/locale.js";
export const DAY = 86_400_000;

export const dayFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export const barHeight = (n, peak, full, least) =>
  n ? Math.max(least, Math.sqrt(n / peak) * full) : 2;
