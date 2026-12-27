const MAX_BAR = 40;
const PAD = 10;

export const stillBars = ({ rows, max, width, height, dpr }) => {
  const count = rows[0]?.parts.length ?? 0;
  const blocks = Array.from({ length: count }, () => ({
    solid: "",
    live: "",
    bars: [],
  }));
  const marks = [];
  const start = rows[0]?.from;
  const span = rows.length ? rows.at(-1).to - start : 1;
  const round = (v) => Math.round(v * dpr) / dpr;
  const at = (t) => ((t - start) / span) * width;
  for (const row of rows) {
    const x0 = at(row.from);
    const x1 = at(row.to);
    const slot = x1 - x0;
    const heights = row.parts.map((v) => (v / max) * height);
    const sum = heights.reduce((a, v) => a + v, 0);
    if (sum < 0.02) continue;
    const gap = slot < 4 ? slot * 0.25 : Math.min(4, Math.max(1, slot * 0.2));
    const wide = Math.min(MAX_BAR, slot - gap);
    const lx = round((x0 + x1 - wide) / 2);
    const rx = round((x0 + x1 + wide) / 2);
    const bw = Math.max(rx - lx, 1 / dpr);
    const tall = Math.min(height, Math.max(sum, Math.min(2, sum * 8)));
    const grow = tall / sum;
    const topmost = heights.findLastIndex((v) => v > 0.02);
    const seam = bw >= 4 ? 1 : 0;
    let y = height;
    for (let j = 0; j <= topmost; j++) {
      const size = heights[j] * grow;
      if (size < 0.02) continue;
      const end = j === topmost ? height - tall : y - size;
      const a = round(y);
      const b = round(end);
      const deep = Math.max(a - b - (j < topmost && a - b > 3 ? seam : 0), 0.5);
      const r = j === topmost ? Math.min(2, bw / 2, deep) : 0;
      blocks[j].bars.push([lx, a - deep, bw, deep, row.live]);
      blocks[j][row.live ? "live" : "solid"] += r
        ? `M${lx} ${a}v${r - deep}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${deep - r}z`
        : `M${lx} ${a}v${-deep}h${bw}v${deep}z`;
      y = end;
    }
    if (row.mark)
      marks.push({
        x: (lx + rx) / 2,
        y: Math.max(3 - PAD, height - tall - 7),
      });
  }
  return { blocks, marks };
};
