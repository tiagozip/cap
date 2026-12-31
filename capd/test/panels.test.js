import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";
import {
  linkUsers,
  readAnswer,
  readPanel,
  replaceNode,
  startingValues,
} from "../src/account/panel-tree.js";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch {}

describe("panel components", () => {
  test("keeps known components and drops everything else", () => {
    const { body, warnings } = readPanel({
      body: [
        { type: "text", text: "<b>hi</b>", onclick: "alert(1)" },
        { type: "script", text: "x" },
        { type: "constructor" },
        { type: "image", url: "javascript:alert(1)" },
        { type: "frame", url: "http://evil.example" },
        { type: "frame", url: "http://localhost:3000/x", height: 99_999 },
        { type: "input", name: "a" },
      ],
    });
    expect(body).toEqual([
      { type: "text", text: "<b>hi</b>" },
      {
        type: "frame",
        url: "http://localhost:3000/x",
        title: "Embedded page",
        height: 900,
      },
    ]);
    expect(warnings).toHaveLength(5);
  });

  test("caps depth and size", () => {
    let deep = [{ type: "text", text: "x" }];
    for (let i = 0; i < 20; i++) deep = [{ type: "row", items: deep }];
    expect(readPanel({ body: deep }).warnings[0]).toContain("6 levels");
    const wide = Array.from({ length: 5_000 }, () => ({ type: "divider" }));
    expect(readPanel({ body: wide }).body).toHaveLength(600);
  });

  test("reads modals, errors, updates and waits", () => {
    const { modal } = readAnswer({
      modal: {
        title: "Delete post",
        body: [{ type: "select", name: "why", options: ["spam"] }],
        submit: { action: "delete", label: "Delete post", style: "danger" },
      },
    });
    expect(modal.body[0].options).toEqual([{ value: "spam", label: "spam" }]);
    expect(modal.submit.style).toBe("danger");
    expect(readAnswer({ errors: { why: "Pick one" } }).errors).toEqual({
      why: "Pick one",
    });
    expect(readAnswer({ wait: 500 }).wait).toBe(30);
    expect(readAnswer({ update: { id: "p1", body: [] } }).update).toEqual({
      id: "p1",
      body: [],
    });
    expect(readAnswer({ body: [] }).body).toEqual([]);
    expect(readAnswer([]).error).toBeDefined();
  });

  test("reads forms, their values and inputs outside them", () => {
    const { body, warnings } = readPanel({
      refresh: 1,
      body: [
        { type: "radio", name: "x", label: "X", options: ["a"] },
        {
          type: "form",
          submit: { action: "save" },
          body: [
            {
              type: "checkboxes",
              name: "can",
              label: "Can",
              options: ["post", "chat"],
              values: ["post"],
            },
            { type: "slider", name: "max", label: "Max", max: 10, value: 99 },
            { type: "switch", name: "on", label: "On", on: true },
          ],
        },
        { type: "input", name: "y", label: "Y" },
      ],
    });
    expect(warnings).toHaveLength(2);
    expect(body).toHaveLength(1);
    expect(startingValues(body)).toEqual({});
    expect(startingValues(body[0].items)).toEqual({
      can: ["post"],
      max: "10",
      on: true,
    });
  });

  test("reads chart series and table row actions", () => {
    const { body } = readPanel({
      refresh: 30,
      body: [
        {
          type: "chart",
          kind: "line",
          series: ["Paid", "Refunded"],
          points: [
            { label: "Mon", values: [4, 1] },
            { label: "Tue", values: [2] },
          ],
        },
        { type: "chart", points: [{ label: "Mon", value: 3 }] },
        {
          type: "table",
          columns: ["ID"],
          rows: [
            { cells: ["1"], actions: [{ label: "Refund", action: "r" }] },
            ["2"],
          ],
        },
      ],
    });
    expect(body[0].points.map((p) => p.values)).toEqual([
      [4, 1],
      [2, 0],
    ]);
    expect(body[1].points[0].values).toEqual([3]);
    expect(body[2].acts).toBe(true);
    expect(body[2].rows[1].cells[0].text).toBe("2");
  });

  test("refuses unsafe links in every new component", () => {
    const url = "javascript:alert(1)";
    const { body } = readPanel({
      body: [
        { type: "video", url },
        { type: "audio", url },
        { type: "file", name: "x", url },
        { type: "gallery", items: [{ url }] },
        { type: "item", title: "x", url, image: url },
        { type: "user", user: "u1", avatar: url },
        { type: "timeline", items: [{ title: "x", url }] },
        { type: "facts", items: [{ label: "x", value: { image: url } }] },
      ],
    });
    expect(JSON.stringify(body)).not.toContain("javascript");
  });

  test("reads cards and hover cards, without inputs in them", () => {
    const { body, warnings } = readPanel({
      body: [
        {
          type: "card",
          title: "Order",
          url: "javascript:alert(1)",
          body: [
            {
              type: "item",
              title: "Lamp",
              hover: [
                { type: "user", user: "u1" },
                { type: "input", name: "x", label: "X" },
              ],
            },
          ],
        },
      ],
    });
    expect(warnings).toHaveLength(1);
    expect(body[0].url).toBeUndefined();
    expect(body[0].items[0].hover).toHaveLength(1);
    const [card] = linkUsers(body, () => "abc");
    expect(card.items[0].hover[0].account).toBe("abc");
  });

  test("links users wherever they appear", () => {
    const { body } = readPanel({
      body: [
        {
          type: "collapse",
          label: "Friends",
          body: [{ type: "user", user: "u1" }],
        },
        {
          type: "table",
          columns: ["Who"],
          rows: [[{ user: "u2" }]],
        },
      ],
    });
    const linked = linkUsers(body, (id) => (id === "u1" ? "abc" : null));
    expect(linked[0].items[0].account).toBe("abc");
    expect(linked[1].rows[0].cells[0].account).toBeNull();
  });

  test("replaces one component anywhere in the tree", () => {
    const { body } = readPanel({
      body: [
        {
          type: "tabs",
          items: [
            { label: "Posts", body: [{ type: "post", id: "p1", text: "a" }] },
          ],
        },
      ],
    });
    const [tabs] = replaceNode(body, "p1", [{ type: "text", text: "gone" }]);
    expect(tabs.items[0].body).toEqual([{ type: "text", text: "gone" }]);
  });
});

if (!redisAvailable) {
  test.skip(`panels skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `panels-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-panels-${process.pid}`;

  await (await import("../src/events/index.js")).initEvents();
  const { createApp } = await import("../src/app.js");
  const { saveServerSettings } = await import("../src/server-settings.js");
  const { db } = await import("../src/db.js");
  await saveServerSettings({ webhookAllowPrivate: true });
  const app = createApp({}, { docs: false });

  const call = async (method, path, body, auth) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(auth && { Authorization: auth }),
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };

  describe("panels over HTTP", () => {
    const got = [];
    let answer = () => ({ body: [{ type: "text", text: "hello" }] });
    let site;
    let admin;
    let base;
    let panel;
    let secret;
    let account;
    let sk;

    beforeAll(async () => {
      site = Bun.serve({
        port: 0,
        fetch: async (req) => {
          const raw = await req.text();
          got.push({
            raw,
            body: JSON.parse(raw),
            signature: req.headers.get("cap-signature"),
          });
          const out = answer(req);
          return out instanceof Response ? out : Response.json(out);
        },
      });
      const login = await call("POST", "/auth/login", {
        admin_key: process.env.ADMIN_KEY,
      });
      admin = `Bearer ${btoa(
        JSON.stringify({
          token: login.json.session_token,
          hash: login.json.hashed_token,
        }),
      )}`;
      const key = await call(
        "POST",
        "/server/keys",
        { level: "balanced", name: "A" },
        admin,
      );
      sk = key.json.siteKey;
      secret = key.json.secretKey;
      base = `/server/keys/${sk}`;
      await call(
        "PUT",
        `${base}/config`,
        { account: { enabled: true } },
        admin,
      );
    });

    afterAll(async () => {
      site.stop(true);
      const keys = await db.send("KEYS", ["*"]);
      if (keys.length) await db.send("DEL", keys);
    });

    const sync = (id) =>
      call("POST", `/${sk}/accounts/sync`, {
        secret,
        accounts: [{ id, label: "ana@example.com", name: "Ana" }],
      });

    test("creates a panel and shows its secret once", async () => {
      const bad = await call(
        "POST",
        `${base}/panels`,
        { name: "Posts", url: "ftp://x" },
        admin,
      );
      expect(bad.status).toBe(400);
      const made = await call(
        "POST",
        `${base}/panels`,
        { name: "Posts", url: `http://localhost:${site.port}/cap` },
        admin,
      );
      expect(made.json.secret).toMatch(/^cpsec_/);
      panel = { ...made.json.panel, secret: made.json.secret };
      const list = await call("GET", `${base}/panels`, null, admin);
      expect(list.json.panels).toHaveLength(1);
      expect(JSON.stringify(list.json)).not.toContain("sealed");
      expect(JSON.stringify(list.json)).not.toContain(panel.secret);
    });

    test("asks the site for a user with a signed request", async () => {
      await sync("user_42");
      account = (await db.send("KEYS", ["ach:*"]))
        .map((k) => k.split(":").at(-1))
        .at(0);
      expect(account).toMatch(/^[0-9a-f]{16}$/);
      const view = await call(
        "GET",
        `${base}/panels/${panel.id}/users/${account}?place=review`,
        null,
        admin,
      );
      expect(view.json.body).toEqual([{ type: "text", text: "hello" }]);
      const sent = got.at(-1);
      expect(sent.body.type).toBe("panel.view");
      expect(sent.body.user.id).toBe("user_42");
      expect(sent.body.place).toBe("review");
      const [, t, v1] = sent.signature.match(/^t=(\d+),v1=(.+)$/);
      expect(v1).toBe(
        createHmac("sha256", panel.secret)
          .update(`${t}.${sent.raw}`)
          .digest("hex"),
      );
    });

    test("stores the user ID encrypted", async () => {
      const [key] = await db.send("KEYS", ["acct:*"]);
      const uid = await db.hget(key.replace(/^panels-test-\d+:/, ""), "uid");
      expect(uid).toBeTruthy();
      expect(uid).not.toContain("user_42");
    });

    const press = (body, auth = admin) =>
      call(
        "POST",
        `${base}/panels/${panel.id}/users/${account}/actions`,
        { request: randomUUID(), action: "delete", ...body },
        auth,
      );

    test("sends a press, returns the answer and logs it", async () => {
      answer = () => ({
        toast: "Post deleted",
        update: { id: "p1", body: [] },
      });
      const r = await press({
        data: { post: "p1" },
        fields: { why: "spam" },
        label: "Delete post",
      });
      expect(r.json.toast.text).toBe("Post deleted");
      expect(got.at(-1).body.data).toEqual({ post: "p1" });
      expect(got.at(-1).body.reviewer.type).toBe("dashboard");
      await Bun.sleep(150);
      const log = await call("GET", `${base}/audit`, null, admin);
      expect(JSON.stringify(log.json)).toContain("Delete post");
    });

    test("API keys can't press buttons", async () => {
      const key = await call(
        "POST",
        "/server/settings/apikeys",
        { name: "bot" },
        admin,
      );
      const before = got.length;
      const r = await press({}, `Bot ${key.json.apiKey}`);
      expect(r.status).toBe(403);
      expect(got.length).toBe(before);
    });

    test("says what went wrong", async () => {
      answer = () => new Response("nope", { status: 500 });
      expect((await press({})).json.error).toContain("HTTP 500");
      answer = () => new Response("<html>");
      expect((await press({})).json.error).toContain("JSON");
      answer = () => new Response("x".repeat(300_000));
      expect((await press({})).json.error).toContain("256 KB");
      answer = () => Response.redirect("http://169.254.169.254/", 302);
      expect((await press({})).json.error).toContain("HTTP 302");
    });

    test("replaces the secret and deletes the panel", async () => {
      const changed = await call(
        "PUT",
        `${base}/panels/${panel.id}`,
        { newSecret: true, enabled: false },
        admin,
      );
      expect(changed.json.secret).not.toBe(panel.secret);
      expect((await press({})).status).toBe(404);
      await call("DELETE", `${base}/panels/${panel.id}`, null, admin);
      const list = await call("GET", `${base}/panels`, null, admin);
      expect(list.json.panels).toEqual([]);
    });
  });
}
