import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const [file, out] = process.argv.slice(2);

const blank = () =>
  new Proxy(() => {}, {
    get: (_, name) => {
      if (name === Symbol.toPrimitive) return () => "";
      return name === "then" ? undefined : blank();
    },
    apply: () => blank(),
    construct: () => blank(),
  });

const store = {
  getItem: (name) => (name === "cap_auth" ? "{}" : null),
  setItem() {},
  removeItem() {},
};

const browser = {
  localStorage: store,
  sessionStorage: store,
  location: new URL("http://localhost/#/keys/first/activity"),
  history: { state: null, replaceState() {}, pushState() {} },
  innerWidth: 1440,
  innerHeight: 900,
  addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  fetch: () => new Promise(() => {}),
  document: {
    baseURI: "http://localhost/",
    cookie: "",
    documentElement: blank(),
    head: blank(),
    body: blank(),
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => blank(),
    addEventListener() {},
  },
};

for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
globalThis.window = globalThis;

const { draw } = await import(pathToFileURL(file).href);
await writeFile(out, await draw());
process.exit(0);
