import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";

if (!process.env.CAP_ASSETS_CHILD) {
  test("widget asset server", async () => {
    const child = Bun.spawn([process.execPath, "test", import.meta.path], {
      cwd: `${import.meta.dir}/..`,
      env: { ...process.env, CAP_ASSETS_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [code, out, err] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    if (code !== 0) console.error(out, err);
    expect(code).toBe(0);
  });
} else {
  // The asset cache only needs a key/value store; a plain Map keeps these tests
  // independent of a running Valkey. Run in a child process because Bun module
  // mocks apply to the whole process.
  const store = new Map();
  const fakeDb = {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => {
      store.set(key, value);
    },
    exists: async (key) => store.has(key),
    del: async (key) => {
      store.delete(key);
    },
    getBuffer: async (key) => store.get(key) ?? null,
  };

  mock.module("#db", () => ({
    db: fakeDb,
    incrWithTtl: async () => [1, 1],
  }));

  const assets = await import("../src/assets.js");
  const realFetch = globalThis.fetch;
  const SETTINGS = { enabled: true, widget: "0.1.69", wasm: "0.0.8" };
  const WASM_URL = "https://cdn.jsdelivr.net/npm/@cap.js/wasm@0.0.8";
  const HASHWX_URL = `${WASM_URL}/browser/hashwx.wasm`;
  const PAKO_URL =
    "https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako_inflate.min.js";

  beforeEach(async () => {
    store.clear();
    store.set("settings:assets", JSON.stringify(SETTINGS));
    await assets.loadAssetSettings();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  afterAll(() => {
    mock.restore();
  });

  function stubAssetsFetch({ missing = [] } = {}) {
    const fetchMock = mock(async (url) => {
      const href = String(url);
      if (missing.includes(href))
        return new Response("Not found", { status: 404 });
      return new Response(`body:${href}`, { status: 200 });
    });
    globalThis.fetch = fetchMock;
    return fetchMock;
  }

  describe("widget asset server", () => {
    test("downloads and serves pako alongside the widget files", async () => {
      const fetchMock = stubAssetsFetch();
      await assets.refreshAssets({ force: true });

      const urls = fetchMock.mock.calls.map(([url]) => String(url));
      expect(urls).toContain(PAKO_URL);
      expect(store.get("asset:pako_inflate.min.js")).toBeInstanceOf(Buffer);
      expect(
        Buffer.from(store.get("asset:pako_inflate.min.js")).toString(),
      ).toBe(`body:${PAKO_URL}`);

      const response = await assets.assetsServer.handle(
        new Request("http://localhost/assets/pako_inflate.min.js"),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/javascript");
      expect(response.headers.get("cache-control")).toContain("public");
      expect(await response.text()).toBe(`body:${PAKO_URL}`);
    });

    test("fetches pako when an existing cache predates it", async () => {
      store.set("asset:widget.js", Buffer.from("old widget"));
      store.set(
        "asset:cache-config",
        JSON.stringify({
          lastUpdate: Date.now(),
          versions: { widget: SETTINGS.widget, wasm: SETTINGS.wasm },
          hashwx: true,
        }),
      );
      const fetchMock = stubAssetsFetch();

      await assets.refreshAssets();

      expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
        PAKO_URL,
      );
      expect(store.has("asset:pako_inflate.min.js")).toBe(true);
    });

    test("keeps hashwx status false when only hashwx is missing", async () => {
      const fetchMock = stubAssetsFetch({ missing: [HASHWX_URL] });

      await assets.refreshAssets({ force: true });

      expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
        PAKO_URL,
      );
      expect(store.has("asset:hashwx.wasm")).toBe(false);
      expect(store.has("asset:pako_inflate.min.js")).toBe(true);
      expect(JSON.parse(store.get("asset:cache-config")).hashwx).toBe(false);
    });
  });
}
