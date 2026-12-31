import { compact } from "../../lib/format.js";

const DAY = 86_400_000;
const share = (n, all) => {
  const p = (n / all) * 100;
  return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
};

const counts = (x) => ({
  allowed: Math.max(0, (x.solved ?? 0) - (x.flagged ?? 0)),
  flagged: x.flagged ?? 0,
  blocked: x.blocked ?? 0,
  failed: x.failed ?? 0,
  limited: x.limited ?? 0,
});

const outcome = (n, all) => {
  if (all < 2) return "";
  const stopped = n.blocked + n.failed + n.limited;
  if (stopped === all) return ", all stopped";
  if (n.allowed === all) return ", all allowed";
  if (n.flagged === all) return ", all flagged";
  if (stopped / all >= 0.5) return `, ${share(stopped, all)} stopped`;
  return n.flagged / all >= 0.25
    ? `, ${share(n.flagged, all)} flagged`
    : `, ${share(n.allowed, all)} allowed`;
};

export const historyParts = (x) => {
  const n = counts(x);
  const all = Object.values(n).reduce((a, b) => a + b, 0);
  if (!all) return [];
  return [
    ["allowed", n.allowed, "var(--chart-plain)"],
    ["flagged", n.flagged, "var(--warning)"],
    ["blocked", n.blocked + n.limited, "var(--destructive)"],
    ["failed", n.failed, "var(--faint-foreground)"],
  ].map(([id, count, color]) => ({ id, share: (count / all) * 100, color }));
};

const plural = (n, one, many) => `${compact(n)} ${n === 1 ? one : many}`;

export const historyPair = (x, from, to) => {
  const n = counts(x);
  const all = Object.values(n).reduce((a, b) => a + b, 0);
  const days = Math.max(1, Math.round((to - from) / DAY));
  const most = outcome(n, all).slice(2);
  return [
    plural(
      all || x.total,
      all ? "attempt" : "event",
      all ? "attempts" : "events",
    ),
    days === 1 ? "in a day" : `in ${days} days`,
    most.charAt(0).toUpperCase() + most.slice(1),
  ];
};
