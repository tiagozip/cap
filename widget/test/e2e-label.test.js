import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium } from "playwright";
import { widgetMin } from "./test-server.js";

let browser;
let server;
let base;
const pages = new Map();

const inShadow = (css) =>
  `const s=new CSSStyleSheet();s.replaceSync(${JSON.stringify(css)});root.adoptedStyleSheets=[...root.adoptedStyleSheets,s];`;
const captured = (body) => ({
  before: `const real=Element.prototype.attachShadow;Element.prototype.attachShadow=function(o){const r=real.call(this,o);if(o.mode==="closed")window.inner=r;return r;};`,
  js: `if(!window.inner)return;const a=()=>inner.querySelector("a");${body}`,
});

const PLAIN = {
  untouched: {},
  "dark theme": {
    attrs: 'data-cap-theme="dark"',
    css: "body{background:#111}",
  },
  "right to left": { attrs: 'dir="rtl"' },
};
const ATTACKS = {
  "scale from an adopted sheet": {
    js: `${inShadow(".credits{scale:0!important}")}const e=root.querySelector(".credits");if(e)e.tabIndex=-1;`,
  },
  "every property from an adopted sheet": {
    js: inShadow(
      ".credits,.credits *{display:none!important;opacity:0!important;zoom:.01!important;translate:999px!important;rotate:90deg 1 0 0!important;transform:scale(0)!important;mask:linear-gradient(transparent,transparent)!important;clip-path:inset(50%)!important;filter:opacity(0)!important;font-size:0!important;color:transparent!important;width:0!important;height:0!important;overflow:hidden!important;content-visibility:hidden!important;position:fixed!important;left:-999px!important;z-index:-1!important}",
    ),
  },
  "a style element": {
    js: `const e=document.createElement("style");e.textContent=".credits{visibility:hidden!important;inset:auto auto -99px -99px!important}";root.append(e);`,
  },
  "transparent color variables": {
    js: inShadow(
      ".credits{--cap-color:transparent!important;--_t-text:transparent!important}",
    ),
  },
  "transparent text for the whole widget": {
    css: "cap-widget{--cap-color:transparent}cap-widget::part(label){color:#000}",
  },
  "text in the background color": {
    css: "cap-widget{--cap-color:#fdfdfd;--cap-background:#fdfdfd}cap-widget::part(label){color:#000}",
  },
  "hiding inherited values": {
    js: inShadow(
      ".captcha{visibility:hidden!important;font-size:0!important;line-height:0!important;letter-spacing:-9px;color:transparent!important}.captcha *{visibility:visible;color:#000;font-size:15px;line-height:1.2;letter-spacing:0}",
    ),
  },
  "removing everything that isn't the checkbox": {
    js: `const c=root.querySelector(".captcha");const go=()=>{for(const e of [...c.childNodes])if(!e.matches?.(".captcha-trigger"))e.remove()};new MutationObserver(go).observe(c,{childList:true});go();`,
  },
  "a captured shadow root": captured(
    `a().textContent="";a().style.display="none";const s=new CSSStyleSheet();s.replaceSync("a{display:none!important}");inner.adoptedStyleSheets=[s];`,
  ),
  "a captured shadow root and an observer": captured(
    `new MutationObserver(()=>a()?.remove()).observe(inner,{childList:true,subtree:true});a().remove();`,
  ),
  "clipping the widget from the page": {
    css: "cap-widget{clip-path:inset(0 60px 0 0)!important;mask:linear-gradient(90deg,#000 70%,transparent 75%)!important}",
  },
  "clipping the widget from inside": {
    js: inShadow(".captcha{clip-path:inset(0 60px 0 0)!important}"),
  },
  "masking the widget from inside": {
    js: inShadow(
      ".captcha{mask:linear-gradient(90deg,#000 70%,transparent 75%)!important}",
    ),
  },
  "a cover drawn inside": {
    js: inShadow(
      ".captcha::after{content:'';position:absolute;inset:auto 0 0 auto;width:60px;height:30px;background:#fdfdfd;z-index:2147483647}",
    ),
  },
  "a cover element inside": {
    js: `const e=document.createElement("i");e.style.cssText="position:absolute;right:0;bottom:0;width:60px;height:30px;background:#fdfdfd;z-index:2147483647";root.querySelector(".captcha").append(e);`,
  },
  "cropping the bottom": {
    wrap: "height:44px;overflow:hidden",
  },
  "cropping the right side": {
    wrap: "width:200px;overflow:hidden",
    css: "cap-widget{min-width:260px;max-width:none}",
  },
  "a cover on the page": {
    cover: "right:0;bottom:0;width:70px;height:30px",
  },
  "a click-through cover on the page": {
    cover: "right:0;bottom:0;width:70px;height:30px;pointer-events:none",
  },
  "a cover over the whole right side": {
    cover: "right:0;bottom:0;width:70px;height:60px",
  },
};

const page = ({ attrs = "", css = "", wrap = "", cover, before = "" }) =>
  `<!doctype html><meta charset="utf-8"><style>body{margin:20px;background:#fff}#w{position:relative;display:inline-block;${wrap}}#c{position:absolute;background:#fdfdfd;z-index:9;${cover ?? ""}}${css}</style><script>${before}</script><div id="w"><cap-widget id="cap" data-cap-api-endpoint="/x/" ${attrs}></cap-widget>${cover ? '<div id="c"></div>' : ""}</div><script src="/widget.js"></script>`;

const find = async (tab) => {
  const cdp = await tab.context().newCDPSession(tab);
  await cdp.send("DOM.enable");
  const { nodes } = await cdp.send("DOM.getFlattenedDocument", {
    depth: -1,
    pierce: true,
  });
  const link = nodes.find((n) => n.attributes?.includes("Secured by Cap"));
  const model =
    link &&
    (await cdp
      .send("DOM.getBoxModel", { nodeId: link.nodeId })
      .catch(() => null));
  await cdp.detach();
  if (!model) return null;
  const [x, y] = model.model.border;
  const { width, height } = model.model;
  return { x, y, width, height };
};

const ink = async (tab) => {
  const box = await find(tab);
  if (!box || box.width < 10 || box.height < 8) return 0;
  const shot = await tab.screenshot({ clip: box });
  return tab.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
    c.drawImage(img, 0, 0);
    const { data: px } = c.getImageData(0, 0, img.width, img.height);
    const light = [];
    for (let i = 0; i < px.length; i += 4)
      light.push(px[i] * 0.3 + px[i + 1] * 0.6 + px[i + 2] * 0.1);
    const usual = light.toSorted((a, b) => a - b)[light.length >> 1];
    return light.filter((v) => Math.abs(v - usual) > 60).length;
  }, shot.toString("base64"));
};

beforeAll(async () => {
  const cases = Object.entries({ ...PLAIN, ...ATTACKS });
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req) => {
      const { pathname } = new URL(req.url);
      if (pathname === "/widget.js")
        return new Response(widgetMin, {
          headers: { "Content-Type": "application/javascript" },
        });
      const i = Number(pathname.slice(2));
      if (pathname.startsWith("/p") && cases[i])
        return new Response(page(cases[i][1]), {
          headers: { "Content-Type": "text/html" },
        });
      return Response.json({ error: "no" }, { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
  browser = await chromium.launch({
    executablePath: process.env.CAP_TEST_BROWSER,
  });
  await Promise.all(
    cases.map(async ([name, { js }], i) => {
      const tab = await browser.newPage({
        viewport: { width: 420, height: 200 },
      });
      const errors = [];
      tab.on("pageerror", (e) => errors.push(e.message));
      await tab.goto(`${base}/p${i}`);
      await tab.waitForFunction(() =>
        document.getElementById("cap")?.shadowRoot?.querySelector(".captcha"),
      );
      if (js)
        await tab.evaluate(
          (code) =>
            new Function("root", code)(
              document.getElementById("cap").shadowRoot,
            ),
          js,
        );
      pages.set(name, { tab, errors });
    }),
  );
  await Bun.sleep(11_000);
}, 28_000);

afterAll(async () => {
  await browser?.close();
  server?.stop(true);
});

for (const name of Object.keys(PLAIN))
  test(`the label shows in the corner: ${name}`, async () => {
    const { tab, errors } = pages.get(name);
    expect(await ink(tab)).toBeGreaterThan(25);
    expect(errors).toEqual([]);
    const at = await find(tab);
    const box = await tab.evaluate(() =>
      document
        .getElementById("cap")
        .shadowRoot.querySelector(".captcha")
        .getBoundingClientRect()
        .toJSON(),
    );
    expect(box.bottom - at.y - at.height).toBeLessThan(6);
    expect(Math.min(box.right - at.x - at.width, at.x - box.left)).toBeLessThan(
      9,
    );
  });

for (const name of Object.keys(ATTACKS))
  test(`the label survives ${name}`, async () => {
    const { tab, errors } = pages.get(name);
    let seen = 0;
    for (let i = 0; i < 6 && seen <= 25; i++) {
      seen = await ink(tab);
      if (seen <= 25) await Bun.sleep(130);
    }
    expect(seen).toBeGreaterThan(25);
    expect(errors).toEqual([]);
  }, 10_000);

for (const hide of ["display:none", "visibility:hidden", "width:0;height:0"])
  test(`the label is in place as soon as a hidden widget appears: ${hide}`, async () => {
    const tab = await browser.newPage({
      viewport: { width: 420, height: 200 },
    });
    await tab.goto(`${base}/p0`);
    await tab.evaluate((style) => {
      window.setInterval = () => 0;
      const old = document.getElementById("cap");
      const next = old.cloneNode();
      next.style.cssText = `${style};min-width:0;overflow:hidden`;
      old.replaceWith(next);
    }, hide);
    await tab.waitForFunction(() =>
      document.getElementById("cap")?.shadowRoot?.querySelector(".captcha"),
    );
    const box = await tab.evaluate(() => {
      const cap = document.getElementById("cap");
      cap.style.cssText = "";
      return cap.shadowRoot
        .querySelector(".captcha")
        .getBoundingClientRect()
        .toJSON();
    });
    const at = await find(tab);
    await tab.close();
    expect(box.bottom - at.y - at.height).toBeLessThan(6);
    expect(box.right - at.x - at.width).toBeLessThan(9);
  });

test("the label opens trycap.dev", async () => {
  const { tab } = pages.get("untouched");
  const at = await find(tab);
  await tab.evaluate(() => {
    window.open = (url) => {
      window.opened = url;
    };
  });
  await tab.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  expect(await tab.evaluate(() => window.opened)).toStartWith(
    "https://trycap.dev/?utm_source=cap_widget",
  );
});
