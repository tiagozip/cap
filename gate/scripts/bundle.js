import { readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parse } from "yaml";

const root = new URL("..", import.meta.url).pathname;
const require = createRequire(import.meta.url);

const files = {
  "cap.min.js": ["@cap.js/widget/package.json", "cap.min.js", "text/javascript; charset=utf-8"],
  "hashwx.wasm": ["@cap.js/wasm/package.json", "browser/hashwx.wasm", "application/wasm"],
  "cap_wasm_bg.wasm": ["@cap.js/wasm/package.json", "browser/cap_wasm_bg.wasm", "application/wasm"],
};

const assets = {};
for (const [name, [pkg, path, type]] of Object.entries(files)) {
  const body = await readFile(join(dirname(require.resolve(pkg)), path));
  assets[name] = { type, data: body.toString("base64") };
}

const rules = {};
for (const file of (await readdir(join(root, "rules"))).sort())
  rules[file] = parse(await readFile(join(root, "rules", file), "utf8"));

const feedSnapshot = JSON.parse(await readFile(join(root, "feed/snapshot.json"), "utf8"));

const { CATEGORIES, NOTABLE } = await import("../feed/build.js");
const notability = (b) => {
  const i = NOTABLE.indexOf(b.origin);
  return i < 0 ? NOTABLE.length : i;
};
await writeFile(
  join(root, "feed/summary.json"),
  `${JSON.stringify({
    updated: feedSnapshot.updated,
    categories: CATEGORIES.map(({ id, label }) => {
      const bots = feedSnapshot.bots.filter((b) => b.category === id);
      return { id, label, count: bots.length, examples: [...bots]
          .sort((a, b) => notability(a) - notability(b))
          .map((b) => b.name)
          .slice(0, 3),
      };
    }),
  })}\n`,
);

const defaultPolicy = parse(await readFile(join(root, "policies/default.yaml"), "utf8"));

await writeFile(
  join(root, "src/bundled.js"),
  `export const assets = ${JSON.stringify(assets)};\nexport const rules = ${JSON.stringify(rules)};\nexport const defaultPolicy = ${JSON.stringify(defaultPolicy)};\nexport const feedSnapshot = ${JSON.stringify(feedSnapshot)};\n`,
);
console.log("wrote src/bundled.js");
