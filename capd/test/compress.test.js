import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import { compressAnswers } from "../src/compress.js";

const rows = Array.from({ length: 200 }, (_, i) => ({ id: i, name: "row" }));
const app = new Elysia()
  .use(compressAnswers)
  .get("/server/rows", () => rows)
  .get("/server/small", () => ({ ok: true }))
  .get("/server/failed", ({ set }) => {
    set.status = 500;
    set.headers["x-kept"] = "yes";
    return { rows };
  })
  .get("/server/file", () => new Response("x".repeat(5000)))
  .get("/key/rows", () => rows)
  .post("/key/challenge", () => ({ rows }))
  .post("/key/redeem", () => ({ rows }))
  .post("/server/rows", () => rows);

const read = (path, encoding = "gzip, br", method = "GET") =>
  app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { "accept-encoding": encoding },
    }),
  );

test("large dashboard answers are sent as gzip", async () => {
  const res = await read("/server/rows");
  expect(res.headers.get("content-encoding")).toBe("gzip");
  expect(res.headers.get("vary")).toBe("Accept-Encoding");
  const bytes = await res.arrayBuffer();
  expect(bytes.byteLength).toBeLessThan(JSON.stringify(rows).length / 2);
  expect(JSON.parse(new TextDecoder().decode(Bun.gunzipSync(bytes)))).toEqual(
    rows,
  );
});

test("status and headers survive compression", async () => {
  const res = await read("/server/failed");
  expect(res.status).toBe(500);
  expect(res.headers.get("x-kept")).toBe("yes");
  expect(res.headers.get("content-encoding")).toBe("gzip");
});

test("everything else is sent as it is", async () => {
  for (const [path, encoding] of [
    ["/server/small"],
    ["/server/file"],
    ["/key/rows"],
    ["/server/rows", "identity"],
  ]) {
    const res = await read(path, encoding);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBeNull();
  }
});

test("a challenge is sent as gzip and other posts are not", async () => {
  const res = await read("/key/challenge", "gzip", "POST");
  expect(res.headers.get("content-encoding")).toBe("gzip");
  expect(
    JSON.parse(
      new TextDecoder().decode(Bun.gunzipSync(await res.arrayBuffer())),
    ),
  ).toEqual({ rows });
  for (const path of ["/key/redeem", "/server/rows"]) {
    const plain = await read(path, "gzip", "POST");
    expect(plain.headers.get("content-encoding")).toBeNull();
  }
});
