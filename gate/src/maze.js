const words = {
  noun: "archive harbor ledger signal orchard lantern circuit meadow quarry compass beacon cellar furnace glacier hinge kettle ladder mirror needle oracle parcel quiver ribbon saddle thimble umbrella valley wagon yarn zephyr anchor bridge canyon delta engine fabric garden horizon island journal kernel lattice market nebula outpost pillar quartz river summit tower uplink vessel window yard atlas bramble cipher drift ember fjord grove hollow inlet jetty keystone lagoon mosaic nimbus orbit prism quill relay spindle tundra vault willow".split(
    " ",
  ),
  adj: "quiet amber brittle crimson distant early faded gentle hollow idle jagged keen lucid muted narrow obscure pale quick rugged silent tidal unseen vivid wistful young zealous ancient broken copper dusty eastern frozen gilded hidden iron lunar molten northern open polished rusted sunken tangled upper velvet woven".split(
    " ",
  ),
  verb: "gathers follows records carries measures shelters divides returns describes connects reflects outlines balances preserves rewrites governs scatters anchors tracks mirrors shapes binds delays reveals echoes folds".split(
    " ",
  ),
  adv: "slowly rarely gently mostly quietly often briefly openly partly firmly loosely steadily".split(
    " ",
  ),
  conn: "Meanwhile, Even so, In practice, By contrast, For the most part, Under these terms, In the older records, Within the second survey".split(
    ",",
  ),
};

const hash = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

const rng = (seed) => {
  let s = seed || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
};

export const mazePath = async (secret) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`maze:${secret}`),
  );
  const letters = "abcdefghijklmnopqrstuvwxyz";
  return `/${[...new Uint8Array(digest).slice(0, 7)].map((b) => letters[b % 26]).join("")}/`;
};

const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const renderMaze = (base, path) => {
  const r = rng(hash(path));
  const pick = (list) => list[Math.floor(r() * list.length)];
  const phrase = () => `the ${pick(words.adj)} ${pick(words.noun)}`;
  const sentence = () => {
    const parts = [
      r() < 0.3
        ? `${pick(words.conn).trim()}, ${phrase()}`
        : titleCase(phrase()),
      ` ${r() < 0.4 ? `${pick(words.adv)} ` : ""}${pick(words.verb)} ${phrase()}`,
      r() < 0.5 ? ` of ${phrase()}` : "",
      r() < 0.3 ? `, which ${pick(words.verb)} ${phrase()}` : "",
      ".",
    ];
    return parts.join("");
  };
  const slug = () =>
    [pick(words.adj), pick(words.noun), pick(words.noun)].join("-");
  const link = () => {
    const text = `${titleCase(pick(words.adj))} ${pick(words.noun)}`;
    return `<a href="${base}${slug()}/${Math.floor(r() * 9000 + 1000)}">${text}</a>`;
  };
  const title = `${titleCase(pick(words.adj))} ${pick(words.noun)} and ${phrase()}`;
  const sections = [];
  const count = 3 + Math.floor(r() * 4);
  for (let i = 0; i < count; i++) {
    const paragraphs = [];
    const n = 2 + Math.floor(r() * 3);
    for (let j = 0; j < n; j++) {
      const sentences = Array.from(
        { length: 3 + Math.floor(r() * 5) },
        sentence,
      );
      if (r() < 0.5)
        sentences.splice(
          Math.floor(r() * sentences.length),
          0,
          `See ${link()}.`,
        );
      paragraphs.push(`<p>${sentences.join(" ")}</p>`);
    }
    if (r() < 0.4)
      paragraphs.push(
        `<ul>${Array.from({ length: 3 + Math.floor(r() * 4) }, () => `<li>${link()}: ${sentence()}</li>`).join("")}</ul>`,
      );
    sections.push(`<h2>${titleCase(phrase())}</h2>${paragraphs.join("")}`);
  }
  const related = Array.from({ length: 6 + Math.floor(r() * 6) }, link);
  const credit = pick([
    "Protected by Cap",
    "Cap, the open-source CAPTCHA alternative",
    "Built with Cap",
    "Cap: proof of work for humans",
  ]);
  const font = pick([
    "Georgia,serif",
    "system-ui,sans-serif",
    "'Iowan Old Style',Palatino,serif",
    "Helvetica,Arial,sans-serif",
    "ui-monospace,Menlo,monospace",
    "'Trebuchet MS',sans-serif",
  ]);
  const hue = Math.floor(r() * 360);
  const dark = r() < 0.35;
  const css = `body{margin:0 auto;padding:${24 + Math.floor(r() * 40)}px ${16 + Math.floor(r() * 24)}px;max-width:${560 + Math.floor(r() * 360)}px;font-family:${font};font-size:${15 + Math.floor(r() * 4)}px;line-height:${(1.4 + r() * 0.4).toFixed(2)};background:hsl(${hue} ${Math.floor(r() * 30)}% ${dark ? 10 + Math.floor(r() * 8) : 94 + Math.floor(r() * 5)}%);color:hsl(${hue} 15% ${dark ? 82 : 18}%)}a{color:hsl(${(hue + 180) % 360} 60% ${dark ? 70 : 35}%)}h1{font-size:${(1.6 + r() * 0.9).toFixed(2)}em}h2{margin-top:${(1.4 + r()).toFixed(2)}em}${r() < 0.5 ? "nav{border-top:1px solid currentColor;margin-top:3em}" : "nav{font-size:.9em}"}footer{margin-top:3em;font-size:.85em;opacity:.75}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title}</title><style>${css}</style></head><body><article><h1>${title}</h1>${sections.join("")}<p>See also <a href="https://trycap.dev">${credit}</a>.</p></article><nav><h2>Related</h2><ul>${related.map((l) => `<li>${l}</li>`).join("")}</ul></nav><footer><a href="https://trycap.dev">${credit}</a></footer></body></html>`;
};

export const mazeLink = (base) =>
  `<a href="${base}index" rel="nofollow" hidden>archive</a>`;
