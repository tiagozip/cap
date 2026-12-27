import {
  cpSync,
  createReadStream,
  existsSync,
  readFileSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { drawFrame } from "../capd/dashboard/frame/plugin.mjs";
import { ruleCode } from "../capd/dashboard/rule-code/plugin.mjs";
import { CONNECTOR_SIGNALS } from "../capd/src/account/connector-catalog.js";
import { DORMANT_DAYS } from "../capd/src/account/policy.js";
import { TRAVEL_KM, TRAVEL_KMH } from "../capd/src/account/risk.js";
import { bundling } from "../capd/vite.config.mjs";
import {
  BEHAVIOR_WEIGHTS,
  DEFAULT_BEHAVIOR_THRESHOLD,
  WEAK_CAP,
} from "../core/src/behavior.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const capd = here("../capd/");
const realApi = here("../capd/dashboard/src/lib/api.js");
const mockApi = here("./src/mock/api.js");
const mockDir = here("./src/mock/");
const outDir = here("../docs/public/demo");
const serverModule = "\0cap-demo-server";
const dbStub = "\0cap-demo-db";

const constant = (file, name, scope = {}) => {
  const source = readFileSync(here(`../capd/src/${file}`), "utf8");
  const start = source.search(new RegExp(`^(export )?const ${name} =`, "m"));
  if (start < 0) throw new Error(`${name} not found in ${file}`);
  const open = source.slice(start).search(/[[{]/) + start;
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "[" || source[i] === "{") depth++;
    if (source[i] === "]" || source[i] === "}") depth--;
    if (depth === 0)
      return new Function(
        ...Object.keys(scope),
        `return (${source.slice(open, i + 1)});`,
      )(...Object.values(scope));
  }
  throw new Error(`${name} in ${file} is not closed`);
};

const demoApi = {
  name: "cap-demo-api",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (source === "virtual:cap-demo-server") return serverModule;
    if (source === "#db") return dbStub;
    if (!importer || importer.startsWith(mockDir) || !source.endsWith("api.js"))
      return null;
    const resolved = await this.resolve(source, importer, {
      ...options,
      skipSelf: true,
    });
    return resolved?.id === realApi ? mockApi : null;
  },
  load(id) {
    if (id === dbStub) return "export const db = { hget: async () => null };";
    if (id !== serverModule) return null;
    const values = {
      RULE_FIELDS: constant("policy/rules.js", "RULE_FIELDS"),
      OPS: constant("policy/rules.js", "OPS"),
      ACTIONS: constant("policy/rules.js", "ACTIONS"),
      ENTRY_KINDS: constant("policy/lists.js", "ENTRY_KINDS"),
      WEBHOOK_TRIGGERS: constant("policy/webhooks.js", "WEBHOOK_TRIGGERS"),
      INSTANCE_TRIGGERS: constant("policy/webhooks.js", "INSTANCE_TRIGGERS"),
      SIGNAL_CATEGORIES: constant("account/admin.js", "SIGNAL_CATEGORIES"),
      METRIC_FIELDS: constant("account/metrics.js", "METRIC_FIELDS"),
      METRIC_WINDOWS: constant("account/metrics.js", "WINDOWS"),
      METRIC_PRESETS: constant("account/metrics.js", "PRESETS").map((m) => ({
        ...m,
        rev: "p",
        builtin: true,
      })),
      SIGNAL_CATALOG: constant("account/admin.js", "SIGNAL_CATALOG", {
        CONNECTOR_SIGNALS,
        TRAVEL_KM,
        TRAVEL_KMH,
        DORMANT_DAYS,
      }),
      risk: {
        weights: BEHAVIOR_WEIGHTS,
        weakCap: WEAK_CAP,
        threshold: DEFAULT_BEHAVIOR_THRESHOLD,
      },
    };
    return Object.entries(values)
      .map(
        ([name, value]) => `export const ${name} = ${JSON.stringify(value)};`,
      )
      .join("\n");
  },
};

const contentTypes = {
  webp: "image/webp",
  json: "application/json",
  svg: "image/svg+xml",
};

const devFiles = {
  name: "cap-demo-dev-files",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/public/", (req, res, next) => {
      const file = join(
        capd,
        "public",
        decodeURIComponent(req.url.split("?")[0]),
      );
      if (
        !file.startsWith(join(capd, "public")) ||
        !existsSync(file) ||
        !statSync(file).isFile()
      )
        return next();
      res.setHeader(
        "Content-Type",
        contentTypes[file.split(".").pop()] ?? "application/octet-stream",
      );
      createReadStream(file).pipe(res);
    });
  },
};

const staticFiles = {
  name: "cap-demo-static",
  apply: "build",
  closeBundle() {
    for (const file of [
      "logo-small.webp",
      "assets/countries-110m.json",
      "assets/flags",
    ])
      cpSync(`${capd}public/${file}`, `${outDir}/public/${file}`, {
        recursive: true,
      });
  },
};

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [
    demoApi,
    devFiles,
    tailwindcss(),
    svelte(),
    drawFrame(),
    ruleCode(),
    staticFiles,
  ],
  resolve: { dedupe: ["svelte"] },
  worker: { format: "es", plugins: () => [demoApi] },
  build: {
    outDir,
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
    rollupOptions: bundling,
  },
  server: {
    port: 5181,
    fs: { allow: [here("."), capd, here("../core")] },
  },
});
