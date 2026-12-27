import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import { compressAnswers } from "../src/compress.js";

const html = `<!doctype html><head></head>${"<p>Cap</p>".repeat(500)}`;

const app = new Elysia()
  .use(compressAnswers)
  .get("/", ({ set }) => {
    set.headers["content-type"] = "text/html; charset=utf-8";
    set.headers["content-security-policy"] = "default-src 'self'";
    return html;
  })
  .get("/plain", () => html)
  .get("/server/rows", () => ({ rows: html }));

const ask = (path, headers = { "accept-encoding": "gzip" }) =>
  app.handle(new Request(`http://localhost${path}`, { headers }));

test("pages are gzipped and keep their headers", async () => {
  const res = await ask("/");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-encoding")).toBe("gzip");
  expect(res.headers.get("content-type")).toStartWith("text/html");
  expect(res.headers.get("content-security-policy")).toBe("default-src 'self'");
  const bytes = new Uint8Array(await res.arrayBuffer());
  expect(bytes.length).toBeLessThan(html.length / 5);
  expect(new TextDecoder().decode(Bun.gunzipSync(bytes))).toBe(html);
});

test("pages stay plain for a client that can't read gzip", async () => {
  const res = await ask("/", {});
  expect(res.headers.get("content-encoding")).toBeNull();
  expect(await res.text()).toBe(html);
});

test("other text is left alone and API answers are still gzipped", async () => {
  expect((await ask("/plain")).headers.get("content-encoding")).toBeNull();
  const res = await ask("/server/rows");
  expect(res.headers.get("content-encoding")).toBe("gzip");
  expect(res.headers.get("content-type")).toBe("application/json");
});
