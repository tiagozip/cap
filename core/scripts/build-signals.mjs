import { parse } from "acorn";
import { build } from "esbuild";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  entryPoints: [`${root}signals/index.js`],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "capSignals",
  minify: true,
  legalComments: "none",
  target: "es2020",
});
const code = `function(pause){${out.outputFiles[0].text};return capSignals.default(pause)}`;
const wrapper = parse(`(${code})`, { ecmaVersion: 2022 }).body[0].expression;
const bundle = wrapper.body.body[0].declarations[0].init.callee;
const setup = bundle.body.body.findIndex(
  (node) => node.type === "ExpressionStatement",
);
const cuts = bundle.body.body
  .slice(setup + 1)
  .filter(
    (node) =>
      node.type === "VariableDeclaration" &&
      node.declarations.every(({ init }) =>
        ["ArrowFunctionExpression", "ArrayExpression", "Literal"].includes(
          init?.type,
        ),
      ),
  )
  .map((node) => [node.start - 1, node.end - 1]);
await Bun.write(
  `${root}src/signals.js`,
  `export const SIGNALS = ${JSON.stringify(code)};\nexport const SIGNAL_CUTS = ${JSON.stringify(cuts)};\n`,
);
console.log(
  `src/signals.js ${code.length} bytes, ${cuts.length} movable parts`,
);
