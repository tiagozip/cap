import { webUrl } from "../../../../src/account/panel-tree.js";

const INLINE =
  /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~|\[([^\]\n]+)\]\(([^)\s]+)\)/g;

const inline = (text) => {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    at = m.index + m[0].length;
    const [all, code, strong, em, gone, label, href] = m;
    if (code) out.push({ tag: "code", text: code });
    else if (strong) out.push({ tag: "strong", text: strong });
    else if (em) out.push({ tag: "em", text: em });
    else if (gone) out.push({ tag: "s", text: gone });
    else {
      const url = webUrl(href);
      out.push(url ? { tag: "a", text: label, url } : { text: all });
    }
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
};

const KINDS = [
  ["ul", /^\s*[-*] +/],
  ["ol", /^\s*\d{1,9}[.)] +/],
  ["quote", /^> ?/],
];

export function readMarkdown(source) {
  const blocks = [];
  let fence = null;
  let open = false;
  for (const line of source.split("\n")) {
    if (line.startsWith("```")) {
      if (fence) blocks.push({ kind: "code", text: fence.join("\n") });
      fence = fence ? null : [];
      open = false;
      continue;
    }
    if (fence) {
      fence.push(line);
      continue;
    }
    if (!line.trim()) {
      open = false;
      continue;
    }
    const heading = /^#{1,6} +(.+)/.exec(line);
    if (heading) {
      blocks.push({ kind: "heading", lines: [inline(heading[1])] });
      open = false;
      continue;
    }
    const [kind, mark] = KINDS.find(([, re]) => re.test(line)) ?? ["p", ""];
    const content = inline(line.replace(mark, ""));
    const last = blocks.at(-1);
    if (open && last.kind === kind) last.lines.push(content);
    else blocks.push({ kind, lines: [content] });
    open = true;
  }
  if (fence?.length) blocks.push({ kind: "code", text: fence.join("\n") });
  return blocks;
}
