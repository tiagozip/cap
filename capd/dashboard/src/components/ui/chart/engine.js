export const PAD = 10;
const MORPH = 200;
const VISIBLE = 12;
const MAX_BAR = 40;

const curve = (x1, y1, x2, y2) => {
  const at = (t, a, b) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  const table = Float32Array.from({ length: 65 }, (_, i) => {
    const x = i / 64;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (at(mid, x1, x2) < x) lo = mid;
      else hi = mid;
    }
    return at((lo + hi) / 2, y1, y2);
  });
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const i = Math.floor(x * 64);
    return table[i] + (table[i + 1] - table[i]) * (x * 64 - i);
  };
};

const ease = curve(0.25, 0.6, 0.3, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const parse = (css) => {
  const c = css.match(/[\d.]+/g).map(Number);
  return [c[0], c[1], c[2], c[3] ?? 1];
};
const text = (c) =>
  `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${c[3]})`;

const mergeIds = (old, next) => {
  if (next.every((id) => old.includes(id))) return old;
  return [...next, ...old.filter((id) => !next.includes(id))];
};

const scalar = (v) => ({ v, goal: v });

export const createPlot = (canvas) => {
  const ctx = canvas.getContext("2d");
  let w = 0;
  let h = 0;
  let dpr = 1;
  let frame = 0;
  let last = 0;
  let clock = null;
  let ready = false;
  let tints = [];
  let picture = null;
  let cloth = null;
  let side = null;
  let bars = [];
  let domain = [0, 1];
  let scale = { from: 1, to: 1 };
  let paint = {};
  let grouped = false;
  let count = 0;
  let hover = null;
  let lit = null;
  let brushed = null;
  const dim = scalar(0);
  const line = scalar(0);
  const before = scalar(0);
  const brush = scalar(0);
  const left = scalar(0);
  const right = scalar(0);
  const all = () => [
    dim,
    line,
    before,
    brush,
    left,
    right,
    ...tints.map((t) => t.alpha),
  ];

  const still = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const progress = (now) => (clock ? ease((now - clock) / MORPH) : 1);

  const stateAt = (now) => {
    const e = progress(now);
    return {
      e,
      scale: lerp(scale.from, scale.to, e),
    };
  };

  const round = (v, crisp) => (crisp ? Math.round(v * dpr) / dpr : v);

  const hang = () => {
    if (!picture || !w) {
      cloth = null;
      return;
    }
    cloth ??= document.createElement("canvas");
    cloth.width = Math.round(w * dpr);
    cloth.height = Math.round(h * dpr);
    const to = cloth.getContext("2d");
    const wide = Math.round((picture.width * cloth.height) / picture.height);
    const x = side === "left" ? 0 : Math.round((cloth.width - wide) / 2);
    to.drawImage(picture, x, 0, wide, cloth.height);
    const past = x + wide;
    const last = picture.width - 2;
    if (x > 0)
      to.drawImage(picture, 1, 0, 1, picture.height, 0, 0, x, cloth.height);
    if (past < cloth.width)
      to.drawImage(
        picture,
        last,
        0,
        1,
        picture.height,
        past,
        0,
        cloth.width - past,
        cloth.height,
      );
  };

  const wave = (x, y, width, height, radius) => {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, [radius, radius, 0, 0]);
    ctx.clip();
    const from = Math.min(cloth.width - 1, Math.max(0, x * dpr));
    ctx.drawImage(
      cloth,
      from,
      0,
      Math.max(1, Math.min(cloth.width - from, width * dpr)),
      cloth.height,
      x,
      y,
      width,
      height,
    );
    if (width >= 4) {
      ctx.strokeStyle = paint.edge;
      ctx.lineWidth = 2 / dpr;
      ctx.stroke();
    }
    ctx.restore();
  };

  const block = (x, y, width, height, radius) => {
    if (radius < 0.5) {
      ctx.fillRect(x, y, width, height);
      return;
    }
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, [radius, radius, 0, 0]);
    ctx.fill();
  };

  const isLit = (i) =>
    brushed
      ? i >= brushed[0] && i <= brushed[1]
      : hover != null
        ? i === hover
        : lit
          ? i >= lit[0] && i <= lit[1]
          : true;

  const draw = (now) => {
    if (!w || !h || !ready) return;
    const e = progress(now);
    const crisp = !clock;
    const px = (t) => ((t - domain[0]) / (domain[1] - domain[0])) * w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, PAD * dpr);
    ctx.clearRect(0, -PAD, w, h + PAD * 2);

    if (hover != null && !brushed && line.v < 0.5) {
      const bar = bars.find((b) => b.i === hover);
      if (bar) {
        ctx.fillStyle = paint.wash;
        ctx.beginPath();
        ctx.roundRect(px(bar.a), 0, px(bar.b) - px(bar.a), h, 3);
        ctx.fill();
      }
    }

    const heights = new Float32Array(tints.length);
    const lines = line.v > 0.004;
    const paths = lines ? tints.map(() => []) : null;
    const steps = [];
    for (const bar of bars) {
      const x0 = px(bar.a);
      const x1 = px(bar.b);
      const slot = x1 - x0;
      let sum = 0;
      for (let j = 0; j < tints.length; j++) {
        heights[j] = Math.max(0, lerp(bar.from[j], bar.to[j], e)) * h;
        sum += heights[j];
      }
      if (paths)
        for (let j = 0; j < tints.length; j++)
          paths[j].push((x0 + x1) / 2, h - heights[j]);
      if (bar.pt != null)
        steps.push(
          x0,
          x1,
          h - Math.min(1, lerp(bar.pf ?? bar.pt, bar.pt, e)) * h,
        );

      const shade =
        (isLit(bar.i) ? 1 : 1 - 0.55 * dim.v) * (bar.live ? 0.5 : 1);
      const solid = 1 - line.v;
      if (solid < 0.004 || sum < 0.02) continue;
      const gap = slot < 4 ? slot * 0.25 : Math.min(4, Math.max(1, slot * 0.2));
      const wide = Math.min(MAX_BAR, slot - gap);
      const lx = round((x0 + x1 - wide) / 2, true);
      const rx = round((x0 + x1 + wide) / 2, true);
      const bw = Math.max(rx - lx, 1 / dpr);

      const tear = (from, to) => {
        ctx.fillStyle = paint.surface;
        ctx.beginPath();
        ctx.moveTo(from - 1, 9.5);
        ctx.lineTo(to + 1, 6.5);
        ctx.lineTo(to + 1, 9.5);
        ctx.lineTo(from - 1, 12.5);
        ctx.fill();
      };

      if (grouped) {
        const inner = bw >= 14 ? 2 : 1;
        const each = (bw - inner * (count - 1)) / count;
        let k = 0;
        for (let j = 0; j < tints.length; j++) {
          if (tints[j].gone) continue;
          const x = lx + k++ * (each + inner);
          if (heights[j] < 0.02) continue;
          const tall = Math.max(heights[j], Math.min(2, heights[j] * 8));
          ctx.globalAlpha = shade * tints[j].alpha.v * solid;
          ctx.fillStyle = tints[j].css;
          (tints[j].flagged && cloth ? wave : block)(
            x,
            h - tall,
            each,
            tall,
            Math.min(2, each / 2, tall),
          );
          if (bar.cut && tall > h + 1) tear(x, x + each);
        }
        ctx.globalAlpha = 1;
        continue;
      }

      const tall = Math.min(h, Math.max(sum, Math.min(2, sum * 8)));
      const grow = tall / sum;
      let topmost = -1;
      for (let j = 0; j < tints.length; j++) if (heights[j] > 0.02) topmost = j;
      const seam = bw >= 4 ? 1 : 0;
      let y = h;
      for (let j = 0; j <= topmost; j++) {
        const size = heights[j] * grow;
        if (size < 0.02) continue;
        const end = j === topmost ? h - tall : y - size;
        const a = round(y, crisp);
        const b = round(end, crisp);
        const cut =
          j < topmost && a - b > 3 ? seam * (tints[j].flagged ? 2 : 1) : 0;
        ctx.globalAlpha = shade * tints[j].alpha.v * solid;
        ctx.fillStyle = tints[j].css;
        const deep = Math.max(a - b - cut, 0.5);
        (tints[j].flagged && cloth ? wave : block)(
          lx,
          a - deep,
          bw,
          deep,
          j === topmost ? Math.min(2, bw / 2, deep) : 0,
        );
        y = end;
      }
      ctx.globalAlpha = 1;
      if (bar.cut && tall >= h - 1) tear(lx, rx);
      if (bar.mark) {
        ctx.globalAlpha = Math.min(1, e * 1.2);
        ctx.fillStyle = paint.mark;
        ctx.beginPath();
        ctx.arc((lx + rx) / 2, Math.max(3 - PAD, h - tall - 7), 2.5, 0, 7);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    if (steps.length && before.v > 0.004) {
      const path = new Path2D();
      for (let i = 0; i < steps.length; i += 3) {
        const joined = i && Math.abs(steps[i] - steps[i - 2]) < 0.5;
        path[joined ? "lineTo" : "moveTo"](steps[i], steps[i + 2]);
        path.lineTo(steps[i + 1], steps[i + 2]);
      }
      ctx.lineJoin = "round";
      ctx.globalAlpha = before.v;
      ctx.strokeStyle = paint.surface;
      ctx.lineWidth = 4;
      ctx.stroke(path);
      ctx.strokeStyle = paint.before;
      ctx.lineWidth = 1.5;
      ctx.stroke(path);
      ctx.globalAlpha = 1;
    }

    if (paths) {
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const at = hover == null ? null : bars.findIndex((b) => b.i === hover);
      if (at != null && at >= 0 && !brushed) {
        ctx.globalAlpha = line.v;
        ctx.fillStyle = paint.rule;
        ctx.fillRect(
          round((px(bars[at].a) + px(bars[at].b)) / 2 - 0.5, true),
          0,
          1,
          h,
        );
      }
      paths.forEach((points, j) => {
        ctx.globalAlpha =
          line.v * tints[j].alpha.v * (tints[j].gone ? 1 - e : 1);
        ctx.strokeStyle = tints[j].css;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < points.length; i += 2)
          ctx[i ? "lineTo" : "moveTo"](points[i], points[i + 1]);
        ctx.stroke();
        if (at == null || at < 0 || brushed || tints[j].gone) return;
        const bar = bars[at];
        const y = h - lerp(bar.from[j], bar.to[j], e) * h;
        ctx.beginPath();
        ctx.arc((px(bar.a) + px(bar.b)) / 2, y, 4, 0, 7);
        ctx.fillStyle = tints[j].css;
        ctx.fill();
        ctx.strokeStyle = paint.surface;
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }

    if (brush.v > 0.004) {
      const x0 = left.v * w;
      const x1 = right.v * w;
      ctx.globalAlpha = brush.v;
      ctx.fillStyle = paint.select;
      ctx.fillRect(x0, 0, x1 - x0, h);
      ctx.fillStyle = paint.handle;
      const mid = h / 2;
      for (const x of [Math.max(0.5, x0), Math.min(w - 0.5, x1)]) {
        ctx.fillRect(x - 0.5, 0, 1, h);
        const gx = Math.min(w - 4, Math.max(0, x - 2));
        ctx.beginPath();
        ctx.roundRect(gx, mid - 9, 4, 18, 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  };

  const finish = () => {
    clock = null;
    scale.from = scale.to;
    const keep = tints.map((t) => !t.gone);
    if (keep.some((k) => !k)) {
      tints = tints.filter((_, j) => keep[j]);
      for (const bar of bars) bar.to = bar.to.filter((_, j) => keep[j]);
    }
    for (const bar of bars) {
      bar.from = bar.to;
      bar.pf = bar.pt;
    }
    for (const t of tints) {
      t.from = t.to;
      t.css = text(t.to);
    }
  };

  const tick = (now) => {
    const dt = Math.min(64, Math.max(0, now - last) || 16);
    last = now;
    let busy = false;
    const k = still() ? 1 : 1 - Math.exp(-dt / 38);
    for (const s of all()) {
      s.v += (s.goal - s.v) * k;
      if (Math.abs(s.goal - s.v) < 0.003) s.v = s.goal;
      else busy = true;
    }
    if (clock) {
      if (now - clock >= MORPH) finish();
      else {
        busy = true;
        const e = progress(now);
        for (const t of tints)
          if (t.from !== t.to)
            t.css = text(t.from.map((v, i) => lerp(v, t.to[i], e)));
      }
    }
    draw(now);
    frame = busy ? requestAnimationFrame(tick) : 0;
  };

  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const heightsOf = (row, ids, order, s, pow, stacked) => {
    const out = new Float32Array(ids.length);
    const sum = stacked ? row.parts.reduce((a, v) => a + v, 0) : 0;
    const whole = sum ** pow * s;
    ids.forEach((id, j) => {
      const at = order.get(id);
      const v = at == null ? 0 : (row.parts[at] ?? 0);
      if (!v) return;
      out[j] = stacked ? (whole * v) / sum : v ** pow * s;
    });
    return out;
  };

  const set = (next, { animate = true } = {}) => {
    const now = performance.now();
    if (next.picture !== picture) {
      picture = next.picture;
      side = next.side;
      hang();
    }
    const moving = animate && !still() && w > 0;
    const old = stateAt(now);
    const ids = next.series.map((s) => s.id);
    const oldIds = tints.map((t) => t.id);
    const fresh = !ready || !bars.length;
    const shared = ids.some((id) => oldIds.includes(id));
    const union = fresh || !shared ? ids : mergeIds(oldIds, ids);
    const order = new Map(ids.map((id, i) => [id, i]));
    const where = union.map((id) => oldIds.indexOf(id));
    const s = next.max ** -next.pow;
    const stacked = next.mode !== "group" && next.mode !== "line";

    const past = bars.map((bar) => ({
      ...bar,
      now: bar.from.map((v, j) => lerp(v, bar.to[j], old.e)),
      was: bar.pt == null ? null : lerp(bar.pf ?? bar.pt, bar.pt, old.e),
    }));
    const loudest = oldIds
      .map((_, j) => past.reduce((a, b) => a + b.now[j], 0))
      .reduce((best, v, j, list) => (v > list[best] ? j : best), 0);

    const change = s / old.scale;

    const compared = next.rows.some((r) => r.before != null);
    let seek = 0;
    const find = (t) => {
      while (seek < past.length && past[seek].b <= t) seek++;
      return past[seek]?.a <= t ? past[seek] : null;
    };

    const built = next.rows.map((row, i) => {
      const goal = heightsOf(row, union, order, s, next.pow, stacked);
      const mid = (row.from + row.to) / 2;
      const twin = fresh ? null : find(mid);
      let start = goal;
      if (twin && shared) start = where.map((j) => (j < 0 ? 0 : twin.now[j]));
      else if (twin) {
        const total = twin.now.reduce((a, v) => a + v, 0);
        const sum = goal.reduce((a, v) => a + v, 0);
        start = goal.map((v, j) => (sum ? (total * v) / sum : j ? 0 : total));
      }
      const pt =
        row.before != null
          ? row.before ** next.pow * s
          : compared || twin?.was == null
            ? null
            : twin.was * change;
      return {
        i,
        a: row.from,
        b: row.to,
        from: moving ? Float32Array.from(start) : goal,
        to: goal,
        pf: moving && twin?.was != null && before.v > 0.1 ? twin.was : pt,
        pt,
        live: row.live,
        mark: row.mark,
        cut: row.cut,
      };
    });

    const held = tints;
    tints = union.map((id, j) => {
      const at = order.get(id);
      const prior = held[where[j]];
      const color = at == null ? prior.to : parse(next.series[at].color);
      const start = !moving
        ? color
        : ((prior?.from !== prior?.to && prior
            ? parse(prior.css)
            : prior?.to) ??
          (!shared && held[loudest] ? parse(held[loudest].css) : color));
      return {
        id,
        gone: at == null,
        flagged: at == null ? prior.flagged : next.series[at].flagged,
        from: start,
        to: color,
        css: text(start),
        alpha: prior?.alpha ?? scalar(1),
      };
    });
    bars = built;
    grouped = next.mode === "group";
    count = Math.max(1, ids.length);
    domain = next.domain;
    scale = { from: fresh || !moving ? s : old.scale, to: s };
    line.goal = next.mode === "line" ? 1 : 0;
    before.goal = compared ? 1 : 0;
    if (fresh || !moving) {
      line.v = line.goal;
      before.v = before.goal;
    }
    ready = true;
    const far = built.some((bar) =>
      bar.to.some((v, j) => Math.abs(v - bar.from[j]) * h >= VISIBLE),
    );
    clock = moving && !fresh && far ? now : null;
    if (!clock) finish();
    draw(now);
    if (clock || all().some((v) => v.v !== v.goal)) wake();
  };

  return {
    set,
    moving: () => !!clock,
    size(width, height) {
      w = width;
      h = height;
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round((h + PAD * 2) * dpr);
      hang();
      draw(performance.now());
    },
    paints(next) {
      paint = next;
    },
    point(next) {
      hover = next.hover;
      lit = next.lit;
      const range = next.brush;
      dim.goal = hover != null || lit || range ? 1 : 0;
      for (const t of tints)
        t.alpha.goal = next.focus == null || next.focus === t.id ? 1 : 0.16;
      const n = Math.max(1, next.count);
      const shown = range ?? next.keep;
      brushed = range;
      if (shown) {
        left.goal = shown[0] / n;
        right.goal = (shown[1] + 1) / n;
        if (brush.v < 0.05) {
          left.v = left.goal;
          right.v = right.goal;
          brush.v = 1;
        }
      }
      brush.goal = shown ? 1 : 0;
      wake();
    },
    dispose() {
      cancelAnimationFrame(frame);
    },
  };
};
