import { createGate } from "../gate.js";

const gateFor = (options) => {
  let ready;
  return () => {
    ready ??= createGate(options);
    return ready;
  };
};

const platformIp = (request) => {
  const h = request.headers;
  if (globalThis.navigator?.userAgent === "Cloudflare-Workers")
    return h.get("cf-connecting-ip") ?? undefined;
  if (globalThis.process?.env?.VERCEL) return h.get("x-real-ip") ?? undefined;
};

export const withCapGate = (handler, options = {}) => {
  const gate = gateFor(options);
  return async (request, ...rest) => {
    const ip =
      rest[0]?.requestIP?.(request)?.address ??
      rest[0]?.remoteAddr?.hostname ??
      platformIp(request);
    return (
      (await (await gate()).handle(request, { ip })) ??
      handler(request, ...rest)
    );
  };
};

export const hono = (options = {}) => {
  const gate = gateFor(options);
  return async (c, next) => {
    const ip =
      c.env?.requestIP?.(c.req.raw)?.address ??
      c.env?.incoming?.socket?.remoteAddress ??
      platformIp(c.req.raw);
    const response = await (await gate()).handle(c.req.raw, { ip });
    if (response) return response;
    await next();
  };
};

export const elysia = (options = {}) => {
  const gate = gateFor(options);
  return async ({ request, server }) =>
    (await (
      await gate()
    ).handle(request, { ip: server?.requestIP?.(request)?.address })) ??
    undefined;
};

export const sveltekit = (options = {}) => {
  const gate = gateFor(options);
  return async ({ event, resolve }) =>
    (await (
      await gate()
    ).handle(event.request, {
      ip: event.getClientAddress?.(),
    })) ?? resolve(event);
};

export const astro = (options = {}) => {
  const gate = gateFor(options);
  return async (context, next) => {
    let ip;
    try {
      ip = context.clientAddress;
    } catch {}
    return (await (await gate()).handle(context.request, { ip })) ?? next();
  };
};

export const nextjs = (options = {}) => {
  const gate = gateFor(options);
  return async (request) =>
    (await (
      await gate()
    ).handle(request, { ip: request.ip ?? platformIp(request) })) ?? undefined;
};

export { createGate };
