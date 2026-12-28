import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { parseAst } from "vite";

const LINES = 40;

const children = (node) =>
  Object.values(node).flatMap((v) =>
    Array.isArray(v)
      ? v.filter((x) => typeof x?.type === "string")
      : typeof v?.type === "string"
        ? [v]
        : [],
  );

export function walk(node, visit, parents = []) {
  visit(node, parents);
  parents.push(node);
  for (const child of children(node)) walk(child, visit, parents);
  parents.pop();
}

export const findAll = (root, test) => {
  const found = [];
  walk(root, (node, parents) => {
    if (test(node, parents)) found.push({ node, parents: [...parents] });
  });
  return found;
};

const namesIn = (root) => {
  const names = new Set();
  walk(root, (node, parents) => {
    if (node.type !== "Identifier") return;
    const parent = parents.at(-1);
    if (
      parent?.type === "MemberExpression" &&
      parent.property === node &&
      !parent.computed
    )
      return;
    if (
      parent?.type === "Property" &&
      parent.key === node &&
      !parent.computed &&
      !parent.shorthand
    )
      return;
    names.add(node.name);
  });
  return names;
};

export const bare = (statement) =>
  statement.type === "ExportNamedDeclaration"
    ? statement.declaration
    : statement;

const declares = (statement, name) => {
  const node = bare(statement);
  if (node?.type === "FunctionDeclaration") return node.id.name === name;
  return (
    node?.type === "VariableDeclaration" &&
    node.declarations.some(
      ({ id }) =>
        id.name === name || (id.type !== "Identifier" && namesIn(id).has(name)),
    )
  );
};

const fills = (statement, name) =>
  findAll(
    statement,
    (n) =>
      (n.type === "AssignmentExpression" && n.left.name === name) ||
      (n.type === "UpdateExpression" && n.argument.name === name) ||
      (n.type === "CallExpression" &&
        n.callee.object?.name === name &&
        ["push", "add"].includes(n.callee.property?.name)),
  ).length > 0;

const growsLater = (statement) =>
  bare(statement)?.kind === "let" ||
  bare(statement)?.declarations?.some(
    ({ init }) => init?.type === "ArrayExpression" && !init.elements.length,
  );

const dedent = (text) => {
  const lines = text.split("\n");
  const pad = Math.min(
    ...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length),
  );
  return lines.map((l) => l.slice(pad)).join("\n");
};

export const format = (code) =>
  transformSync(code, { charset: "utf8", target: "esnext" })
    .code.replaceAll("/* @__PURE__ */ ", "")
    .trimEnd();

export function openSource(path, label) {
  const text = readFileSync(path, "utf8");
  const ast = parseAst(text);
  const fail = (what) => {
    throw new Error(`Rule details: ${what} is not in ${label} anymore`);
  };
  const lineOf = (at) => text.slice(0, at).split("\n").length;
  const textOf = (node) =>
    dedent(text.slice(text.lastIndexOf("\n", node.start) + 1, node.end));
  const rows = (node) => lineOf(node.end) - lineOf(node.start) + 1;

  const declaration = (name) =>
    ast.body.find((s) => declares(s, name)) ?? fail(name);
  const initOf = (name) => {
    const node = bare(declaration(name));
    return (
      node.declarations?.find((d) => d.id.name === name).init ??
      fail(`a value for ${name}`)
    );
  };

  const join = (nodes) => {
    const sorted = [...new Set(nodes)].sort((a, b) => a.start - b.start);
    return sorted
      .map((node, i) => {
        const before = sorted[i - 1];
        const gap = before && text.slice(before.end, node.start);
        const glue = !before ? "" : /^;?\n *$/.test(gap) ? "\n" : "\n\n";
        return glue + textOf(node);
      })
      .join("");
  };

  function slice(
    { node, parents },
    { focus = node, skip = [], extra = [], lines = LINES } = {},
  ) {
    const picked = new Set([node]);
    const seen = new Set(skip);
    let total = rows(node);
    const blocks = [...parents, node]
      .filter((p) => p.type === "BlockStatement" || p.type === "Program")
      .reverse();
    let level = [...extra, ...namesIn(focus)];
    for (let depth = 0; level.length && depth < 4; depth++) {
      const next = [];
      for (const name of level) {
        if (seen.has(name)) continue;
        seen.add(name);
        const home = blocks.find((b) => b.body.some((s) => declares(s, name)));
        const own = home?.body.find((s) => declares(s, name));
        if (!own || picked.has(own)) continue;
        if (home.type !== "Program" && own.start > node.start) continue;
        const group = [
          own,
          ...(growsLater(own)
            ? home.body.filter(
                (s) =>
                  s !== own &&
                  s.start < node.start &&
                  !picked.has(s) &&
                  !(s.start <= node.start && s.end >= node.end) &&
                  fills(s, name),
              )
            : []),
        ];
        const size = group.reduce((n, s) => n + rows(s), 0);
        if (total + size > lines && !extra.includes(name)) continue;
        total += size;
        for (const s of group) {
          picked.add(s);
          next.push(...namesIn(s));
        }
      }
      level = next;
    }
    return { nodes: [...picked], code: join(picked), line: lineOf(node.start) };
  }

  const literal = (value, within = ast) =>
    findAll(within, (n) => n.type === "Literal" && n.value === value);

  return {
    text,
    ast,
    label,
    fail,
    lineOf,
    textOf,
    declaration,
    initOf,
    join,
    slice,
    literal,
  };
}

const RENAMED = { P: "S" };

export function render(node, source) {
  if (node.type === "TemplateLiteral")
    return node.quasis
      .map(({ value }, i) => {
        const hole = node.expressions[i];
        if (!hole) return value.cooked;
        if (hole.callee?.name === "A" && hole.arguments[0]?.type === "Literal")
          return `${value.cooked}${JSON.stringify(hole.arguments[0].value)}`;
        const plain =
          hole.type === "CallExpression" &&
          hole.callee.object?.name === "JSON" &&
          hole.arguments[0].type !== "TemplateLiteral"
            ? hole.arguments[0]
            : hole;
        const name =
          RENAMED[plain.name] ?? source.text.slice(plain.start, plain.end);
        return value.cooked + name;
      })
      .join("");
  if (node.type === "BinaryExpression")
    return render(node.left, source) + render(node.right, source);
  if (node.type === "TaggedTemplateExpression")
    return node.quasi.quasis[0].value.raw;
  if (node.type === "Literal") return String(node.value);
  return "";
}
