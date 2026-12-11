import { Readable } from "node:stream";
import { createGate } from "../gate.js";

const HOST =
  /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*\.?|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

export const toRequest = (req, { withBody = true } = {}) => {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (k.startsWith(":")) continue;
    if (Array.isArray(v)) for (const x of v) headers.append(k, x);
    else if (v != null) headers.set(k, v);
  }
  const scheme = req.socket?.encrypted ? "https" : "http";
  const host = HOST.test(req.headers.host ?? "")
    ? req.headers.host
    : "localhost";
  const target = req.originalUrl ?? req.url;
  const url = `${scheme}://${host}${target.startsWith("/") ? target : `/${target}`}`;
  const hasBody = withBody && !["GET", "HEAD"].includes(req.method);
  if (hasBody && req.readableEnded && req.body !== undefined) {
    headers.delete("content-length");
    return new Request(url, {
      method: req.method,
      headers,
      body:
        typeof req.body === "string" || Buffer.isBuffer(req.body)
          ? req.body
          : JSON.stringify(req.body),
    });
  }
  return new Request(url, {
    method: req.method,
    headers,
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: hasBody ? "half" : undefined,
  });
};

export const sendResponse = async (res, response) => {
  const headers = {};
  for (const [k, v] of response.headers) if (k !== "set-cookie") headers[k] = v;
  const cookies = response.headers.getSetCookie();
  if (cookies.length) headers["set-cookie"] = cookies;
  res.writeHead(response.status, headers);
  if (!response.body) return res.end();
  for await (const chunk of response.body) res.write(chunk);
  res.end();
};

export const capGate = (options = {}) => {
  const ready = createGate(options);
  return async (req, res, next) => {
    try {
      const gate = await ready;
      const path = (req.originalUrl ?? req.url).split("?")[0];
      const request = toRequest(req, { withBody: gate.owns(path) });
      const response = await gate.handle(request, {
        ip: req.socket?.remoteAddress,
      });
      if (!response) return next?.();
      await sendResponse(res, response);
    } catch (e) {
      if (next) return next(e);
      res.statusCode = 500;
      res.end("Internal error");
    }
  };
};

export const fastify = (options = {}) => {
  const ready = createGate(options);
  const plugin = async (app) => {
    app.addHook("onRequest", async (request, reply) => {
      const gate = await ready;
      const req = request.raw;
      const path = req.url.split("?")[0];
      const response = await gate.handle(
        toRequest(req, { withBody: gate.owns(path) }),
        { ip: req.socket?.remoteAddress },
      );
      if (!response) return;
      reply.hijack();
      await sendResponse(reply.raw, response);
    });
  };
  plugin[Symbol.for("skip-override")] = true;
  return plugin;
};

export const koa = (options = {}) => {
  const ready = createGate(options);
  return async (ctx, next) => {
    const gate = await ready;
    const response = await gate.handle(
      toRequest(ctx.req, { withBody: gate.owns(ctx.path) }),
      { ip: ctx.req.socket?.remoteAddress },
    );
    if (!response) return next();
    ctx.respond = false;
    await sendResponse(ctx.res, response);
  };
};

export const h3 = (options = {}) => {
  const ready = createGate(options);
  return async (event) => {
    const gate = await ready;
    const raw = event.node?.req;
    const request =
      event.req instanceof Request
        ? event.req
        : toRequest(raw, {
            withBody: gate.owns((raw.originalUrl ?? raw.url).split("?")[0]),
          });
    const response = await gate.handle(request, {
      ip: raw?.socket?.remoteAddress ?? event.context?.clientAddress,
    });
    return response ?? undefined;
  };
};

export { createGate };
