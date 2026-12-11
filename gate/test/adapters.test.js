import { describe, expect, test } from "bun:test";
import http from "node:http";
import { Elysia } from "elysia";
import express from "express";
import Fastify from "fastify";
import { createApp, eventHandler, toNodeListener } from "h3";
import { Hono } from "hono";
import Koa from "koa";
import {
  astro,
  elysia,
  hono,
  nextjs,
  sveltekit,
  withCapGate,
} from "../src/adapters/fetch.js";
import { capGate, fastify, h3, koa } from "../src/adapters/node.js";
import { capGateWorker } from "../src/worker.js";
import { solve, UA } from "./helpers.js";

const options = {
  secret: "test-secret-0123456789abcdef-0123",
  instrumentation: false,
  difficulty: 32,
};

const flow = async (base) => {
  const page = await fetch(`${base}/dash`, {
    headers: { "user-agent": UA, accept: "text/html" },
  });
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("<cap-widget");
  const pub = await (
    await fetch(`${base}/.cap/api/challenge`, {
      method: "POST",
      headers: { "user-agent": UA },
    })
  ).json();
  const redeem = await fetch(`${base}/.cap/api/redeem`, {
    method: "POST",
    headers: { "user-agent": UA, "content-type": "application/json" },
    body: JSON.stringify(await solve(pub)),
  });
  expect(redeem.status).toBe(200);
  const cookie = redeem.headers.get("set-cookie").split(";")[0];
  const after = await fetch(`${base}/dash`, {
    headers: { "user-agent": UA, cookie },
  });
  expect(await after.text()).toBe("app:/dash");
};

const listen = (server) =>
  new Promise((r) =>
    server.listen(0, "127.0.0.1", () =>
      r(`http://127.0.0.1:${server.address().port}`),
    ),
  );

describe("adapters", () => {
  test("express", async () => {
    const app = express();
    app.use(express.json());
    app.use(capGate(options));
    app.get("/dash", (req, res) => res.send(`app:${req.path}`));
    const server = http.createServer(app);
    await flow(await listen(server));
    server.close();
  });

  test("plain node http", async () => {
    const gate = capGate(options);
    const server = http.createServer((req, res) =>
      gate(req, res, () => res.end(`app:${req.url}`)),
    );
    await flow(await listen(server));
    server.close();
  });

  test("Bun.serve with withCapGate", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: withCapGate(
        (r) => new Response(`app:${new URL(r.url).pathname}`),
        options,
      ),
    });
    await flow(`http://127.0.0.1:${server.port}`);
    server.stop(true);
  });

  test("Hono", async () => {
    const app = new Hono();
    app.use(hono(options));
    app.get("/dash", (c) => c.text("app:/dash"));
    const server = Bun.serve({ port: 0, fetch: app.fetch });
    await flow(`http://127.0.0.1:${server.port}`);
    server.stop(true);
  });

  test("Elysia", async () => {
    const app = new Elysia()
      .onRequest(elysia(options))
      .get("/dash", () => "app:/dash")
      .listen(0);
    await flow(`http://127.0.0.1:${app.server.port}`);
    app.stop(true);
  });

  test("Fastify", async () => {
    const app = Fastify();
    await app.register(fastify(options));
    app.get("/dash", async () => "app:/dash");
    const base = await app.listen({ port: 0, host: "127.0.0.1" });
    await flow(base);
    await app.close();
  });

  test("Koa", async () => {
    const app = new Koa();
    app.use(koa(options));
    app.use((ctx) => {
      ctx.body = `app:${ctx.path}`;
    });
    const server = http.createServer(app.callback());
    await flow(await listen(server));
    server.close();
  });

  test("h3", async () => {
    const app = createApp();
    app.use(eventHandler(h3(options)));
    app.use(eventHandler((e) => `app:${e.path}`));
    const server = http.createServer(toNodeListener(app));
    await flow(await listen(server));
    server.close();
  });

  test("SvelteKit handle hook", async () => {
    const handle = sveltekit(options);
    const server = Bun.serve({
      port: 0,
      fetch: (request) =>
        handle({
          event: { request, getClientAddress: () => "127.0.0.1" },
          resolve: (e) =>
            new Response(`app:${new URL(e.request.url).pathname}`),
        }),
    });
    await flow(`http://127.0.0.1:${server.port}`);
    server.stop(true);
  });

  test("Astro middleware", async () => {
    const onRequest = astro(options);
    const server = Bun.serve({
      port: 0,
      fetch: (request) =>
        onRequest(
          { request, clientAddress: "127.0.0.1" },
          async () => new Response(`app:${new URL(request.url).pathname}`),
        ),
    });
    await flow(`http://127.0.0.1:${server.port}`);
    server.stop(true);
  });

  test("Next.js middleware", async () => {
    const middleware = nextjs(options);
    const server = Bun.serve({
      port: 0,
      fetch: async (request) =>
        (await middleware(request)) ??
        new Response(`app:${new URL(request.url).pathname}`),
    });
    await flow(`http://127.0.0.1:${server.port}`);
    server.stop(true);
  });

  test("Cloudflare Worker entry with a handler", async () => {
    const worker = capGateWorker(
      options,
      (request) => new Response(`app:${new URL(request.url).pathname}`),
    );
    const server = Bun.serve({
      port: 0,
      fetch: (request) => worker.fetch(request, {}),
    });
    await flow(`http://127.0.0.1:${server.port}`);
    server.stop(true);
  });

  test("Deno.serve", async () => {
    const deno = Bun.which("deno");
    if (!deno) return;
    const script = new URL("./fixtures/deno.js", import.meta.url).pathname;
    const proc = Bun.spawn([deno, "run", "-A", script], { stdout: "pipe" });
    const reader = proc.stdout.getReader();
    let out = "";
    while (!out.includes("\n"))
      out += new TextDecoder().decode((await reader.read()).value);
    await flow(out.trim());
    proc.kill();
  }, 60_000);
});
