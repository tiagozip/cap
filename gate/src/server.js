import { chmodSync, existsSync, unlinkSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { pipeline } from "node:stream";
import { refuseUpgrade, sendResponse, toRequest } from "./adapters/node.js";
import { createGate } from "./gate.js";

const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-authorization",
  "proxy-authenticate",
]);

const parseTarget = (target) => {
  if (!target) return null;
  if (target.startsWith("unix:"))
    return {
      socketPath: target.replace(/^unix:(\/\/)?/, ""),
      protocol: "http:",
      host: "localhost",
      basePath: "",
    };
  const u = new URL(target);
  return {
    protocol: u.protocol,
    hostname: u.hostname,
    port: u.port || (u.protocol === "https:" ? 443 : 80),
    host: u.host,
    basePath: u.pathname.replace(/\/$/, ""),
  };
};

export const parseBind = (bind) => {
  const i = bind.lastIndexOf(":");
  return {
    host: i > 0 ? bind.slice(0, i).replace(/^\[|\]$/g, "") : undefined,
    port: Number(bind.slice(i + 1)),
  };
};

const upstreamHeaders = (req, { ip, fwd, targetHost }) => {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers))
    if (!HOP.has(k)) headers[k] = v;
  const prior = req.headers["x-forwarded-for"];
  const peer = req.socket.remoteAddress;
  if (peer) headers["x-forwarded-for"] = prior ? `${prior}, ${peer}` : peer;
  headers["x-forwarded-proto"] = fwd.proto;
  headers["x-forwarded-host"] = fwd.host;
  if (ip) headers["x-real-ip"] = ip;
  if (targetHost) headers.host = targetHost;
  return headers;
};

export const startServer = async (config, { log = () => {} } = {}) => {
  const target = parseTarget(config.target);
  const agentOptions = {
    keepAlive: true,
    rejectUnauthorized: !config.targetInsecure,
  };
  const agent =
    target?.protocol === "https:"
      ? new https.Agent(agentOptions)
      : new http.Agent({ keepAlive: true });
  const transport = target?.protocol === "https:" ? https : http;

  const homepage = (host) =>
    new Promise((resolve) => {
      const req = transport.request(
        {
          ...(target.socketPath
            ? { socketPath: target.socketPath }
            : { hostname: target.hostname, port: target.port }),
          method: "GET",
          path: `${target.basePath}/`,
          agent,
          timeout: 3000,
          headers: {
            host: config.targetHost || host,
            accept: "text/html",
            "user-agent": "cap-gate",
          },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            return resolve("");
          }
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (c) => {
            body += c;
            if (body.length > 262_144) res.destroy();
          });
          res.on("close", () => resolve(body));
        },
      );
      req.on("timeout", () => req.destroy());
      req.on("error", () => resolve(""));
      req.end();
    });

  const gate = await createGate({
    ...config.gate,
    log,
    ...(target && !config.gate?.site?.icon && { homepage }),
  });

  const upstream = (req, extra) => ({
    ...(target.socketPath
      ? { socketPath: target.socketPath }
      : { hostname: target.hostname, port: target.port }),
    method: req.method,
    path: `${target.basePath}${req.url}`,
    agent,
    ...extra,
  });

  const outgoingFor = (req, request) => {
    const peer = req.socket.remoteAddress;
    return upstreamHeaders(req, {
      ip: gate.clientIp(request, peer),
      fwd: gate.forwarded(request, peer),
      targetHost: config.targetHost,
    });
  };

  const readRequest = (req, options) => {
    try {
      return toRequest(req, options);
    } catch {
      return null;
    }
  };

  const failed = (res, e) => {
    log("error", `gate failed: ${e.stack ?? e}`);
    if (res.headersSent) return res.destroy();
    res.writeHead(500, { "content-type": "text/plain" });
    res.end("Internal error");
  };

  const serve = async (req, res) => {
    const path = req.url.split("?")[0];
    const request =
      !gate.ambiguous(path) && readRequest(req, { withBody: gate.owns(path) });
    if (!request) {
      res.writeHead(400, { "content-type": "text/plain" });
      return res.end("Bad request");
    }
    const response = await gate.handle(request, {
      ip: req.socket.remoteAddress,
    });
    if (response) return sendResponse(res, response);
    if (!target) {
      res.writeHead(200, {
        "content-type": "text/plain",
        "cache-control": "no-store",
      });
      return res.end("OK");
    }
    const inject = gate.maze && config.gate?.maze?.inject;
    const outgoing = outgoingFor(req, request);
    if (inject) delete outgoing["accept-encoding"];
    const unreachable = (e) => {
      if (res.destroyed) return;
      log("error", `upstream ${req.method} ${req.url}: ${e.message}`);
      if (res.headersSent) return res.destroy();
      res.writeHead(502, { "content-type": "text/plain" });
      res.end("Bad gateway");
    };
    const proxy = transport.request(
      upstream(req, { headers: outgoing }),
      (up) => {
        const headers = { ...up.headers };
        for (const k of HOP) if (k !== "transfer-encoding") delete headers[k];
        const html =
          inject &&
          !headers["content-encoding"] &&
          /^text\/html/i.test(headers["content-type"] ?? "");
        if (!html) {
          res.writeHead(up.statusCode, up.statusMessage, headers);
          return pipeline(up, res, () => {});
        }
        const chunks = [];
        up.on("error", unreachable);
        up.on("data", (c) => chunks.push(c));
        up.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          const at = body.toLowerCase().lastIndexOf("</body>");
          const out =
            at === -1
              ? body + gate.maze.link
              : body.slice(0, at) + gate.maze.link + body.slice(at);
          delete headers["transfer-encoding"];
          headers["content-length"] = Buffer.byteLength(out);
          res.writeHead(up.statusCode, up.statusMessage, headers);
          res.end(out);
        });
      },
    );
    proxy.on("error", unreachable);
    res.on("close", () => {
      if (!res.writableFinished) proxy.destroy();
    });
    req.pipe(proxy);
  };

  const server = http.createServer((req, res) => {
    serve(req, res).catch((e) => failed(res, e));
  });

  const upgrade = async (req, socket, head) => {
    const request =
      !gate.ambiguous(req.url.split("?")[0]) &&
      readRequest(req, { withBody: false });
    const response = request
      ? await gate
          .handle(request, { ip: req.socket.remoteAddress })
          .catch(() => new Response("Internal error", { status: 500 }))
      : new Response("Bad request", { status: 400 });
    if (response || !target) {
      refuseUpgrade(socket, response ?? new Response(null, { status: 404 }));
      return;
    }
    const proxy = transport.request(
      upstream(req, {
        headers: {
          ...outgoingFor(req, request),
          connection: "upgrade",
          upgrade: req.headers.upgrade,
        },
      }),
    );
    proxy.on("upgrade", (up, upSocket, upHead) => {
      const lines = [`HTTP/1.1 ${up.statusCode} ${up.statusMessage}`];
      for (let i = 0; i < up.rawHeaders.length; i += 2)
        lines.push(`${up.rawHeaders[i]}: ${up.rawHeaders[i + 1]}`);
      socket.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (upHead?.length) socket.write(upHead);
      if (head?.length) upSocket.write(head);
      upSocket.pipe(socket).pipe(upSocket);
      upSocket.on("error", () => socket.destroy());
      upSocket.on("close", () => socket.destroy());
      socket.on("close", () => upSocket.destroy());
    });
    proxy.on("response", (up) => {
      socket.end(
        `HTTP/1.1 ${up.statusCode} ${up.statusMessage}\r\nconnection: close\r\n\r\n`,
      );
    });
    proxy.on("error", () => socket.destroy());
    socket.on("close", () => proxy.destroy());
    proxy.end();
  };

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {});
    upgrade(req, socket, head).catch((e) => {
      log("error", `gate failed: ${e.stack ?? e}`);
      socket.destroy();
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    if (config.bindNetwork === "unix") {
      if (existsSync(config.bind)) unlinkSync(config.bind);
      server.listen(config.bind, () => {
        chmodSync(config.bind, Number.parseInt(config.socketMode, 8));
        resolve();
      });
    } else {
      const { host, port } = parseBind(config.bind);
      server.listen(port, host, resolve);
    }
  });
  const address = server.address();
  log(
    "info",
    `listening on ${typeof address === "string" ? address : `${address.address}:${address.port}`}${target ? `, forwarding to ${config.target}` : ", check-only mode"}`,
  );
  return { server, gate, close: () => new Promise((r) => server.close(r)) };
};
