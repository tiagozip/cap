import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompress, gzip, gzipSync } from "node:zlib";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { drawFrame } from "./dashboard/frame/plugin.mjs";
import { ruleCode } from "./dashboard/rule-code/plugin.mjs";

const page = (name) =>
  fileURLToPath(new URL(`./dashboard/${name}.html`, import.meta.url));

const LATE_CONTROLS = new RegExp(
  `/(${[
    "components/cap/(Row|Segmented|Drawer|Tabs|Donut|SectionNav|CopyText|ScoreRing|Field|Group|Select|LinkTabs|LoadError|Checkbox|MenuSub|MenuLabel|Switch|Textarea|Table)\\.svelte",
    "components/ui/(combobox|slider|tag-input|hover-card|code-block|copy-check|checkbox|switch|table|textarea|native-select|pagination|toggle)/(\\w+\\.svelte|index\\.js|receipt\\.svelte\\.js)",
    "components/ui/dropdown-menu/DropdownMenu(Checkbox|Radio|Sub|Label)\\w*\\.svelte",
    "lib/highlight\\.js",
    "bits-ui/dist/bits/(command|slider|link-preview|checkbox|toggle)/.+",
    "bits-ui/dist/bits/menu/components/menu-(sub|radio|checkbox)[\\w-]*\\.svelte",
    "bits-ui/dist/bits/utilities/(mounted|hidden-input)\\.svelte",
    "bits-ui/dist/internal/svelte-resize-observer\\.svelte\\.js",
    "svelte-toolbelt/dist/utils/(sr-only-styles|after-sleep)\\.js",
    "svelte/src/animate/index\\.js",
  ].join("|")})$`,
);

export const bundling = {
  treeshake: {
    moduleSideEffects: [
      { test: LATE_CONTROLS, sideEffects: false },
      {
        test: /dashboard\/src\/components\/(cap|ui)\/[^?]+\.(svelte|js)$/,
        sideEffects: false,
      },
    ],
  },
  output: {
    codeSplitting: {
      groups: [
        {
          name: "controls",
          test: (id) => LATE_CONTROLS.test(id.split("?")[0]),
          includeDependenciesRecursively: false,
        },
        {
          name: "range-picker",
          test: /components\/cap\/RangePicker\.svelte/,
          includeDependenciesRecursively: false,
        },
        {
          name: "unfold",
          test: /polish\/settings-c\/motion\.js/,
          includeDependenciesRecursively: false,
        },
        {
          name: "scroll-thumb",
          test: /components\/cap\/ScrollThumb\.svelte/,
          includeDependenciesRecursively: false,
        },
      ],
    },
  },
};

const BUDGET_KB = { index: 205, login: 95, share: 160 };

const publicPages = () => ({
  name: "public-pages",
  apply: "build",
  generateBundle(_, bundle) {
    const entries = Object.values(bundle).filter((c) => c.isEntry);
    const dashboard = entries.find((c) => c.name === "index")?.fileName;
    for (const entry of entries.filter((c) => c.name !== "index")) {
      const seen = new Set();
      const walk = (name, trail) => {
        if (seen.has(name)) return;
        seen.add(name);
        if (name === dashboard)
          this.error(
            `${entry.name} can load the dashboard without a session: ${trail.join(" > ")}`,
          );
        const chunk = bundle[name];
        for (const next of [
          ...(chunk?.imports ?? []),
          ...(chunk?.dynamicImports ?? []),
        ])
          walk(next, [...trail, next]);
      };
      walk(entry.fileName, [entry.fileName]);
    }
  },
});

const sizeBudget = () => ({
  name: "size-budget",
  apply: "build",
  generateBundle(_, bundle) {
    const over = [];
    for (const entry of Object.values(bundle)) {
      if (entry.type !== "chunk" || !entry.isEntry) continue;
      const files = new Set();
      const walk = (name) => {
        if (files.has(name)) return;
        files.add(name);
        for (const css of bundle[name].viteMetadata?.importedCss ?? [])
          files.add(css);
        for (const dep of bundle[name].imports ?? []) walk(dep);
      };
      walk(entry.fileName);
      const kb =
        [...files].reduce(
          (n, f) => n + gzipSync(bundle[f].code ?? bundle[f].source).length,
          0,
        ) / 1024;
      const limit = BUDGET_KB[entry.name];
      this.info(`${entry.name}: ${kb.toFixed(1)} kB gzip, budget ${limit} kB`);
      if (limit && kb > limit)
        over.push(`${entry.name} is ${kb.toFixed(1)} kB, over ${limit} kB`);
    }
    if (over.length) this.error(`Bundle over budget: ${over.join("; ")}`);
  },
});

const compressed = () => ({
  name: "compressed",
  apply: "build",
  async writeBundle({ dir }, bundle) {
    const pack = { br: promisify(brotliCompress), gz: promisify(gzip) };
    await Promise.all(
      Object.keys(bundle)
        .filter((name) => /^assets\/.+\.(js|css|svg|json)$/.test(name))
        .map(async (name) => {
          const file = path.join(dir, name);
          const bytes = await readFile(file);
          if (bytes.length < 1024) return;
          await Promise.all(
            Object.entries(pack).map(async ([ext, run]) =>
              writeFile(`${file}.${ext}`, await run(bytes)),
            ),
          );
        }),
    );
  },
});

export default defineConfig({
  root: "dashboard",
  base: "./",
  publicDir: false,
  plugins: [
    tailwindcss(),
    svelte(),
    drawFrame({ server: true }),
    ruleCode(),
    publicPages(),
    sizeBudget(),
    compressed(),
  ],
  build: {
    outDir: "../public/dist",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 800,
    manifest: true,
    rollupOptions: {
      ...bundling,
      input: {
        index: page("index"),
        login: page("login"),
        share: page("share"),
      },
    },
  },
  server: {
    port: 5180,
    proxy: {
      "/server": { target: "http://localhost:3000", ws: true },
      "/public": "http://localhost:3000",
      "/logout": "http://localhost:3000",
      "/auth": "http://localhost:3000",
      "/share/": "http://localhost:3000",
      "/login-background": "http://localhost:3000",
    },
  },
});
