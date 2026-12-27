import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";
import { loadPage, pageFiles } from "./pages.mjs";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const run = promisify(execFile);
const DRAWN = [
  "activity/Activity",
  "events/Events",
  "accounts/Accounts",
  "accounts/Directory",
  "accounts/Review",
  "protection/Protection",
];
const GIVEN = [
  "self",
  "document",
  "localStorage",
  "sessionStorage",
  "location",
  "history",
  "navigator",
  "Date",
  "Intl",
  "matchMedia",
  "innerWidth",
  "innerHeight",
  "devicePixelRatio",
  "addEventListener",
  "removeEventListener",
  "fetch",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "queueMicrotask",
  "WebSocket",
  "Image",
  "ResizeObserver",
  "MutationObserver",
  "IntersectionObserver",
  "Promise",
];
const EMPTY = "\0cap-empty-page";

const onlyOverview = {
  name: "cap-only-overview",
  enforce: "pre",
  resolveDynamicImport: (source) =>
    typeof source === "string" &&
    source.endsWith(".svelte") &&
    !source.endsWith("/Activity.svelte")
      ? EMPTY
      : null,
  resolveId: (id) => (id === EMPTY ? id : null),
  load: (id) => (id === EMPTY ? "export default null;" : null),
};

const drawnPage = (id) =>
  DRAWN.some((name) => id.endsWith(`/dashboard/src/views/${name}.svelte`));

const replaced = (code, from, to, id) => {
  if (!code.includes(from)) throw new Error(`Can't draw ${id}: no ${from}`);
  return code.replace(from, () => to);
};

const onlyDrawnPages = {
  name: "cap-only-drawn-pages",
  enforce: "pre",
  resolveDynamicImport: (source) =>
    typeof source === "string" &&
    source.endsWith(".svelte") &&
    !DRAWN.some((name) => source.endsWith(`/${name}.svelte`))
      ? EMPTY
      : null,
  resolveId: (id) =>
    id === EMPTY || id === "virtual:cap-rule-code" ? EMPTY : null,
  load: (id) => (id === EMPTY ? "export default null;" : null),
};

const waitForData = [
  {
    name: "cap-run-effects",
    enforce: "pre",
    transform(code, id) {
      if (id.endsWith("/svelte/src/internal/server/index.js"))
        return `import { memo } from ${JSON.stringify(here("settle.js"))};\n${replaced(code, "ssr_context === null ? fn : once(fn)", "ssr_context === null ? fn : memo(fn)", id)}`;
      if (!drawnPage(id)) return null;
      const end = code.indexOf("</script>");
      const script = code
        .slice(0, end)
        .replace(
          "<script>",
          `<script>\nimport { loading as capLoading } from ${JSON.stringify(here("settle.js"))};\nconst capPage = capLoading();`,
        )
        .replace(/\$effect(\.pre)?\(|\bonMount\(/g, "capPage.run(");
      return `${script}\ncapPage.settle();\n${code.slice(end)}`;
    },
  },
  {
    name: "cap-wait-for-effects",
    enforce: "post",
    transform(code, id) {
      if (!drawnPage(id)) return null;
      const waits = replaced(
        code,
        "$$renderer.component(($$renderer) => {",
        "$$renderer.component(async ($$renderer) => {",
        id,
      );
      return replaced(
        waits,
        "capPage.settle();",
        "(await $.save(capPage.settle()))();",
        id,
      );
    },
  },
];

export const liveFrame = async () => {
  const { output } = await build({
    configFile: false,
    root: here("../"),
    base: "./",
    publicDir: false,
    logLevel: "error",
    plugins: [onlyDrawnPages, ...waitForData, svelte()],
    ssr: { noExternal: true },
    build: {
      ssr: here("live.js"),
      write: false,
      minify: true,
      target: "es2016",
      reportCompressedSize: false,
      rollupOptions: { output: { format: "cjs", codeSplitting: false } },
    },
  });
  const page = output.find((file) => file.isEntry).code;
  const host = await readFile(here("browser.js"), "utf8");
  return `import{createRequire}from"node:module";const require=createRequire(import.meta.url);
${host}
export const open=(visitor)=>{const{window,stored,size,answers}=browser(visitor);const{${GIVEN.join()}}=window;const page=((globalThis,module,exports)=>{${page}
return module.exports})(window,...((m)=>[m,m.exports])({exports:{}}));return{...page,stored,size,answers}};
`;
};

const drawShell = async () => {
  const outDir = await mkdtemp(here("../../node_modules/.cap-frame-"));
  try {
    await build({
      configFile: false,
      root: here("../"),
      base: "./",
      publicDir: false,
      logLevel: "error",
      plugins: [onlyOverview, svelte()],
      ssr: { noExternal: true },
      build: {
        ssr: here("shell.js"),
        outDir,
        minify: false,
        reportCompressedSize: false,
      },
    });
    const out = path.join(outDir, "shell.html");
    await run(
      process.execPath,
      [here("run.mjs"), path.join(outDir, "shell.mjs"), out],
      { timeout: 20_000 },
    );
    const html = await readFile(out, "utf8");
    return html
      .replace(/<!--.*?-->/g, "")
      .replace(/\s{2,}/g, " ")
      .replace('"sidebar-wrapper"', '"sidebar-wrapper" data-inset="true"');
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
};

const logoOf = (html) =>
  html.match(/<link rel="icon"[^>]* href="([^"]+)"/)?.[1];

export const drawFrame = ({ server = false } = {}) => {
  let shell;
  let live;
  let serving = false;
  return {
    name: "cap-draw-frame",
    configResolved({ command }) {
      serving = command === "serve";
    },
    buildStart() {
      if (serving) return;
      shell = drawShell();
      shell.catch(() => {});
      if (!server) return;
      live = liveFrame();
      live.catch(() => {});
    },
    async generateBundle() {
      if (!live) return;
      this.emitFile({
        type: "asset",
        fileName: "frame/live.mjs",
        source: await live,
      });
    },
    transformIndexHtml: {
      order: "post",
      handler: async (page, { path: at, bundle }) => {
        if (!at.endsWith("/index.html")) return [];
        const script = {
          tag: "script",
          children: await readFile(here("draw.js"), "utf8"),
          injectTo: "body",
        };
        if (serving) return [script];
        const html = (await shell).replace(
          /src="[^"]*logo-small[^"]*"/g,
          `src="${logoOf(page)}"`,
        );
        return [
          {
            tag: "script",
            children: loadPage(pageFiles(bundle)),
            injectTo: "head",
          },
          {
            tag: "template",
            attrs: { id: "cap-shell" },
            children: html,
            injectTo: "body",
          },
          script,
        ];
      },
    },
  };
};
