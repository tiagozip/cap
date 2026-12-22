import { STATUS_CODES } from "node:http";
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
  const named = req.headers.host ?? "";
  const host =
    HOST.test(named) && URL.canParse(`${scheme}://${named}`)
      ? named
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

export const refuseUpgrade = (socket, response) => {
  const sent = response?.status ?? 500;
  const status = sent < 400 ? 403 : sent;
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? "Error"}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`,
  );
};

const answer = (gate, req, { ip, withBody } = {}) => {
  const path = (req.originalUrl ?? req.url).split("?")[0];
  if (gate.ambiguous(path)) return new Response("Bad request", { status: 400 });
  return gate.handle(
    toRequest(req, { withBody: withBody ?? gate.owns(path) }),
    { ip: ip ?? req.socket?.remoteAddress },
  );
};

export const capGate = (options = {}) => {
  const ready = createGate(options);
  const middleware = async (req, res, next) => {
    try {
      const gate = await ready;
      const response = await answer(gate, req);
      if (!response) return next?.();
      await sendResponse(res, response);
    } catch (e) {
      if (next) return next(e);
      res.statusCode = 500;
      res.end("Internal error");
    }
  };
  middleware.allowUpgrade = async (req, socket) => {
    const ignore = () => {};
    socket.on("error", ignore);
    try {
      const gate = await ready;
      const response = await answer(gate, req, { withBody: false });
      if (!response) {
        socket.off("error", ignore);
        return true;
      }
      refuseUpgrade(socket, response);
    } catch {
      refuseUpgrade(socket);
    }
    return false;
  };
  return middleware;
};

export const fastify = (options = {}) => {
  const ready = createGate(options);
  const plugin = async (app) => {
    app.addHook("onRequest", async (request, reply) => {
      const response = await answer(await ready, request.raw);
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
    const response = await answer(await ready, ctx.req);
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
    const ip = raw?.socket?.remoteAddress ?? event.context?.clientAddress;
    const response =
      event.req instanceof Request
        ? await gate.handle(event.req, { ip })
        : await answer(gate, raw, { ip });
    return response ?? undefined;
  };
};

export { createGate };
