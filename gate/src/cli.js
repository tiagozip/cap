#!/usr/bin/env node
import http from "node:http";
import { configFromEnv } from "./config.js";
import { parseBind, startServer } from "./server.js";

const levels = { debug: 0, info: 1, warn: 2, error: 3 };

const args = process.argv.slice(2);

if (args.includes("--help") || args.includes("-h")) {
  console.log(`cap-gate: put Cap in front of a website.

Set TARGET to your app and point traffic at BIND. Every option is an environment variable, see https://trycap.dev/guide/gate/

  cap-gate               start the server
  cap-gate --healthcheck exit 0 if the local server answers`);
  process.exit(0);
}

const config = configFromEnv();

if (args.includes("--healthcheck")) {
  const prefix = `${(config.gate.basePrefix ?? "").replace(/\/+$/, "")}${config.gate.prefix ?? "/.cap/"}`;
  const { host, port } = parseBind(config.bind);
  const local = !host || host === "0.0.0.0" || host === "::";
  const ok = await new Promise((resolve) => {
    http
      .get(
        {
          path: `${prefix}healthz`,
          timeout: 2500,
          ...(config.bindNetwork === "unix"
            ? { socketPath: config.bind }
            : { host: local ? "127.0.0.1" : host, port }),
        },
        (res) => resolve(res.statusCode === 200),
      )
      .on("timeout", () => resolve(false))
      .on("error", () => resolve(false));
  });
  process.exit(ok ? 0 : 1);
}

const threshold = levels[config.logLevel] ?? 1;
const log = (level, message) => {
  if ((levels[level] ?? 1) >= threshold)
    console[level === "debug" ? "log" : level](
      `${new Date().toISOString()} ${level} ${message}`,
    );
};

const { close } = await startServer(config, { log });
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await close();
    process.exit(0);
  });
