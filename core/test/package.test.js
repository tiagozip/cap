import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import { build } from "esbuild";
import * as api from "../src/index.js";
import { SIGNALS } from "../src/signals.js";

const root = new URL("..", import.meta.url).pathname;
const read = (file) => fs.readFileSync(`${root}${file}`, "utf8");
const types = read("src/index.d.ts");
const block = (name) =>
  types.slice(types.indexOf(`export interface ${name} `)).split("\n}\n")[0];

describe("index.d.ts", () => {
  test("declares every runtime export and nothing else", () => {
    const declared = [
      ...types.matchAll(/^export (?:const|function) (\w+)/gm),
    ].map((m) => m[1]);
    expect(declared.sort()).toEqual(Object.keys(api).sort());
  });

  test("ProbeVector has every fact the script collects", () => {
    const source = read("src/instrumentation.js");
    const facts = new Set(
      [
        ...source.matchAll(
          /\$\{sf\}\("\$\{A\("(\w+)"\)\}"|\$\{P\}(?:\.\$\{A\("(\w+)"\)\}|\.(\w+))=/g,
        ),
      ].map((m) => m[1] ?? m[2] ?? m[3]),
    );
    expect(facts.size).toBeGreaterThan(40);
    const vector = block("ProbeVector");
    expect([...facts].filter((f) => !vector.includes(`  ${f}?:`))).toEqual([]);
  });

  test("BoundData has every key the server accepts", () => {
    const source = read("src/instrumentation.js");
    const keys = source
      .match(/DATA_KEYS = new Set\(\[([^\]]+)/)[1]
      .match(/\w+/g);
    const bound = block("BoundData");
    expect(
      keys.filter((k) => !new RegExp(`^  ${k}\\??:`, "m").test(bound)),
    ).toEqual([]);
  });

  test("a failure has the fields a blocked browser check returns", () => {
    const failure = block("ValidateChallengeFailure");
    for (const field of ["riskFlags", "traits", "touch", "zone", "blockedBy"])
      expect(failure).toContain(`  ${field}?:`);
  });
});

describe("package", () => {
  test("the Workers bundle leaves javascript-obfuscator out", async () => {
    const out = await build({
      entryPoints: [`${root}src/index.js`],
      bundle: true,
      write: false,
      format: "esm",
      conditions: ["workerd"],
      external: ["node:*", "*.wasm"],
      metafile: true,
    });
    const inputs = Object.keys(out.metafile.inputs).join("\n");
    expect(inputs).toContain("obfuscator-load.workerd.js");
    expect(inputs).not.toContain("node_modules");
    expect(out.outputFiles[0].text).not.toContain("javascript-obfuscator");
  });

  test("every internal import is published", () => {
    const pkg = JSON.parse(read("package.json"));
    for (const target of Object.values(pkg.imports).flatMap(Object.values))
      expect(pkg.files).toContain(target.slice(2));
  });

  test("the signal bundle passes its pause function on", () => {
    expect(SIGNALS).toStartWith("function(pause)");
    expect(SIGNALS).toEndWith("return capSignals.default(pause)}");
  });
});
