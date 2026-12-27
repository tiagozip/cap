const heart =
  "M0 30C-14 18-30 6-30-9C-30-21-21-28-13-28C-7-28-2-25 0-20C2-25 7-28 13-28C21-28 30-21 30-9C30 6 14 18 0 30Z";
const loop =
  "M0 0C7-10 14-16 22-16C32-16 38-9 38 0C38 9 32 16 22 16C14 16 7 10 0 0C-7-10-14-16-22-16C-32-16-38-9-38 0C-38 9-32 16-22 16C-14 16-7 10 0 0Z";

const ring = (color, r = 24, width = 6) =>
  `<circle r="${r}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
const petals = (count, petal, middle, r = 1) =>
  `${Array.from({ length: count }, (_, i) => `<ellipse cy="${-10 * r}" rx="${(26 / count + 2) * r}" ry="${9 * r}" fill="${petal}" transform="rotate(${(360 / count) * i})"/>`).join("")}<circle r="${3.6 * r}" fill="${middle}"/>`;
const wheel = (r, width, colors) => {
  const step = (Math.PI * 2) / colors.length;
  const at = (a) =>
    `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
  return colors
    .map(
      (c, i) =>
        `<path d="M${at(i * step)}A${r} ${r} 0 0 1 ${at((i + 1.02) * step)}" fill="none" stroke="${c}" stroke-width="${width}"/>`,
    )
    .join("");
};
const bands = (colors, x, y, width, height) => {
  const each = height / colors.length;
  return colors
    .map(
      (c, i) =>
        `<rect x="${x}" y="${y + i * each}" width="${width}" height="${each + 0.3}" fill="${c}"/>`,
    )
    .join("");
};
const feather = (turn) =>
  `<g transform="rotate(${turn})"><path d="M0 0C-6 8-7 22 0 36C7 22 6 8 0 0Z" fill="#fff" stroke="#000" stroke-width="1"/><path d="M-5.2 22C-4.6 27-2.6 32 0 36C2.6 32 4.6 27 5.2 22Z" fill="#000"/><path d="M0 2V34" stroke="#000" stroke-width="1"/></g>`;

const RAINBOW = [
  "#e40303",
  "#ff8c00",
  "#ffed00",
  "#008026",
  "#24408e",
  "#732982",
];

const EMBLEMS = {
  intersex: ring("#7902aa", 26, 6.5),
  intergender: ring("#fff", 25, 7),
  infinity: `<path d="${loop}" fill="none" stroke="#333" stroke-width="7"/>`,
  polyamory: `<g fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="${heart}"/><path d="M-26 2C-14-12-6 14 4 14C16 14 16-4 4-4C-6-4-12 16-24 6"/></g>`,
  alpha: `<path d="M17-14C10 4 4 14-6 14C-14 14-18 8-18 0C-18-8-14-14-6-14C6-14 8 12 17 14" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/>`,
  carnation: petals(9, "#a9c95f", "#6c8b3c", 1.15),
  violet: petals(5, "#b175bc", "#ffe14d", 1.3),
  dahlia: petals(8, "#711f34", "#f2ec4f", 0.95),
  spirit: `<g transform="translate(-2 -16)">${feather(24)}${feather(-24)}<circle r="7" fill="#fff" stroke="#000"/></g>`,
  arches: `<g transform="translate(0 12)" fill="none" stroke="#fff" stroke-width="3"><path d="M-32 0A32 32 0 0 1 32 0"/><path d="M-26 0A26 26 0 0 1 26 0"/><path d="M-20 0A20 20 0 0 1 20 0"/><path d="M0-14L3.2-6.4L11.4-5.7L5.2-.3L7 7.7L0 3.5L-7 7.7L-5.2-.3L-11.4-5.7L-3.2-6.4Z" fill="#fff" stroke="none"/></g>`,
  wheels: `${wheel(30, 11, ["#af5daf", "#6f50f2", "#5f7fe0", "#6ddbec", "#7dd7bb", "#7ffb6f", "#b0ec61", "#fef75b", "#f7d055", "#eea752", "#e88156", "#e45d5c"])}${wheel(19.5, 10, ["#242424", "#494949", "#6e6e6f", "#939292", "#b6b6b7", "#dcdcdb", "#dcdcdb", "#b6b6b7", "#939292", "#6e6e6f", "#494949", "#000000"])}`,
};

const FLAGS = [
  [
    "rainbow",
    "Rainbow",
    "e40303 ff8c00 ffed00 008026 24408e 732982",
    "gay lgbt lgbtq pride",
  ],
  [
    "progress",
    "Progress pride",
    "e40303 ff8c00 ffed00 008026 24408e 732982",
    "intersex inclusive trans lgbtqia pride",
    "progress",
  ],
  [
    "abroromantic",
    "Abroromantic",
    "75ca91 b3e4c7 ffffff e695b5 d9446f",
    "abro",
    "heart",
  ],
  ["abrosexual", "Abrosexual", "75ca91 b3e4c7 ffffff e695b5 d9446f", "abro"],
  ["aceflux", "Aceflux", "c62253 c12678 c0269a a928ad 8c26ae", "ace asexual"],
  ["achillean", "Achillean", "a8c4e4 fafdee*2 a8c4e4", "mlm men", "carnation"],
  [
    "agender",
    "Agender",
    "000000 bcc4c7 ffffff b7f684 ffffff bcc4c7 000000",
    "genderless",
  ],
  [
    "ally",
    "Ally",
    "000000 ffffff 000000 ffffff 000000 ffffff",
    "straight supporter",
    "ally",
  ],
  [
    "ambiamorous",
    "Ambiamorous",
    "4848c8*2 3f4082 1e1e1e*3 7e4443 c14a4a*2",
    "poly monogamous",
    "alpha",
  ],
  [
    "androgyne",
    "Androgyne",
    "fe007f 9832ff 00b8e7",
    "androgynous nonbinary",
    "upright",
  ],
  ["androromantic", "Androromantic", "01ccff 603524 b799de", "men", "heart"],
  ["androsexual", "Androsexual", "01ccff 603524 b799de", "men"],
  [
    "aporagender",
    "Aporagender",
    "f47ecb e2bdf2 fff982 e2bdf2 7bbbde",
    "nonbinary",
  ],
  [
    "aroace",
    "Aroace",
    "e28c00 eccd00 ffffff 62aedc 203856",
    "aromantic asexual aro ace",
  ],
  ["aroflux", "Aroflux", "c5355d dc7873 efe7b6 b1d17e 5ca64c", "aro aromantic"],
  ["aromantic", "Aromantic", "3da542 a7d379 ffffff a9a9a9 000000", "aro"],
  ["asexual", "Asexual", "000000 a3a3a3 ffffff 800080", "ace"],
  ["aspec", "A-spec", "000000 6ca358", "aspec ace aro spectrum", "aspec"],
  [
    "bigender",
    "Bigender",
    "c479a2 eca6cb d5c7e8 ffffff d5c7e8 9ac7e8 6d82d1",
    "nonbinary",
  ],
  ["biromantic", "Biromantic", "d60270*2 9b4f96 0038a8*2", "bi", "gray-heart"],
  ["bisexual", "Bisexual", "d60270*2 9b4f96 0038a8*2", "bi"],
  [
    "ceteroromantic",
    "Ceteroromantic",
    "fdf980 159b46 ffffff e161e1 000000",
    "nonbinary skolioromantic",
    "heart",
  ],
  [
    "ceterosexual",
    "Ceterosexual",
    "fdf980 159b46 ffffff 000000",
    "nonbinary skoliosexual",
  ],
  [
    "demiboy",
    "Demiboy",
    "7f7f7f c4c4c4 9ad9eb ffffff 9ad9eb c4c4c4 7f7f7f",
    "demi demiguy",
  ],
  [
    "demifluid",
    "Demifluid",
    "7f7f7f c4c4c4 fbb1cb>fdf6a5>8fd6f0 ffffff fbb1cb>fdf6a5>8fd6f0 c4c4c4 7f7f7f",
    "demi genderfluid",
  ],
  [
    "demigender",
    "Demigender",
    "7f7f7f c4c4c4 fbff74 ffffff fbff74 c4c4c4 7f7f7f",
    "demi demienby",
  ],
  [
    "demigirl",
    "Demigirl",
    "7f7f7f c4c4c4 ffaec9 ffffff ffaec9 c4c4c4 7f7f7f",
    "demi",
  ],
  [
    "demiromantic",
    "Demiromantic",
    "ffffff*5 339933*2 d2d2d2*5",
    "demi aro",
    "hoist",
  ],
  [
    "demisexual",
    "Demisexual",
    "ffffff*5 810081*2 a4a4a4*5",
    "demi ace",
    "hoist",
  ],
  ["diamoric", "Diamoric", "b8eba4 ffffff b8eba4", "nonbinary", "dahlia"],
  [
    "egogender",
    "Egogender",
    "8200c1 5b00d1 027dd0 03cbfe fee404 03cbfe 027dd0 5b00d1 8200c1",
    "xenogender",
  ],
  ["frayromantic", "Frayromantic", "636363 bababa ffffff 94e7d2 226b90", "aro"],
  [
    "gay",
    "Gay men",
    "078d70 26ceaa 98e8c1 ffffff 7bade2 5049cc 3d1a78",
    "mlm vincian homosexual",
  ],
  [
    "gender-neutral",
    "Gender-neutral",
    "fff432 ffffff c0f88e 25b150",
    "nonbinary neutral",
  ],
  [
    "gender-questioning",
    "Gender questioning",
    "ff9bc2 ff5f9a f1bbe6 aefb94 e0e0e0 fff997 6be6ff 00baf0 00dbdd",
    "questioning unsure",
  ],
  ["genderfluid", "Genderfluid", "ff76a4 ffffff c011d7 000000 2f3cbe", "fluid"],
  [
    "genderflux",
    "Genderflux",
    "f47694 f2a3b9 cecece 7ce0f7 3ecdf9 fff48d",
    "flux",
  ],
  ["genderqueer", "Genderqueer", "b57edc ffffff 4a8123", "nonbinary"],
  [
    "graygender",
    "Graygender",
    "bebdbd*2 ffffff 002488*2 ffffff 515151*2",
    "greygender",
  ],
  [
    "graysexual",
    "Graysexual",
    "740194 aeb1aa ffffff aeb1aa 740194",
    "gray-asexual greysexual gray ace",
  ],
  ["gyneromantic", "Gyneromantic", "f5a9b8 8f3f2b 5baa49", "women", "heart"],
  ["gynesexual", "Gynesexual", "f5a9b8 8f3f2b 5baa49", "women"],
  [
    "hijra",
    "Hijra",
    "ffcae2*2 ffffff b30508 ffffff b6defb*2",
    "hijara south asia india",
  ],
  [
    "intergender",
    "Intergender",
    "8e0cc0 fcd700 8e0cc0",
    "intersex",
    "intergender",
  ],
  ["intersex", "Intersex", "ffd800", "", "intersex"],
  [
    "lesbian",
    "Lesbian",
    "d52d00 ef7627 ff9a56 ffffff d162a4 b55690 a30262",
    "wlw women homosexual",
  ],
  ["maverique", "Maverique", "fff344 ffffff f49622", "nonbinary"],
  ["mogai", "MOGAI", "ffffff", "marginalized orientations", "wheels"],
  [
    "multigender",
    "Multigender",
    "3f47cc 00a3e8 ff7f27 00a3e8 3f47cc",
    "nonbinary",
  ],
  ["multisexual", "Multisexual", "6952bc ffffff bdebfb d95b97", "mspec bi pan"],
  [
    "neurogender",
    "Neurogender",
    "dc2d49 c0d958 b1f2de 932d97",
    "neurodivergent autism",
    "infinity",
  ],
  ["neutrois", "Neutrois", "ffffff 2d9f00 000000", "neutral nonbinary"],
  [
    "nonbinary",
    "Nonbinary",
    "fcf434 ffffff 9c59d1 2c2c2c",
    "enby nb non-binary",
  ],
  [
    "omniromantic",
    "Omniromantic",
    "fe9ace ff53bf 200044 6760fe 8ea6ff",
    "omni",
    "heart",
  ],
  ["omnisexual", "Omnisexual", "fe9ace ff53bf 200044 6760fe 8ea6ff", "omni"],
  [
    "pangender",
    "Pangender",
    "fff798 feddcd ffebfb ffffff ffebfb feddcd fff798",
    "nonbinary",
  ],
  ["panromantic", "Panromantic", "ff218c ffd800 21b1ff", "pan", "heart"],
  ["pansexual", "Pansexual", "ff218c ffd800 21b1ff", "pan"],
  [
    "polyamorous",
    "Polyamorous",
    "93c73d 0a733b 4dbfed 28246c",
    "polyamory poly",
    "polyamory",
  ],
  [
    "polygender",
    "Polygender",
    "000000 939393 ed94c5 f5ed81 64bbe6",
    "nonbinary",
  ],
  ["polyromantic", "Polyromantic", "f714ba 01d66a 1594f6", "poly", "heart"],
  ["polysexual", "Polysexual", "f714ba 01d66a 1594f6", "poly"],
  [
    "pomosexual",
    "Pomosexual",
    "ffa7c9 ffc2de ffffff ebcbff ffffff ffc2de ffa7c9",
    "pomo",
  ],
  [
    "queer",
    "Queer",
    "000000 99d9ea 00a2e8 b5e61d ffffff ffc90e fd6666 ffaec9 000000",
    "",
  ],
  [
    "sapphic",
    "Sapphic",
    "fd8ba8 fbf2ff*2 fd8ba8",
    "wlw women lesbian",
    "violet",
  ],
  [
    "straight-queer",
    "Straight-queer",
    "4d8592 6ccb99 707e6d d8c686 b86962",
    "straight queer hetero",
  ],
  [
    "transfeminine",
    "Transfeminine",
    "73deff ffe1ed ffb5d6 fe8cbf ffb5d6 ffe1ed 73deff",
    "trans transfem mtf",
  ],
  ["transgender", "Transgender", "5bcefa f5a9b8 ffffff f5a9b8 5bcefa", "trans"],
  [
    "transmasculine",
    "Transmasculine",
    "ff8abd cdf5fe 9aebff 74dfff 9aebff cdf5fe ff8abd",
    "trans transmasc ftm",
  ],
  [
    "transneutral",
    "Transneutral",
    "fef9b8 fbf37c fefdca fbf37c fef9b8",
    "trans nonbinary",
  ],
  ["trigender", "Trigender", "ff95c5 9581ff 67d966 9581ff ff95c5", "nonbinary"],
  [
    "two-spirit",
    "Two-spirit",
    "e40303 ff8c00 ffed00 008026 24408e 732982",
    "2s indigenous native",
    "spirit",
  ],
  ["unlabeled", "Unlabeled", "e6f9e3 fdfdfb def0ff fae1c2", "unlabelled"],
  ["waria", "Waria", "ce1227 000000 fcafc5 fbc02d 613813 ffffff", "indonesia"],
  [
    "xenogender",
    "Xenogender",
    "ff6692 ff9a98 ffb883 fbffa8 85bcff 9d85ff a510ff",
    "xeno",
    "arches",
  ],
];

const known = new Map(FLAGS.map((flag) => [flag[0], flag]));

export const flags = FLAGS.map(([id, name, , words]) => ({ id, name, words }));
export const isFlag = (id) => known.has(id);
export const flagName = (id) => known.get(id)?.[1];

const stripesOf = (spec) =>
  spec.split(" ").map((part) => {
    const [color, weight = 1] = part.split("*");
    return { color, weight: Number(weight) };
  });

const paintStripes = (stripes, w, h) => {
  const whole = stripes.reduce((a, s) => a + s.weight, 0);
  let y = 0;
  let defs = "";
  const rects = stripes.map(({ color, weight }, i) => {
    const tall = (weight / whole) * h;
    const stops = color.split(">");
    if (stops.length > 1)
      defs += `<linearGradient id="f${i}">${stops.map((c, k) => `<stop offset="${k / (stops.length - 1)}" stop-color="#${c}"/>`).join("")}</linearGradient>`;
    const fill = stops.length > 1 ? `url(#f${i})` : `#${color}`;
    const rect = `<rect y="${y.toFixed(2)}" width="${w}" height="${(tall + (i < stripes.length - 1 ? 0.5 : 0)).toFixed(2)}" fill="${fill}"/>`;
    y += tall;
    return rect;
  });
  return `${defs && `<defs>${defs}</defs>`}${rects.join("")}`;
};

const upright = (stripes, w, h) =>
  stripes
    .map(
      ({ color }, i) =>
        `<rect x="${(i * w) / stripes.length}" width="${w / stripes.length + 0.5}" height="${h}" fill="#${color}"/>`,
    )
    .join("");

const chevrons = () =>
  [
    ["#000", 50],
    ["#613915", 40],
    ["#74d7ee", 30],
    ["#ffafc8", 20],
    ["#fff", 10],
    ["#ffd800", 0],
  ]
    .map(
      ([color, x]) =>
        `<path d="M0 0H${x}L${x + 50} 50L${x} 100H0Z" fill="${color}"/>`,
    )
    .join("") +
  '<circle cx="18" cy="50" r="10" fill="none" stroke="#66338b" stroke-width="3"/>';

const picture = (id, w) => {
  const [, , spec, , extra] = known.get(id);
  const stripes = stripesOf(spec);
  const h = 100;
  const middle = (body) => `<g transform="translate(${w / 2} 50)">${body}</g>`;
  if (!extra) return paintStripes(stripes, w, h);
  if (extra === "upright") return upright(stripes, w, h);
  if (extra === "progress") return paintStripes(stripes, w, h) + chevrons();
  if (extra === "hoist")
    return `${paintStripes(stripes, w, h)}<path d="M0 0L58 50L0 100Z"/>`;
  if (extra === "aspec")
    return `<path d="M0 0H${w / 2}V50H0Z" fill="#6e2279"/><path d="M${w / 2} 0H${w}V50H${w / 2}Z"/><path d="M0 50H${w / 2}V100H0Z" fill="#999a9a"/><path d="M${w / 2} 50H${w}V100H${w / 2}Z" fill="#6ca358"/>${middle('<path d="M0-28L7-7L28 0L7 7L0 28L-7 7L-28 0L-7-7Z" fill="#fff"/>')}`;
  if (extra === "ally")
    return `${paintStripes(stripes, w, h)}<clipPath id="a"><path d="M0-50L52 50H28L0-4L-28 50H-52Z"/></clipPath>${middle(`<g clip-path="url(#a)">${bands(RAINBOW, -52, -50, 104, 100)}</g>`)}`;
  if (extra === "gray-heart")
    return `${paintStripes(stripes, w, h)}${middle(`<path d="${heart}" fill="#ccc"/>`)}`;
  if (extra === "heart")
    return `${paintStripes(stripes, w, h)}<rect width="${w}" height="100" fill="#fff" fill-opacity=".5"/><clipPath id="h"><path transform="translate(${w / 2} 50)" d="${heart}"/></clipPath><g clip-path="url(#h)">${paintStripes(stripes, w, h)}</g>`;
  return paintStripes(stripes, w, h) + middle(EMBLEMS[extra]);
};

export const flagImage = (id, ratio = 1.5) => {
  const w = Math.round(ratio * 100);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 4}" height="400" viewBox="0 0 ${w} 100" preserveAspectRatio="none">${picture(id, w)}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

export const flagSide = (id) =>
  ["progress", "hoist"].includes(known.get(id)?.[4]) ? "left" : "center";

export const flagBackdrop = (id) =>
  known.get(id)[4] === "upright"
    ? `${flagImage(id)} 0 0 / 100% 100%`
    : `${flagImage(id, 4)} ${flagSide(id)} / cover`;

const hsl = (hex) => {
  const [r, g, b] = [0, 2, 4].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const c = max - min;
  const l = (max + min) / 2;
  if (!c) return { h: 0, s: 0, l, c };
  const h =
    max === r
      ? ((g - b) / c + 6) % 6
      : max === g
        ? (b - r) / c + 2
        : (r - g) / c + 4;
  return { h: h * 60, s: c / (1 - Math.abs(2 * l - 1)), l, c };
};

export const flagAccent = (id) => {
  const found = stripesOf(known.get(id)[2])
    .flatMap(({ color }) => color.split(">"))
    .map(hsl)
    .sort((a, b) => b.c - a.c);
  const calm = found.find((x) => x.c > 0.3 && x.h > 60 && x.h < 325);
  const { h, s } = calm ?? found[0];
  const at = (l) =>
    `hsl(${Math.round(h)} ${Math.round(Math.min(s, 0.75) * 100)}% ${l}%)`;
  return { light: at(h > 45 && h < 190 ? 33 : 46), dark: at(68) };
};
