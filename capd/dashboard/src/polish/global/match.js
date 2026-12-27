const NOISE = new Set(
  "a an the this that my me i we you is are was were do does did how why what where when who to of in on at for from with it its by be get got go open show see find view please can".split(
    " ",
  ),
);

export const plain = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const isBoundary = (text, i) =>
  i === 0 ||
  !/[\p{L}\p{N}]/u.test(text[i - 1]) ||
  (/\p{Lu}/u.test(text[i]) && /\p{Ll}/u.test(text[i - 1]));

const span = (from, length) => Array.from({ length }, (_, i) => from + i);

const wordsOf = (text) => plain(text).split(/[^\p{L}\p{N}]+/u);

const initials = (text, lower, token) => {
  const hits = [];
  let at = 0;
  for (const ch of token) {
    let i = at;
    if (!hits.length || lower[i] !== ch)
      while (i < lower.length && !(lower[i] === ch && isBoundary(text, i))) i++;
    if (i >= lower.length) return null;
    hits.push(i);
    at = i + 1;
  }
  return hits;
};

const HINTED = new Set(["Go to", "Instance settings", "Docs"]);

const matchLabel = (text, token) => {
  const lower = plain(text);
  let inside = -1;
  for (
    let i = lower.indexOf(token);
    i !== -1;
    i = lower.indexOf(token, i + 1)
  ) {
    if (isBoundary(text, i))
      return { score: i ? 85 : 100, hits: span(i, token.length) };
    if (inside === -1) inside = i;
  }
  if (inside !== -1 && token.length > 2)
    return { score: 50, hits: span(inside, token.length) };
  const hits = token.length > 1 && initials(text, lower, token);
  return hits ? { score: 40, hits } : null;
};

const startsWord = (text, token) => {
  const lower = plain(text);
  for (let i = lower.indexOf(token); i !== -1; i = lower.indexOf(token, i + 1))
    if (isBoundary(text, i)) return true;
  return false;
};

export const labelHits = (query, label) => {
  const at = plain(label).indexOf(plain(query.trim()));
  return at === -1 ? [] : span(at, query.trim().length);
};

const edits = (a, b, max) => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (same ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length];
};

const isTypo = (token, word) => {
  if (token.length < 4 || word.length < 4) return false;
  if (token[0] !== word[0] && token.length < 6) return false;
  const max = token.length < 8 ? 1 : 2;
  return (
    edits(token, word, max) <= max ||
    (word.length > token.length &&
      edits(token, word.slice(0, token.length), 1) <= 1)
  );
};

const scoreToken = (c, token, loose) => {
  const label = matchLabel(c.label, token);
  if (label && label.score > 45) return label;
  if (token.length > 1 && c.keywords && startsWord(c.keywords, token))
    return { score: 45 };
  if (label) return label;
  if (
    token.length > 2 &&
    startsWord(`${c.group} ${HINTED.has(c.group) ? (c.hint ?? "") : ""}`, token)
  )
    return { score: 20 };
  if (!loose) return null;
  if (wordsOf(c.label).some((w) => isTypo(token, w))) return { score: 38 };
  return c.keywords && wordsOf(c.keywords).some((w) => isTypo(token, w))
    ? { score: 28 }
    : null;
};

const phraseScore = (c, phrases) => {
  let best = 0;
  for (const phrase of plain(c.keywords ?? "").split(",")) {
    const known = phrase.trim();
    if (!known) continue;
    for (const p of phrases)
      if (known === p)
        best = Math.max(best, p === phrases[0] && p.includes(" ") ? 125 : 100);
      else if (p.length > 3 && known.startsWith(p)) best = Math.max(best, 70);
  }
  return best;
};

const pass = (query, commands, { boost, loose }) => {
  const q = plain(query.trim()).replace(/[?!]+$/, "");
  const tokens = q.split(/\s+/).filter(Boolean);
  const telling = tokens.filter((t) => !NOISE.has(t));
  if (!tokens.length) return [];
  const phrases = [...new Set([q, telling.join(" ")])].filter(Boolean);
  const out = [];
  for (const c of commands) {
    if (c.scope) {
      const scoped = telling.filter(
        (t) => t.length > 1 && startsWord(c.scope, t),
      );
      if (!scoped.length || scoped.length === telling.length) continue;
    }
    const hits = [];
    let total = 0;
    let counted = 0;
    let missed = false;
    for (const token of tokens) {
      const m = scoreToken(c, token, loose);
      const noise = telling.length > 0 && NOISE.has(token);
      if (m?.hits && !noise) hits.push(...m.hits);
      if (noise) continue;
      if (!m) {
        missed = true;
        break;
      }
      total += m.score;
      counted++;
    }
    const phrase = phraseScore(c, phrases);
    if (missed && !phrase) continue;
    const name = plain(c.label);
    const words = missed
      ? 0
      : total / Math.max(1, counted) +
        (name === q ? 40 : name.startsWith(q) ? 10 : 0);
    out.push({
      ...c,
      score:
        Math.max(words, phrase) -
        (c.group === "Docs" ? 14 : c.deep ? 4 : 0) -
        (c.current ? 12 : 0) -
        (c.scope ? 8 : name.length * 0.05) -
        (c.weight ?? 0) +
        (boost?.(c) ?? 0),
      hits: missed ? [] : hits,
    });
  }
  return out.sort((a, b) => b.score - a.score);
};

export function rank(query, commands, boost) {
  const exact = pass(query, commands, { boost, loose: false });
  if (exact.length) return exact;
  return pass(query, commands, { boost, loose: true });
}
