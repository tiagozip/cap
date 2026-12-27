const MARKS = { "✅": "yes", "🟨": "partly", "❌": "no" };
const MARK_PATTERN = /(✅|🟨|❌)/u;
const MARK_ONLY = /^(✅|🟨|❌)$/u;
const MARK_PATHS = {
  yes: "M4 8.4 6.9 11.2 12.2 5.2",
  partly: "M4 8.9c1.3-1.7 2.7-1.7 4 -.6s2.7 1.1 4 -.6",
  no: "M4.8 4.8l6.4 6.4M11.2 4.8l-6.4 6.4",
};

const SHORT_CODE = 28;
const BREAK_AFTER = /(?<=[_\-./:,=(]|[a-z](?=[A-Z]))(?=[\w<{])/;

const length = ({ children }) => children.reduce((sum, { content }) => sum + content.length, 0);
const plain = ({ children }) => children.map(({ content }) => content).join("").trim();

const KEY_JOIN = /^[\s,，、/]*$/u;

const ERROR_CODE = /^[a-z]+(_[a-z]+)+$/;

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");

const keyCodes = ({ children }) =>
  children[0]?.type === "code_inline" && children.every(({ type, content }) => type === "code_inline" || KEY_JOIN.test(content))
    ? children.filter(({ type }) => type === "code_inline")
    : [];

const readTable = (tokens, start) => {
  const rows = [];
  let i = start;
  for (; tokens[i].type !== "table_close"; i++) {
    const token = tokens[i];
    if (token.type === "tr_open") rows.push({ open: token, cells: [] });
    if (token.type === "th_open" || token.type === "td_open") rows.at(-1).cells.push({ open: token, inline: tokens[i + 1] });
  }
  return { rows, end: i };
};

const classify = (head, body) => {
  const columns = head.cells.length;
  const values = body.flatMap(({ cells }) => cells.slice(1));
  const marked = values.filter(({ inline }) => MARK_ONLY.test(plain(inline))).length;
  if (columns > 4 && marked > values.length * 0.6) return { kind: "matrix" };

  const longest = head.cells.map((_, column) => Math.max(0, ...body.map(({ cells }) => length(cells[column].inline))));
  const total = longest.reduce((sum, size) => sum + size, 0);
  const rest = longest.slice(1);
  const main = rest.indexOf(Math.max(...rest)) + 1;
  const extras = longest.filter((_, column) => column && column !== main);
  const side = total - longest[main];
  const average = (column) => body.reduce((sum, { cells }) => sum + length(cells[column].inline), 0) / body.length;
  const definitions =
    columns === 2
      ? longest[1] >= 40
      : columns < 5 && longest[main] >= 50 && average(main) > 30 && side > 28 && Math.max(...extras) <= 36;
  if (definitions) {
    const label = Math.max(0, ...head.cells.slice(1).map((cell, i) => (i + 1 === main ? 0 : length(cell.inline) + 1)));
    const size = Math.max(longest[0], ...extras.map((extra) => extra + label)) * 0.5 + 0.7;
    return { kind: "defs", main, extras: extras.length, key: `${Math.min(15.5, Math.max(6, size)).toFixed(1)}rem` };
  }
  if (columns > 4 && total > 60) return { kind: "wide" };
  if (total <= 45) return { kind: "plain" };
  const long = rest.flatMap((_, i) => (average(i + 1) > 34 ? i + 1 : []));
  return { kind: "stack", long, main: long.length === 1 ? long[0] : -1 };
};

export const articleMarkdown = (md, { labelsFor }) => {
  const { escapeHtml } = md.utils;
  const mark = (kind, label) =>
    `<span class="mark mark-${kind}" role="img" aria-label="${escapeHtml(label)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${MARK_PATHS[kind]}"/></svg></span>`;

  md.core.ruler.push("article_tables", (state) => {
    if (state.env.search) return;
    const { tokens } = state;
    const labels = labelsFor(state.env.relativePath ?? "");
    let heading = "";
    let tabs = 0;
    const listsErrors = /(^|\/)error-codes\.md$/.test(state.env.relativePath ?? "");
    const taken = new Set(tokens.filter(({ type }) => type === "heading_open").map((token) => token.attrGet("id")));
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type === "heading_open") heading = plain(tokens[i + 1]);
      if (tokens[i].type === "html_block") tabs += (tokens[i].content.match(/<Tabs\b/g)?.length ?? 0) - (tokens[i].content.match(/<\/Tabs>/g)?.length ?? 0);
      if (tokens[i].type !== "table_open") continue;
      const { rows, end } = readTable(tokens, i);
      const [head, ...body] = rows;
      const layout = classify(head, body);
      const names = head.cells.map(({ inline }) => plain(inline));
      const used = new Set();

      head.open.attrSet("role", "row");
      head.cells.forEach(({ open }, column) => {
        open.attrSet("role", "columnheader");
        if (names[column] === "Cap") open.attrJoin("class", "is-cap");
        if (layout.kind === "defs" && column && column !== layout.main) open.attrJoin("class", "extra");
      });
      for (const { open: row, cells } of body) {
        row.attrSet("role", "row");
        if (!tabs && layout.kind !== "matrix") {
          const extra = listsErrors ? cells.slice(1).flatMap(({ inline }) => (ERROR_CODE.test(plain(inline)) ? keyCodes(inline) : [])) : [];
          const fresh = [...keyCodes(cells[0].inline), ...extra].filter(({ content }) => {
            const id = slug(content);
            if (!id || taken.has(id)) return false;
            taken.add(id);
            return true;
          });
          fresh.forEach((code, n) => (n ? code : row).attrSet("id", slug(code.content)));
        }
        if (plain(cells[0].inline) === "Cap") row.attrJoin("class", "is-cap");
        cells.forEach(({ open, inline }, column) => {
          open.attrSet("role", column ? "cell" : "rowheader");
          if (names[column] === "Cap") open.attrJoin("class", "is-cap");
          if (layout.kind === "defs") open.attrJoin("class", column === 0 ? "key" : column === layout.main ? "main" : "extra");
          if (layout.kind === "stack" && column && (column === layout.main || !layout.long.includes(column)))
            open.attrJoin("class", column === layout.main ? "main" : "extra");
          if (column && names[column] && names.length > 2) open.attrSet("data-label", names[column]);
          inline.children = inline.children.flatMap((child) => {
            if (child.type !== "text" || !MARK_PATTERN.test(child.content)) return child;
            return child.content
              .split(MARK_PATTERN)
              .filter(Boolean)
              .map((content) => {
                const kind = MARKS[content];
                if (kind) used.add(kind);
                return Object.assign(new state.Token(kind ? "html_inline" : "text", "", 0), {
                  content: kind ? mark(kind, labels[kind]) : content,
                });
              });
          });
        });
      }

      const legend = [...used].sort((a, b) => Object.values(MARKS).indexOf(a) - Object.values(MARKS).indexOf(b));
      tokens[i].meta = { ...layout, heading, legend: layout.kind === "matrix" ? legend : [] };
      tokens[end].meta = { legend: tokens[i].meta.legend.map((kind) => `<span>${mark(kind, "").replace('role="img" aria-label=""', 'aria-hidden="true"')}${escapeHtml(labels[kind])}</span>`).join("") };
      i = end;
    }
  });

  md.renderer.rules.table_open = (tokens, i, options, env) => {
    if (env.search || !tokens[i].meta) return "<table>\n";
    const { kind, heading, key, extras } = tokens[i].meta;
    const scrolls = kind === "matrix" || kind === "wide" || kind === "plain";
    const region = scrolls ? ` tabindex="0" role="region" aria-label="${escapeHtml(heading)}"` : "";
    const style = kind === "defs" ? ` style="--key:${key};--extras:${extras}"` : "";
    return `<div class="tbl tbl-${kind}"${style}><div class="tbl-scroll"${region}><table role="table">\n`;
  };
  md.renderer.rules.table_close = (tokens, i, options, env) => {
    if (env.search || !tokens[i].meta) return "</table>\n";
    const { legend } = tokens[i].meta;
    return `</table></div>${legend ? `<div class="tbl-legend">${legend}</div>` : ""}</div>\n`;
  };
  md.renderer.rules.thead_open = () => '<thead role="rowgroup">\n';
  md.renderer.rules.tbody_open = () => '<tbody role="rowgroup">\n';

  const codeInline = md.renderer.rules.code_inline;
  md.renderer.rules.code_inline = (tokens, i, options, env, self) => {
    const html = codeInline(tokens, i, options, env, self);
    if (env.search) return html;
    const { content } = tokens[i];
    if (content.length <= SHORT_CODE) return html.replace(/^<code/, '<code data-short=""');
    const open = html.match(/^<code[^>]*>/)?.[0];
    return open ? `${open}${content.split(BREAK_AFTER).map(escapeHtml).join("<wbr>")}</code>` : html;
  };

  md.core.ruler.push("article_steps", (state) => {
    if (state.env.search) return;
    const { tokens } = state;
    const block = (content) => Object.assign(new state.Token("html_block", "", 0), { content });
    const sections = tokens.flatMap((token, i) => (token.type === "heading_open" && token.tag === "h2" && token.level === 0 ? i : []));
    for (const [index, start] of [...sections.entries()].reverse()) {
      const { children } = tokens[start + 1];
      const text = children.find(({ type }) => type === "text");
      const number = text?.content.match(/^(\d+)\.\s+/);
      if (!number) continue;
      const badge = Object.assign(new state.Token("html_inline", "", 0), {
        content: `<span class="step-n">${number[1]}<span>.&nbsp;</span></span>`,
      });
      text.content = text.content.slice(number[0].length);
      children.splice(children.indexOf(text), 0, badge);
      tokens.splice(sections[index + 1] ?? tokens.length, 0, block("</section>\n"));
      tokens.splice(start, 0, block('<section class="step">\n'));
    }
  });
};
