const FONTS = [
  "Aptos",
  "Arial Unicode MS",
  "Avenir",
  "Avenir Next",
  "Bahnschrift",
  "Calibri",
  "Cambria",
  "Candara",
  "Cantarell",
  "Cascadia Code",
  "Charter",
  "Consolas",
  "Constantia",
  "Corbel",
  "DejaVu Sans",
  "Droid Sans",
  "Ebrima",
  "Franklin Gothic Medium",
  "FreeSans",
  "Futura",
  "Gabriola",
  "Gadugi",
  "Galvji",
  "Gill Sans",
  "Helvetica Neue",
  "Hiragino Sans",
  "HoloLens MDL2 Assets",
  "Ink Free",
  "Javanese Text",
  "Kohinoor Devanagari",
  "Leelawadee UI",
  "Liberation Sans",
  "Lucida Console",
  "Lucida Grande",
  "Malgun Gothic",
  "Menlo",
  "Microsoft YaHei",
  "Minion Pro",
  "Monaco",
  "Myanmar Text",
  "Myriad Pro",
  "Nimbus Sans",
  "Nirmala UI",
  "Noto Color Emoji",
  "Noto Sans",
  "Optima",
  "PingFang SC",
  "Roboto",
  "Segoe Fluent Icons",
  "Segoe MDL2 Assets",
  "Segoe UI Emoji",
  "Segoe UI Variable Display",
  "Sitka Text",
  "STIX Two Text",
  "Ubuntu",
  "Yu Gothic",
];
const FALLBACKS = ["monospace", "sans-serif", "serif"];

export default ({ frame }) => {
  const doc = frame().document;
  const box = doc.createElement("div");
  box.style.cssText =
    "position:absolute;left:-9999px;top:0;visibility:hidden;font:normal normal 400 64px/normal serif;letter-spacing:normal;white-space:nowrap";
  const span = (family) => {
    const el = box.appendChild(doc.createElement("span"));
    el.style.fontFamily = family;
    el.textContent = "mmmmmmmmmmlli WwQq@#0O";
    return el;
  };
  const size = (el) => `${el.offsetWidth}x${el.offsetHeight}`;
  const base = FALLBACKS.map(span);
  const probes = FONTS.map((font) => [
    font,
    FALLBACKS.map((fallback) => span(`"${font}",${fallback}`)),
  ]);
  doc.body.appendChild(box);
  const baseSizes = base.map(size);
  const found = probes
    .filter(([, spans]) => spans.some((el, i) => size(el) !== baseSizes[i]))
    .map(([font]) => font);
  box.remove();
  return found;
};
