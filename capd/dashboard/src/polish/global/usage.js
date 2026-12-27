import { plain } from "./match.js";

const KEY = "cap_palette_usage";
const HALF_LIFE = 14 * 86_400_000;
const MAX_IDS = 80;
const MAX_PICKS = 60;

const read = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return { used: saved?.used ?? {}, picks: saved?.picks ?? {} };
  } catch {
    return { used: {}, picks: {} };
  }
};

const worth = ({ n, at }) => n * 0.5 ** ((Date.now() - at) / HALF_LIFE);

export const recordUse = (id, query) => {
  const { used, picks } = read();
  used[id] = { n: (used[id] ? worth(used[id]) : 0) + 1, at: Date.now() };
  const q = plain(query.trim());
  if (q) {
    delete picks[q];
    picks[q] = id;
  }
  const keep = Object.entries(used)
    .sort((a, b) => worth(b[1]) - worth(a[1]))
    .slice(0, MAX_IDS);
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        used: Object.fromEntries(keep),
        picks: Object.fromEntries(Object.entries(picks).slice(-MAX_PICKS)),
      }),
    );
  } catch {}
};

export const readUsage = () => {
  const { used, picks } = read();
  return {
    booster(query) {
      const q = plain(query.trim());
      const learned = new Set(
        Object.entries(picks)
          .filter(([p]) => p !== q && p.startsWith(q))
          .map(([, id]) => id),
      );
      return (c) =>
        (used[c.id] ? Math.min(12, 5 * Math.log2(1 + worth(used[c.id]))) : 0) +
        (picks[q] === c.id ? 40 : learned.has(c.id) ? 10 : 0);
    },
  };
};
