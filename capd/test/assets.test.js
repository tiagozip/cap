import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../src/db.js";

const KEY = "asset:pako_inflate.min.js";
const realFetch = globalThis.fetch;
const requested = [];
let assets;

const clear = async () => {
  for (const key of [
    "settings:assets",
    "asset:cache-config",
    "asset:widget.js",
    "asset:floating.js",
    "asset:cap_wasm_bg.wasm",
    "asset:cap_wasm.js",
    "asset:hashwx.wasm",
    KEY,
  ])
    await db.del(key);
};

beforeAll(async () => {
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    return new Response(`body of ${url}`, {
      status: String(url).endsWith("hashwx.wasm") ? 404 : 200,
    });
  };
  assets = await import(`../src/assets.js?test=${process.pid}`);
  await clear();
  await db.set(
    "settings:assets",
    JSON.stringify({ enabled: true, widget: "0.1.1", wasm: "0.0.1" }),
  );
  await assets.loadAssetSettings();
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await clear();
});

test("pako is downloaded from the URL the widget uses and served", async () => {
  const widget = readFileSync(
    join(import.meta.dir, "../../widget/src/src/cap.js"),
    "utf8",
  );
  const [url] = widget.match(/https:[^"]+pako_inflate\.min\.js/);
  await assets.refreshAssets();
  expect(requested).toContain(url);
  expect((await assets.assetStatus()).cached.hashwx).toBe(false);

  const served = await assets.assetsServer.handle(
    new Request("http://localhost/assets/pako_inflate.min.js"),
  );
  expect(served.status).toBe(200);
  expect(served.headers.get("content-type")).toContain("text/javascript");
  expect(await served.text()).toBe(`body of ${url}`);
});

test("a cache from before pako was served downloads it, then stays put", async () => {
  requested.length = 0;
  await assets.refreshAssets();
  expect(requested).toEqual([]);
  await db.del(KEY);
  await assets.refreshAssets();
  expect(await db.exists(KEY)).toBeTruthy();
  const { length } = requested;
  await assets.refreshAssets();
  expect(requested.length).toBe(length);
});

const NOW = Date.UTC(2026, 11, 27);
const HOUR = 60 * 60 * 1000;
const npm = {};
const publish = (name, version, hoursAgo, extra = {}) => {
  npm[name] = { version, at: NOW - hoursAgo * HOUR, ...extra };
};
const fakeNpm = async (url) => {
  requested.push(String(url));
  const { hostname, pathname } = new URL(url);
  if (hostname !== "registry.npmjs.org")
    return new Response(`body of ${url}`, { status: npm.broken ? 500 : 200 });
  if (npm.offline) throw new Error("offline");
  const { version, at, deprecated } = npm[pathname.match(/widget|wasm/)[0]];
  return Response.json(
    pathname.endsWith("dist-tags")
      ? { latest: version }
      : {
          time: { [version]: new Date(at).toISOString() },
          versions: { [version]: { deprecated } },
        },
  );
};
const have = { widget: "0.1.69", wasm: "0.0.8" };

describe("automatic updates", () => {
  beforeEach(async () => {
    globalThis.fetch = fakeNpm;
    setSystemTime(new Date(NOW));
    npm.offline = false;
    npm.broken = false;
    publish("widget", "0.1.69", 200);
    publish("wasm", "0.0.8", 2000);
    await clear();
    await db.set("settings:assets", JSON.stringify({ enabled: true, ...have }));
    await assets.loadAssetSettings();
    requested.length = 0;
  });

  afterAll(() => setSystemTime());

  test("nothing newer means no update and no full lookups", async () => {
    expect(await assets.findUpdate(have, NOW)).toBe(null);
    expect(requested.every((u) => u.endsWith("dist-tags"))).toBe(true);
  });

  test("a release waits a day, and a newer one starts the wait again", async () => {
    publish("widget", "0.1.70", 23);
    expect(await assets.findUpdate(have, NOW)).toMatchObject({
      widget: "0.1.70",
      ready: false,
    });
    publish("widget", "0.1.71", 1);
    const next = await assets.findUpdate(have, NOW);
    expect(next).toMatchObject({ widget: "0.1.71", ready: false });
    expect(next.due).toBe(NOW + 23 * HOUR);
    expect((await assets.findUpdate(have, next.due)).ready).toBe(true);
  });

  test("the widget waits for a WebAssembly release that isn't a day old", async () => {
    publish("widget", "0.1.70", 48);
    publish("wasm", "0.0.9", 2);
    expect((await assets.findUpdate(have, NOW)).ready).toBe(false);
  });

  test("versions compare as numbers and never go down", async () => {
    publish("widget", "0.1.100", 48);
    expect((await assets.findUpdate(have, NOW)).widget).toBe("0.1.100");
    publish("widget", "0.1.9", 48);
    expect(await assets.findUpdate(have, NOW)).toBe(null);
  });

  test("deprecated and preview releases are skipped", async () => {
    publish("widget", "0.1.70", 48, { deprecated: "broken" });
    expect(await assets.findUpdate(have, NOW)).toBe(null);
    publish("widget", "0.1.70-beta.1", 48);
    expect(await assets.findUpdate(have, NOW)).toBe(null);
  });

  test("a release that can break things is never installed by itself", async () => {
    for (const [from, to, installs] of [
      ["0.1.69", "0.1.70", true],
      ["0.1.69", "0.2.0", false],
      ["0.1.69", "0.10.0", false],
      ["0.1.69", "1.0.0", false],
      ["1.0.0", "1.2.0", true],
      ["1.2.0", "2.0.0", false],
      ["1.2.0", "10.0.0", false],
    ]) {
      publish("widget", to, 48);
      const next = await assets.findUpdate({ ...have, widget: from }, NOW);
      expect(next?.widget ?? from).toBe(installs ? to : from);
    }
    publish("widget", "0.2.0", 48);
    publish("wasm", "0.0.9", 48);
    await assets.updateAssets({ check: true });
    expect(await assets.assetStatus()).toMatchObject({
      widget: "0.1.69",
      wasm: "0.0.9",
    });
  });

  test("a server saved before the setting existed updates by itself", async () => {
    publish("widget", "0.1.70", 25);
    expect((await assets.assetStatus()).autoUpdate).toBe(true);
    await assets.updateAssets();
    const status = await assets.assetStatus();
    expect(status.widget).toBe("0.1.70");
    expect(status.cached.widget).toBe("0.1.70");
    expect(JSON.parse(await db.get("settings:assets")).widget).toBe("0.1.70");
  });

  test("a waiting release shows up without being installed", async () => {
    publish("widget", "0.1.70", 5);
    await assets.updateAssets();
    const status = await assets.assetStatus();
    expect(status.cached.widget).toBe("0.1.69");
    expect(status.waiting).toEqual({
      widget: "0.1.70",
      wasm: "0.0.8",
      due: NOW + 19 * HOUR,
    });
    await assets.refreshAssets({ force: true });
    expect((await assets.assetStatus()).waiting.widget).toBe("0.1.70");
  });

  test("npm is asked once an hour", async () => {
    await assets.updateAssets();
    requested.length = 0;
    await assets.updateAssets();
    expect(requested).toEqual([]);
    setSystemTime(new Date(NOW + HOUR));
    await assets.updateAssets();
    expect(requested.length).toBe(2);
  });

  test("a failed download keeps the old files and version", async () => {
    await assets.updateAssets();
    publish("widget", "0.1.70", 48);
    npm.broken = true;
    await assets.updateAssets({ check: true });
    const status = await assets.assetStatus();
    expect(status.widget).toBe("0.1.69");
    expect(status.cached.widget).toBe("0.1.69");
    expect(status.error).toContain("500");
    expect(await db.get("asset:widget.js")).toContain("widget@0.1.69");
  });

  test("npm being down still downloads the current version", async () => {
    npm.offline = true;
    await assets.updateAssets();
    expect((await assets.assetStatus()).cached.widget).toBe("0.1.69");
  });

  test("turning it off or naming a version stops updates", async () => {
    publish("widget", "0.1.70", 48);
    const off = await assets.saveAssetSettings({ widget: "0.1.60" });
    expect(off.settings.autoUpdate).toBe(false);
    await assets.updateAssets();
    expect((await assets.assetStatus()).widget).toBe("0.1.60");
    expect(requested.some((u) => u.includes("registry"))).toBe(false);
    const on = await assets.saveAssetSettings({
      autoUpdate: true,
      widget: "0.1.60",
    });
    expect(on.settings.autoUpdate).toBe(true);
    expect(
      (await assets.saveAssetSettings({ enabled: false })).settings.autoUpdate,
    ).toBe(true);
  });

  test("the dashboard is told how long updates have been off", async () => {
    expect(assets.manualWidget()).toBe(null);
    await assets.saveAssetSettings({ autoUpdate: false, widget: "0.0.1" });
    expect(assets.manualWidget()).toEqual({
      since: NOW,
      version: "0.0.1",
      newer: assets.BUILT_WITH.widget,
    });
    setSystemTime(new Date(NOW + 5 * HOUR));
    await assets.saveAssetSettings({ widget: assets.BUILT_WITH.widget });
    await assets.loadAssetSettings();
    expect(assets.manualWidget()).toMatchObject({ since: NOW, newer: null });
    await assets.saveAssetSettings({ enabled: false });
    expect(assets.manualWidget()).toBe(null);
    await assets.saveAssetSettings({ enabled: true, autoUpdate: true });
    expect(assets.manualWidget()).toBe(null);
  });
});
