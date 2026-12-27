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

const runGate = async (ready, request, ip, context) => {
  const gate = await ready();
  if (globalThis.navigator?.userAgent !== "Cloudflare-Workers")
    return gate.handle(request, { ip });
  let ctx;
  try {
    ctx = context();
  } catch {}
  if (!ctx?.waitUntil) return gate.handle(request, { ip });
  gate.refresh((p) => ctx.waitUntil(p));
  const response = await gate.handle(request, { ip });
  if (gate.report?.due()) ctx.waitUntil(gate.report.flush());
  return response;
};

export const withCapGate = (handler, options = {}) => {
  const gate = gateFor(options);
  return async (request, ...rest) => {
    const ip =
      rest[0]?.requestIP?.(request)?.address ??
      rest[0]?.remoteAddr?.hostname ??
      platformIp(request);
    return (
      (await runGate(gate, request, ip, () => rest[1])) ??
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
    const response = await runGate(gate, c.req.raw, ip, () => c.executionCtx);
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
    (await runGate(
      gate,
      event.request,
      event.getClientAddress?.(),
      () => event.platform?.ctx ?? event.platform?.context,
    )) ?? resolve(event);
};

export const astro = (options = {}) => {
  const gate = gateFor(options);
  return async (context, next) => {
    let ip;
    try {
      ip = context.clientAddress;
    } catch {}
    return (
      (await runGate(
        gate,
        context.request,
        ip,
        () => context.locals?.cfContext ?? context.locals?.runtime?.ctx,
      )) ?? next()
    );
  };
};

export const nextjs = (options = {}) => {
  const gate = gateFor(options);
  return async (request, event) =>
    (await runGate(
      gate,
      request,
      request.ip ?? platformIp(request),
      () => event,
    )) ?? undefined;
};

export { createGate };
