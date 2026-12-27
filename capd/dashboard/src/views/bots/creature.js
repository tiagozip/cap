import { botName } from "../../../../src/policy/bots.js";

const TINTS = {
  amber: "#f5a524",
  azure: "#4aa8ff",
  beige: "#cdb892",
  coral: "#ff7f6b",
  cobalt: "#4f74e8",
  copper: "#c97b4a",
  cream: "#d9cd9f",
  crimson: "#e0405e",
  denim: "#5b84b8",
  ebony: "#7a7488",
  emerald: "#2fae72",
  golden: "#e3b130",
  hazel: "#a5804f",
  indigo: "#7a6cf0",
  ivory: "#cfc9b4",
  jade: "#35b08f",
  lemon: "#dcc92e",
  lilac: "#b795e6",
  maroon: "#b0485c",
  mint: "#5fc9a0",
  navy: "#5570b5",
  olive: "#9aa53a",
  peach: "#f7a07c",
  pearl: "#b3b9c6",
  plum: "#a65fa8",
  ruby: "#e0486f",
  sage: "#86a97f",
  scarlet: "#f0503c",
  silver: "#98a2b0",
  teal: "#2ba6a6",
  violet: "#9a63ea",
  umber: "#a06a4a",
};

const W = 9;
const H = 8;

const spin = (seed) => {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const drawn = (rows) =>
  rows
    .flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");

const MOVES = ["hop", "shuffle", "duck", "stomp"];
const AROUND = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

export const creature = (id) => {
  const next = spin(Math.imul(Number.parseInt(id, 16) + 7, 0x9e3779b1));
  const half = Math.floor(W / 2);
  const rows = Array.from({ length: H }, () => Array(W).fill(false));
  const set = (y, x) => {
    rows[y][x] = true;
    rows[y][W - 1 - x] = true;
  };
  const wide = next() < 0.5 ? 0 : 1;
  for (let y = 2; y <= 5; y++)
    for (let x = y === 2 ? 1 + wide : wide; x <= half; x++) set(y, x);
  const horn = 1 + Math.floor(next() * 3);
  set(1, horn);
  if (next() < 0.6) set(0, Math.max(0, horn - (next() < 0.5 ? 1 : 0)));
  if (next() < 0.4) set(1, half);
  if (next() < 0.5) set(next() < 0.5 ? 3 : 4, 0);
  const legs = [0, 1, 2, 3, 4].filter(() => next() < 0.45);
  if (!legs.length) legs.push(1 + Math.floor(next() * 3));
  for (const x of legs) {
    set(6, x);
    if (next() < 0.55)
      set(7, Math.max(0, Math.min(half, x + (next() < 0.5 ? -1 : 0))));
  }
  const eye = 2 + Math.floor(next() * 2);
  const eyes = [
    [3, eye],
    [3, W - 1 - eye],
  ];
  if (next() < 0.45) {
    rows[5][half] = false;
    if (next() < 0.5) {
      rows[5][half - 1] = false;
      rows[5][half + 1] = false;
    }
  }
  const leg = (side) =>
    drawn(rows.map((row, y) => row.map((on, x) => on && y > 5 && side(x))));
  const open = eyes.map(([y, x]) => `${y},${x}`);
  return {
    rows: rows.map((row, y) =>
      row.map((on, x) => on && !open.includes(`${y},${x}`)),
    ),
    eyes,
    move: MOVES[Number.parseInt(id, 16) % MOVES.length],
    legs: [leg((x) => x <= half), leg((x) => x > half)],
    canLook: ([dx, dy]) =>
      eyes.every(([y, x]) =>
        AROUND.every(([ax, ay]) => rows[y + dy + ay]?.[x + dx + ax]),
      ),
    body: ([dx, dy]) =>
      drawn(
        rows.map((row, y) =>
          row.map(
            (on, x) =>
              on &&
              y < 6 &&
              !eyes.some(([ey, ex]) => ey + dy === y && ex + dx === x),
          ),
        ),
      ),
    width: W,
    height: H,
    tint: TINTS[botName(id).split(" ")[1]] ?? "#98a2b0",
  };
};
