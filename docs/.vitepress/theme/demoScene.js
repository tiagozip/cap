const GAP = 24;
const RING_DOTS = 50;
const RING_OFFSET = 22;
const KEEP = 1400;
const RIPPLE_MS = 1700;
const SCRIPT_STEPS = 14;
const SCRIPT_MS = 900;
const BLUE = "137, 180, 250";
const PINK = "243, 139, 168";

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const summarize = (points) => {
  if (points.length < 2) return null;
  const direct = distance(points[0], points.at(-1));
  if (direct < 40) return null;
  const walked = points.slice(1).reduce((sum, point, i) => sum + distance(points[i], point), 0);
  return { moves: points.length, detour: Math.max(0, Math.round((walked / direct - 1) * 100)) };
};

export const createScene = ({ stage, under, over, card, onScriptEnd }) => {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const back = under.getContext("2d");
  const front = over.getContext("2d");
  let width = 0;
  let height = 0;
  let box = { x: 0, y: 0, w: 0, h: 0 };
  let trail = [];
  let segment = [];
  let taps = [];
  let script = null;
  let pointer = null;
  let glow = 0;
  let shown = 0;
  let target = 0;
  let ripple = null;
  let frame = 0;
  let visible = true;

  const measure = () => {
    const outer = stage.getBoundingClientRect();
    const inner = card.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 2);
    if (outer.width !== width || outer.height !== height) {
      ({ width, height } = outer);
      for (const canvas of [under, over]) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        canvas.getContext("2d").setTransform(scale, 0, 0, scale, 0, 0);
      }
    }
    box = { x: inner.left - outer.left, y: inner.top - outer.top, w: inner.width, h: inner.height };
    wake();
  };

  const ringPoint = (at) => {
    const offset = Math.min(RING_OFFSET, box.x / 2);
    const x = box.x - offset;
    const y = box.y - offset;
    const w = box.w + offset * 2;
    const h = box.h + offset * 2;
    let along = (at * 2 * (w + h) + w / 2) % (2 * (w + h));
    if (along < w) return [x + along, y];
    along -= w;
    if (along < h) return [x + w, y + along];
    along -= h;
    if (along < w) return [x + w - along, y + h];
    return [x, y + h - (along - w)];
  };

  const drawGrid = (now) => {
    back.clearRect(0, 0, width, height);
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const reach = Math.hypot(width, height) / 2 + 120;
    const age = ripple === null ? 1 : (now - ripple) / RIPPLE_MS;
    const wave = age * reach;
    const strength = Math.max(0, 1 - age);
    const left = (width % GAP) / 2;
    const top = (height % GAP) / 2;
    for (let y = top; y < height; y += GAP)
      for (let x = left; x < width; x += GAP) {
        let px = x;
        let py = y;
        let light = 0;
        if (pointer && glow > 0) {
          const near = Math.max(0, 1 - Math.hypot(x - pointer.x, y - pointer.y) / 110) * glow;
          light = near * near;
          px -= (pointer.x - x) * near * 0.09;
          py -= (pointer.y - y) * near * 0.09;
        }
        if (strength > 0) {
          const from = Math.hypot(x - cx, y - cy) || 1;
          const crest = Math.exp(-(((from - wave) / 46) ** 2)) * strength;
          light = Math.max(light, crest);
          px += ((x - cx) / from) * crest * 16;
          py += ((y - cy) / from) * crest * 16;
        }
        back.fillStyle = light > 0.02 ? `rgba(${BLUE}, ${0.14 + light * 0.8})` : "rgba(205, 214, 244, 0.11)";
        back.beginPath();
        back.arc(px, py, 1 + light * 1.3, 0, 7);
        back.fill();
      }
    if (shown <= 0) return;
    const solved = (shown / 100) * RING_DOTS;
    for (let i = 0; i < RING_DOTS; i++) {
      const on = Math.min(1, Math.max(0, solved - i));
      const [x, y] = ringPoint(i / RING_DOTS);
      back.fillStyle = `rgba(${BLUE}, ${0.16 + on * 0.84})`;
      back.beginPath();
      back.arc(x, y, 1.6 + on * 1.4, 0, 7);
      back.fill();
    }
  };

  const drawTrail = () => {
    front.lineCap = "round";
    front.lineJoin = "round";
    for (let i = 2; i < trail.length; i++) {
      const [a, b, c] = [trail[i - 2], trail[i - 1], trail[i]];
      if (b.start || c.start) continue;
      const speed = distance(b, c) / Math.max(1, c.t - b.t);
      front.strokeStyle = `rgba(${BLUE}, ${0.18 + 0.6 * (i / trail.length)})`;
      front.lineWidth = Math.max(1.2, 4.6 - speed * 1.7);
      front.beginPath();
      front.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
      front.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2);
      front.stroke();
    }
  };

  const drawTaps = (list, color, now) => {
    for (const { x, y, t } of list) {
      const age = still.matches ? 1 : Math.min(1, (now - t) / 500);
      front.strokeStyle = `rgba(${color}, ${0.9 - age * 0.35})`;
      front.lineWidth = 1.5;
      front.beginPath();
      front.arc(x, y, 5 + 7 * (1 - (1 - age) ** 3), 0, 7);
      front.stroke();
    }
  };

  const drawScript = (now) => {
    if (!script) return;
    const at = still.matches ? 1 : Math.min(1, (now - script.t) / SCRIPT_MS);
    const step = Math.floor(at * SCRIPT_STEPS);
    const place = (i) => [
      script.from.x + ((script.to.x - script.from.x) * i) / SCRIPT_STEPS,
      script.from.y + ((script.to.y - script.from.y) * i) / SCRIPT_STEPS,
    ];
    const [x, y] = place(step);
    front.strokeStyle = `rgba(${PINK}, 0.75)`;
    front.lineWidth = 1.5;
    front.beginPath();
    front.moveTo(script.from.x, script.from.y);
    front.lineTo(x, y);
    front.stroke();
    front.fillStyle = `rgba(${PINK}, 1)`;
    for (let i = 0; i <= step; i++) {
      front.beginPath();
      front.arc(...place(i), 2.4, 0, 7);
      front.fill();
    }
    if (at < 1) return;
    if (!script.done) {
      script.done = now;
      onScriptEnd({ moves: SCRIPT_STEPS, detour: 0 });
    }
    drawTaps([{ x, y, t: script.done }], PINK, now);
  };

  const draw = (now) => {
    frame = 0;
    if (!visible) return;
    glow += ((pointer?.live ? 1 : 0) - glow) * 0.14;
    shown += (target - shown) * (still.matches ? 1 : 0.16);
    if (ripple !== null && now - ripple > RIPPLE_MS) ripple = null;
    drawGrid(now);
    front.clearRect(0, 0, width, height);
    drawTrail();
    drawTaps(taps, BLUE, now);
    drawScript(now);
    const moving =
      Math.abs((pointer?.live ? 1 : 0) - glow) > 0.01 ||
      Math.abs(target - shown) > 0.1 ||
      ripple !== null ||
      taps.some(({ t }) => now - t < 520) ||
      (script && (!script.done || now - script.done < 520));
    if (moving) wake();
  };

  function wake() {
    frame ||= requestAnimationFrame(draw);
  }

  const locate = (event) => {
    const outer = stage.getBoundingClientRect();
    return { x: event.clientX - outer.left, y: event.clientY - outer.top, t: event.timeStamp };
  };

  const move = (event) => {
    if (event.pointerType === "touch") return;
    const batch = event.getCoalescedEvents?.() ?? [];
    for (const each of batch.length ? batch : [event]) {
      const point = { ...locate(each), start: !pointer?.live };
      if (point.start) segment = [];
      pointer = { ...point, live: true };
      trail.push(point);
      segment.push(point);
    }
    if (trail.length > KEEP) trail = trail.slice(-KEEP);
    wake();
  };

  let clicked = null;
  const press = (event) => {
    if (event.target.closest?.("[data-untracked]")) return;
    const point = { ...locate(event), t: performance.now() };
    taps = [...taps.slice(-5), point];
    clicked = summarize(segment) ?? clicked;
    segment = [];
    wake();
  };

  const leave = () => {
    if (pointer) pointer.live = false;
    wake();
  };

  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerdown", press, true);
  stage.addEventListener("pointerleave", leave);
  const sizes = new ResizeObserver(measure);
  sizes.observe(stage);
  sizes.observe(card);
  const views = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
  });
  views.observe(stage);
  measure();

  return {
    path: () => clicked,
    progress: (value) => {
      target = value;
      wake();
    },
    burst: () => {
      target = 100;
      if (!still.matches) ripple = performance.now();
      wake();
    },
    runScript: (element) => {
      const outer = stage.getBoundingClientRect();
      const inner = element.getBoundingClientRect();
      const wide = width > 600;
      script = {
        t: performance.now(),
        done: 0,
        from: { x: wide ? 40 : 24, y: wide ? 64 : 24 },
        to: { x: inner.left - outer.left + Math.min(28, inner.width / 2), y: inner.top - outer.top + inner.height / 2 },
      };
      wake();
    },
    clear: () => {
      trail = [];
      segment = [];
      taps = [];
      script = null;
      clicked = null;
      target = 0;
      shown = 0;
      ripple = null;
      wake();
    },
    destroy: () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      views.disconnect();
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerdown", press, true);
      stage.removeEventListener("pointerleave", leave);
    },
  };
};
