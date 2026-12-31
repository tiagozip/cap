const FREE = "https://tiles.openfreemap.org/styles/";
const VERSA = "https://tiles.versatiles.org/assets/styles/";
const at = (base, name, end = "") => `${base}${name}${end}`;

export const MAP_SOURCES = [
  {
    name: "OpenFreeMap",
    styles: [
      ["", "Match theme"],
      [at(FREE, "positron"), "Positron"],
      [at(FREE, "bright"), "Bright"],
      [at(FREE, "liberty"), "Liberty"],
      [at(FREE, "fiord"), "Fiord"],
      [at(FREE, "dark"), "Dark"],
    ],
  },
  {
    name: "VersaTiles",
    styles: [
      ["colorful", "Colorful"],
      ["muted", "Muted"],
      ["gray", "Gray"],
      ["colorful-dark", "Colorful dark"],
      ["gray-dark", "Gray dark"],
    ].map(([id, label]) => [at(VERSA, id, "/style.json"), label]),
  },
];

export const mapStyle = (url) => {
  for (const { name, styles } of MAP_SOURCES) {
    const hit = styles.find(([address]) => address === url);
    if (hit) return { source: name, style: hit[1] };
  }
  return null;
};

export const mapStyleName = (url) => {
  const known = mapStyle(url);
  if (!known) return url;
  return url ? `${known.source}, ${known.style}` : known.source;
};
