import { configFromEnv } from "./config.js";
import { createGate } from "./gate.js";

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };

const forward = (request, target) => {
  if (!target) return fetch(request);
  const url = new URL(request.url);
  const to = new URL(target);
  url.protocol = to.protocol;
  url.host = to.host;
  url.pathname = `${to.pathname.replace(/\/$/, "")}${url.pathname}`;
  return fetch(new Request(url, request));
};

export const capGateWorker = (options = {}, handler) => {
  let gate;
  return {
    async fetch(request, env = {}, ctx) {
      gate ??= (() => {
        const fromEnv = configFromEnv(env);
        if (!fromEnv.gate.secret && !options.secret)
          throw new Error(
            "Set CAP_GATE_SECRET as a Worker secret. Each isolate would make up its own otherwise, and passes from one wouldn't work in another.",
          );
        const level = LEVELS[fromEnv.logLevel] ?? 1;
        return createGate({
          ...fromEnv.gate,
          log: (lvl, msg) => {
            if ((LEVELS[lvl] ?? 1) >= level) console.log(`${lvl} ${msg}`);
          },
          ...options,
        });
      })();
      const ip = request.headers.get("cf-connecting-ip") ?? undefined;
      const g = await gate;
      if (ctx?.waitUntil) g.refresh((p) => ctx.waitUntil(p));
      const response = await g.handle(request, { ip });
      if (g.report?.due()) ctx?.waitUntil?.(g.report.flush());
      if (response) return response;
      return handler
        ? handler(request, env, ctx)
        : forward(request, options.target ?? env.TARGET);
    },
  };
};

export default capGateWorker();
