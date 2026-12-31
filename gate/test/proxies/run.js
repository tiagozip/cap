import { $ } from "bun";
import { chromium } from "playwright";
import { UA } from "../helpers.js";

const dir = new URL(".", import.meta.url).pathname;
const keep = process.argv.includes("--keep");

const entries = [
  ["nginx auth_request", "http://localhost:18081"],
  ["Caddy forward_auth", "http://localhost:18082"],
  ["Traefik forwardAuth with PUBLIC_URL", "http://localhost:18083"],
  ["Apache reverse proxy", "http://localhost:18084"],
  ["Caddy reverse proxy", "http://localhost:18085"],
  ["nginx reverse proxy", "http://localhost:18086"],
  ["Envoy ext_authz inline", "http://localhost:18087"],
  ["HAProxy reverse proxy", "http://localhost:18088"],
  ["Nginx Proxy Manager advanced config", "http://localhost:18089"],
];

console.log("starting containers");
await $`docker compose up -d --build --wait`.cwd(dir).quiet();

const ready = async (url) => {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(url, { headers: { "user-agent": "curl/8" } })
      .then((r) => r.status < 500)
      .catch(() => false);
    if (ok) return true;
    await Bun.sleep(500);
  }
  return false;
};

const browser = await chromium.launch();
let failed = 0;

const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failed++;
};

for (const [name, base] of entries) {
  console.log(`\n${name}`);
  if (!(await ready(`${base}/`))) {
    check("proxy came up", false);
    continue;
  }
  const curl = await fetch(`${base}/`, { headers: { "user-agent": "curl/8" } });
  check(
    "curl reaches the app",
    (await curl.text()).includes("Hello from the app"),
    `status ${curl.status}`,
  );

  if (name.startsWith("Traefik")) {
    const encoded = await fetch(`${base}/enctest%2F`, {
      headers: { "user-agent": "curl/8" },
      redirect: "manual",
    });
    check(
      "forward auth accepts an encoded slash",
      encoded.status === 200 &&
        (await encoded.text()).includes("Hello from the app"),
      `status ${encoded.status}`,
    );
  }

  const bot = await fetch(`${base}/`, {
    headers: {
      "user-agent": "Mozilla/5.0 HeadlessChrome/131.0",
    },
    redirect: "manual",
  });
  check(
    "headless Chrome is blocked",
    bot.status === 403,
    `status ${bot.status}`,
  );

  const icon = await fetch(`${base}/favicon.ico`, {
    headers: { "user-agent": UA },
    redirect: "manual",
  });
  check("favicon stays open", icon.status === 200, `status ${icon.status}`);

  const ctx = await browser.newContext({ userAgent: UA });
  const page = await ctx.newPage();
  const widgetLoads = [];
  page.on("response", (r) => {
    if (r.url().includes("cap.min.js")) widgetLoads.push(r.status());
  });
  const started = Date.now();
  try {
    await page.goto(`${base}/index.html?from=test`);
    await page.waitForSelector("#ok", { timeout: 20_000 });
    check(
      "browser solves and lands on the page it asked for",
      widgetLoads.length > 0 &&
        new URL(page.url()).pathname === "/index.html" &&
        page.url().includes("from=test"),
      `${Date.now() - started}ms, ${page.url()}`,
    );
    await page.goto(`${base}/`);
    check(
      "second visit goes straight through",
      (await page.textContent("#ok")) === "Hello from the app",
    );
  } catch (e) {
    check(
      "browser solves and lands on the page it asked for",
      false,
      `${e.message.split("\n")[0]} at ${page.url()}`,
    );
  }
  await ctx.close();
}

await browser.close();
if (!keep) await $`docker compose down -t 1`.cwd(dir).quiet();
console.log(failed ? `\n${failed} checks failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
