import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wasmPath = join(root, "vendor", "hashwx.wasm");
const outPath = join(root, "src", "hashwx-wasm.js");
const commit = readFileSync(
  join(root, "vendor", "hashwx-COMMIT.txt"),
  "utf8",
).trim();

const wasm = readFileSync(wasmPath);
const digest = createHash("sha256").update(wasm).digest("hex");
const b64 = wasm.toString("base64");

const chunks = [];
for (let i = 0; i < b64.length; i += 96)
  chunks.push(`  "${b64.slice(i, i + 96)}"`);

writeFileSync(
  outPath,
  `export const HASHWX_SOURCE_COMMIT = "${commit}";

export const HASHWX_WASM_SHA256 =
  "${digest}";

export const HASHWX_WASM_BASE64 =
${chunks.join(" +\n")};
`,
);

copyFileSync(wasmPath, join(root, "src", "hashwx.wasm"));

console.log(`wrote ${outPath} and src/hashwx.wasm`);
console.log(`  source commit ${commit}`);
console.log(`  wasm ${wasm.length} bytes, sha256 ${digest}`);
console.log(`  base64 ${b64.length} chars`);
