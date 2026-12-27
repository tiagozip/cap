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
await Bun.write(
  `${root}src/signals.js`,
  `export const SIGNALS = ${JSON.stringify(code)};\n`,
);
console.log(`src/signals.js ${code.length} bytes`);
