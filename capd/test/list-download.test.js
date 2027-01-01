import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip(`list downloads skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `list-download-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-list-download-${process.pid}-${Date.now()}`;

  await (await import("../src/events/index.js")).initEvents();
  const { createApp } = await import("../src/app.js");
  const lists = await import("../src/policy/lists.js");
  const { db } = await import("../src/db.js");
  const { getServerSettings } = await import("../src/server-settings.js");
  const app = createApp({}, { docs: false });
  const realFetch = globalThis.fetch;
  const FEED = "https://203.0.114.7/bots.json";
  const HOUR = 3_600_000;
  const crawler = (...prefixes) =>
    JSON.stringify({
      creationTime: "2026-12-30T00:00:00",
      prefixes: prefixes.map((p) =>
        p.includes(":") ? { ipv6Prefix: p } : { ipv4Prefix: p },
      ),
    });
  let admin;
  let siteKey;
  let asked = [];
  let answer;

  const send = async (method, path, body) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(admin && { Authorization: admin }),
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const wipe = async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  };
  const values = async (id) =>
    (await lists.getList(id)).items.map((i) => i.value).sort();
  const create = (extra) =>
    send("POST", "/server/lists", {
      name: "Search engines",
      kind: "ip",
      project: siteKey,
      url: FEED,
      ...extra,
    });

  beforeEach(async () => {
    await wipe();
    getServerSettings().webhookAllowPrivate = false;
    admin = null;
    const { json } = await send("POST", "/auth/login", {
      admin_key: process.env.ADMIN_KEY,
    });
    admin = `Bearer ${btoa(
      JSON.stringify({ token: json.session_token, hash: json.hashed_token }),
    )}`;
    siteKey = (
      await send("POST", "/server/keys", { name: "Shop", level: "balanced" })
    ).json.siteKey;
    asked = [];
    answer = () =>
      new Response(crawler("66.249.64.0/27", "2001:4860:4801:10::/64"));
    globalThis.fetch = async (url) => {
      asked.push(String(url));
      return answer();
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  afterAll(wipe);

  describe("reading a file", () => {
    test("takes crawler JSON, other JSON and text", () => {
      expect(
        lists.parseDownload(
          crawler("66.249.64.0/27", "52.142.26.175/32", "2001:4860::/32"),
          "ip",
        ),
      ).toEqual([
        "cidr:66.249.64.0/27",
        "ip:52.142.26.175",
        expect.stringMatching(/^cidr:2001:4860:/),
      ]);
      expect(lists.parseDownload('["198.51.100.4"]', "ip")).toEqual([
        "ip:198.51.100.4",
      ]);
      expect(
        lists.parseDownload(
          "# note\n198.51.100.4 # one\r\n; x\n198.51.100.0/24 ; SBL1\n198.51.100.4",
          "ip",
        ),
      ).toEqual(["ip:198.51.100.4", "cidr:198.51.100.0/24"]);
    });

    test("follows what the list holds", () => {
      expect(lists.parseDownload("64500", "asn")).toEqual(["asn:64500"]);
      expect(lists.parseDownload("AS64500\n64501", "asn")).toEqual([
        "asn:64500",
        "asn:64501",
      ]);
      expect(lists.parseDownload("Example.com", "email_domain")).toEqual([
        "email_domain:example.com",
      ]);
      expect(
        lists.parseDownload(
          "198.51.100.4\nAS64500\ncountry:pt\nexample.com",
          "mixed",
        ),
      ).toEqual([
        "ip:198.51.100.4",
        "asn:64500",
        "country:PT",
        "email_domain:example.com",
      ]);
    });

    test("drops web pages and ranges that cover most of the internet", () => {
      expect(lists.parseDownload("<html>Sign in</html>", "ua")).toEqual([]);
      expect(lists.parseDownload("0.0.0.0/0\n::/0\n1.0.0.0/7", "ip")).toEqual(
        [],
      );
      expect(lists.parseDownload('{"error":"no"}', "ip")).toEqual([]);
    });
  });

  test("creates a list from a URL and matches it", async () => {
    const made = await create({ hours: 6 });
    expect(made.json).toMatchObject({ success: true, downloaded: 2 });
    const list = (await send("GET", `/server/lists/${made.json.id}`)).json;
    expect(list).toMatchObject({ url: FEED, hours: 6 });
    expect(list.items.every((i) => i.downloaded)).toBe(true);
    expect(await lists.matchList(made.json.id, { ip: "66.249.64.9" })).toBe(
      "cidr:66.249.64.0/27",
    );
    const page = await send(
      "GET",
      `/server/keys/${siteKey}/lists/${made.json.id}`,
    );
    expect(page.json).toMatchObject({ url: FEED, hours: 6 });
    expect(page.json.rows[0].downloaded).toBe(true);
  });

  test("creates nothing when the download fails", async () => {
    answer = () => new Response("gone", { status: 404 });
    const made = await create();
    expect(made.status).toBe(400);
    expect(made.json).toMatchObject({
      field: "url",
      error: "Couldn't download the list: 203.0.114.7 answered 404.",
    });
    for (const url of [
      "https://127.0.0.1/list.txt",
      "https://169.254.169.254/",
      "http://203.0.114.7/list.txt",
    ])
      expect((await create({ url })).json.error).toContain("the address");
    expect(asked).toEqual([FEED]);
    expect((await send("GET", "/server/lists")).json).toEqual([]);
  });

  test("a refresh replaces only what it downloaded", async () => {
    const { id } = (await create()).json;
    await lists.addItems(id, [
      { kind: "ip", value: "198.51.100.4", note: "Office" },
      { kind: "cidr", value: "66.249.64.0/27" },
    ]);
    answer = () => new Response(crawler("157.55.39.0/24"));
    const res = await send("POST", `/server/lists/${id}/refresh`);
    expect(res.json).toMatchObject({ success: true, added: 1, removed: 1 });
    expect(await values(id)).toEqual([
      "157.55.39.0/24",
      "198.51.100.4",
      "66.249.64.0/27",
    ]);
  });

  test("an entry you change becomes yours", async () => {
    const { id } = (await create()).json;
    await lists.updateItems(id, [
      { kind: "cidr", value: "66.249.64.0/27", note: "Keep" },
    ]);
    answer = () => new Response(crawler("157.55.39.0/24"));
    await lists.refreshList(id);
    expect(await values(id)).toEqual(["157.55.39.0/24", "66.249.64.0/27"]);
  });

  test("a broken download keeps the old entries and says why", async () => {
    const { id } = (await create()).json;
    const before = await values(id);
    for (const broken of [
      () => new Response("", { status: 503 }),
      () => new Response("<html>Sign in</html>"),
      () => new Response(crawler()),
    ]) {
      answer = broken;
      const res = await send("POST", `/server/lists/${id}/refresh`);
      expect(res.status).toBe(502);
      expect(await values(id)).toEqual(before);
    }
    expect((await lists.getList(id)).problem).toContain("sent nothing");
    answer = () => new Response(crawler("157.55.39.0/24"));
    await lists.refreshList(id);
    expect(await lists.getList(id)).not.toHaveProperty("problem");
  });

  test("downloads again when it's due, and an hour after a failure", async () => {
    const { id } = (await create({ hours: 6 })).json;
    await send("POST", "/server/lists", { name: "Mine", project: siteKey });
    expect(await lists.refreshDueLists()).toEqual([]);
    expect(await lists.refreshDueLists(Date.now() + 5 * HOUR)).toEqual([]);
    answer = () => new Response("", { status: 500 });
    expect(await lists.refreshDueLists(Date.now() + 6 * HOUR + 1)).toEqual([
      id,
    ]);
    expect(await lists.refreshDueLists()).toEqual([]);
    expect(await lists.refreshDueLists(Date.now() + HOUR + 1)).toEqual([id]);
  });

  test("changing the URL swaps the entries, and removing it keeps them", async () => {
    const { id } = (await create()).json;
    answer = () => new Response("198.51.100.0/24");
    const url = "https://203.0.114.8/ips.txt";
    expect(
      (await send("PUT", `/server/lists/${id}`, { url, hours: 168 })).json
        .success,
    ).toBe(true);
    expect(await values(id)).toEqual(["198.51.100.0/24"]);
    expect(await lists.getList(id)).toMatchObject({ url, hours: 168 });

    answer = () => new Response("", { status: 404 });
    const bad = await send("PUT", `/server/lists/${id}`, { url: FEED });
    expect(bad.status).toBe(400);
    expect((await lists.getList(id)).url).toBe(url);

    await send("PUT", `/server/lists/${id}`, { url: "" });
    const kept = await lists.getList(id);
    expect(kept).not.toHaveProperty("url");
    expect(kept.items).toHaveLength(1);
    expect(kept.items[0]).not.toHaveProperty("downloaded");
  });

  test("lists Cap manages can't download", async () => {
    const id = await lists.ensureKeyBlocklist(siteKey);
    const res = await send("PUT", `/server/lists/${id}`, { url: FEED });
    expect(res.status).toBe(400);
    expect(asked).toEqual([]);
  });
}
