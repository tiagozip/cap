import { afterAll, beforeEach, describe, expect, test } from "bun:test";

const saved = [
  "fetch",
  "document",
  "localStorage",
  "location",
  "WebSocket",
  "requestAnimationFrame",
].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
const put = (name, value) =>
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });

const store = new Map();
let calls = [];
let urls = [];
let version = 1;
let status = 200;
let hold = null;
let clock = 1;

const signIn = (token) =>
  store.set("cap_auth", JSON.stringify({ token, hash: "h" }));

const tab = Object.assign(new EventTarget(), {
  baseURI: "http://cap.test/",
  visibilityState: "visible",
  hidden: false,
  cookie: "",
});
put("document", tab);
let socket;
put(
  "WebSocket",
  class {
    constructor() {
      socket = this;
    }
    send() {}
    close() {}
  },
);
put("$state", (value) => value);
put("requestAnimationFrame", (run) => setTimeout(run));
put("location", { reload: () => {} });
put("localStorage", {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
});
put("fetch", async (target, { method = "GET", signal } = {}) => {
  const path = new URL(target).pathname.replace("/server", "");
  calls.push(`${method} ${path}`);
  urls.push(target.replace("http://cap.test/server", ""));
  const answer = {
    path,
    version,
    range: { from: clock, to: clock, bucket: 1 },
  };
  await hold;
  signal?.throwIfAborted();
  return Response.json(answer, { status });
});

const { api, liveEvents } = await import("../dashboard/src/lib/api.js");
const { arrive, forget, onNewer, prepare, prepareAll, recheck, watchReuse } =
  await import("../dashboard/src/lib/ahead.js");

const { firstVisit } = await import("../src/first-visit.js");

afterAll(async () => {
  await Bun.sleep(3200);
  for (const [name, was] of saved) {
    if (was) Object.defineProperty(globalThis, name, was);
    else delete globalThis[name];
  }
}, 6000);

const page = (tab, siteKey = "a") => ({ view: "key", siteKey, tab });
const visit = async (route) => {
  arrive(route);
  return api("GET", `/keys/${route.siteKey}/${route.tab}`);
};

beforeEach(async () => {
  hold = null;
  clock = 1;
  status = 200;
  version = 1;
  signIn("one");
  forget();
  await visit(page("events"));
  await visit(page("bots"));
  calls = [];
});

describe("pages readied before the click", () => {
  test("a pointed page is read once and used by the visit", async () => {
    prepare(page("events"));
    expect(calls).toEqual(["GET /keys/a/events"]);
    expect((await visit(page("events"))).version).toBe(1);
    expect(calls).toHaveLength(1);
    version = 2;
    await Bun.sleep(20);
    expect((await api("GET", "/keys/a/events")).version).toBe(2);
  });

  test("two parts of a page that ask for the same thing share one read", async () => {
    prepare(page("events"));
    await visit(page("events"));
    await api("GET", "/keys/a/events");
    expect(calls).toHaveLength(1);
  });

  test("an explore query is a read, so it can be readied and drops nothing", async () => {
    const route = page("explore");
    const ask = () =>
      api("POST", "/keys/a/explore", { range: "7d", groupBy: null });
    arrive(route);
    await ask();
    arrive(page("events"));
    calls = [];
    prepare(route);
    prepare(page("bots"));
    expect(calls).toEqual(["POST /keys/a/explore", "GET /keys/a/bots"]);
    arrive(route);
    await ask();
    expect((await visit(page("bots"))).path).toBe("/keys/a/bots");
    expect(calls).toHaveLength(2);
  });

  test("a change throws away what was read before it", async () => {
    prepare(page("events"));
    version = 2;
    await api("PUT", "/keys/a/config", {});
    expect((await visit(page("events"))).version).toBe(2);
  });

  test("a read started while a change is saving is thrown away", async () => {
    let release;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    const change = api("PUT", "/keys/a/config", {});
    prepare(page("events"));
    version = 2;
    release();
    await change;
    expect((await visit(page("events"))).version).toBe(2);
  });

  test("another key gets its own answer", async () => {
    prepare(page("events", "b"));
    expect(calls).toEqual(["GET /keys/b/events"]);
    expect((await visit(page("events", "b"))).path).toBe("/keys/b/events");
    expect((await visit(page("events", "a"))).path).toBe("/keys/a/events");
  });

  test("a page still open never uses an answer readied for another", async () => {
    prepare(page("events"));
    version = 2;
    expect((await api("GET", "/keys/a/events")).version).toBe(2);
  });

  test("another session never sees the previous answer", async () => {
    prepare(page("events"));
    signIn("two");
    version = 2;
    expect((await visit(page("events"))).version).toBe(2);
  });

  test("a failed read is asked again", async () => {
    status = 500;
    prepare(page("events"));
    await Bun.sleep(0);
    status = 200;
    expect((await visit(page("events"))).version).toBe(1);
    expect(calls).toHaveLength(2);
  });

  test("every page readied at once is there for its own visit", async () => {
    await visit(page("lists"));
    calls = [];
    await prepareAll([page("events"), page("bots"), page("lists")]);
    expect(calls).toEqual(["GET /keys/a/events", "GET /keys/a/bots"]);
    version = 2;
    expect((await visit(page("events"))).version).toBe(1);
    expect((await visit(page("bots"))).version).toBe(1);
    expect(calls).toHaveLength(2);
    await Bun.sleep(20);
    expect((await api("GET", "/keys/a/bots")).version).toBe(2);
  });

  test("a page never visited before is readied from what it starts with", async () => {
    prepare(page("review", "c"));
    expect(calls).toEqual([
      "GET /keys/c/panels",
      "GET /keys/c/custom-signals",
      "GET /keys/c/review",
    ]);
  });

  test("a filtered link reads what the filtered page asks for", async () => {
    await api("GET", "/keys/a/rules");
    await api("GET", "/policy/catalog");
    arrive(page("lists"));
    urls = [];
    const route = {
      ...page("events"),
      query: "range=7d&f=country:PT&f=outcome:block",
    };
    prepare(route);
    const asked = [
      "/keys/a/events?range=7d&f=country%3APT&f=outcome%3Ablock&limit=60",
      "/keys/a/analytics?range=7d&f=country%3APT",
    ];
    expect(urls).toEqual(asked);
    arrive(route);
    for (const path of asked) await api("GET", path);
    expect(urls).toEqual(asked);
    prepare({ ...page("users"), query: "preset=risky" });
    expect(urls.at(-1)).toBe(
      "/keys/a/entities/user?range=7d&preset=risky&sort=risk&page=1&limit=100",
    );
  });

  test("every request the instance settings start with fits", async () => {
    urls = [];
    prepare({ view: "settings", section: null });
    expect(urls).toHaveLength(
      firstVisit({ name: "settings/", siteKey: null }).length - 1,
    );
    expect(urls).not.toContain("/policy/catalog");
  });

  test("secrets are never read ahead", async () => {
    arrive(page("events"));
    await api("GET", "/keys/a/events");
    await api("GET", "/keys/a/secret");
    arrive(page("bots"));
    calls = [];
    prepare(page("events"));
    expect(calls).toEqual(["GET /keys/a/events"]);
  });
});

describe("going back", () => {
  const back = (route) => {
    arrive(route, true);
    return api("GET", `/keys/${route.siteKey}/${route.tab}`);
  };

  const follow = () => {
    const seen = [];
    const stop = watchReuse((found) => seen.push(found));
    return { seen, stop };
  };

  test("the last answer is shown at once and then read again", async () => {
    const { seen, stop } = follow();
    version = 2;
    expect((await back(page("events"))).version).toBe(1);
    expect(calls).toEqual([]);
    await Bun.sleep(90);
    expect(calls).toEqual(["GET /keys/a/events"]);
    expect(seen).toEqual(["newer"]);
    expect((await api("GET", "/keys/a/events")).version).toBe(2);
    expect(calls).toHaveLength(1);
    stop();
  });

  test("an identical answer changes nothing, clock aside", async () => {
    const { seen, stop } = follow();
    let loads = 0;
    const quit = onNewer(() => loads++);
    clock = 5;
    arrive(page("events"));
    await api("GET", "/keys/a/events");
    clock = 9;
    await back(page("events"));
    await Bun.sleep(90);
    expect(seen).toEqual(["same"]);
    expect(loads).toBe(0);
    quit();
    stop();
  });

  test("a page that listens loads the new answers itself", async () => {
    const { seen, stop } = follow();
    const got = [];
    const quit = onNewer(async () =>
      got.push((await api("GET", "/keys/a/events")).version),
    );
    version = 2;
    await back(page("events"));
    await Bun.sleep(90);
    expect(got).toEqual([2]);
    expect(seen).toEqual(["same"]);
    expect(calls).toHaveLength(1);
    quit();
    stop();
  });

  test("a failed second read is told and can be tried again", async () => {
    const { seen, stop } = follow();
    status = 500;
    await back(page("events"));
    await Bun.sleep(90);
    expect(seen).toEqual(["failed"]);
    status = 200;
    version = 2;
    await recheck();
    expect(seen).toEqual(["failed", "newer"]);
    stop();
  });

  test("leaving before the second read ends drops it", async () => {
    const { seen, stop } = follow();
    version = 2;
    await back(page("events"));
    arrive(page("bots"));
    await Bun.sleep(90);
    expect(seen).toEqual([]);
    stop();
  });

  test("a change during the second read asks once more", async () => {
    const { seen, stop } = follow();
    await back(page("events"));
    let release;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    await Bun.sleep(90);
    hold = null;
    await api("PUT", "/keys/a/config", {});
    version = 2;
    release();
    await Bun.sleep(90);
    expect(calls.filter((c) => c === "GET /keys/a/events")).toHaveLength(2);
    expect(seen).toEqual(["newer"]);
    stop();
  });

  test.each([
    "/keys",
    "/keys/a",
    "/keys/a/bots",
    "/keys/a/rules",
    "/keys/a/lists",
    "/keys/a/blocks",
    "/keys/a/entities/ip",
    "/keys/a/accounts/x",
    "/keys/a/accounts/x/trust",
    "/keys/a/events/x",
    "/keys/a/secret",
    "/settings/sessions",
    "/settings/apikeys",
    "/settings/cors",
  ])("%s is always asked for", async (path) => {
    arrive(page("events"));
    await api("GET", path);
    version = 2;
    arrive(page("events"), true);
    expect((await api("GET", path)).version).toBe(2);
  });

  test("a fresh visit always asks", async () => {
    version = 2;
    expect((await visit(page("events"))).version).toBe(2);
  });

  test("a change throws away every kept answer", async () => {
    await api("PUT", "/keys/a/config", {});
    version = 2;
    expect((await back(page("events"))).version).toBe(2);
  });

  test("a read that a change overtook is not kept", async () => {
    let release;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    const reading = visit(page("events"));
    await Bun.sleep(0);
    hold = null;
    await api("PUT", "/keys/a/config", {});
    release();
    await reading;
    version = 2;
    expect((await back(page("events"))).version).toBe(2);
  });

  test("another session and secrets are never kept", async () => {
    await api("GET", "/keys/a/secret");
    calls = [];
    arrive(page("events"), true);
    await api("GET", "/keys/a/secret");
    expect(calls).toHaveLength(1);
    signIn("two");
    version = 2;
    expect((await back(page("events"))).version).toBe(2);
  });
});

describe("reading ahead stays polite", () => {
  test("it stops for a while once the server says there are too many", async () => {
    status = 429;
    prepare(page("events"));
    await Bun.sleep(0);
    status = 200;
    forget();
    calls = [];
    prepare(page("events"));
    expect(calls).toEqual([]);
    expect((await visit(page("events"))).version).toBe(1);
  });
});

describe("live events", () => {
  const push = () => socket.onmessage({ data: '{"type":"events"}' });
  const show = (visible) => {
    tab.hidden = !visible;
    tab.dispatchEvent(new Event("visibilitychange"));
  };

  test("a hidden tab waits and catches up once when it is shown", () => {
    let told = 0;
    const stop = liveEvents("a", () => told++);
    push();
    expect(told).toBe(1);
    show(false);
    push();
    push();
    expect(told).toBe(1);
    show(true);
    expect(told).toBe(2);
    show(false);
    show(true);
    expect(told).toBe(2);
    stop();
  });
});
