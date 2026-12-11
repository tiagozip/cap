import { readFileSync } from "node:fs";
import http from "node:http";

const icon = readFileSync(new URL("./icon.png", import.meta.url));

export const startUpstream = (port = 0) =>
  new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      seen.push({ method: req.method, url: req.url, headers: req.headers });
      if (req.url === "/favicon.ico" || req.url === "/apple-touch-icon.png") {
        res.writeHead(200, { "content-type": "image/png" });
        return res.end(icon);
      }
      if (req.url.startsWith("/echo")) {
        let body = "";
        req.on("data", (c) => {
          body += c;
        });
        req.on("end", () => {
          res.writeHead(201, {
            "content-type": "application/json",
            "set-cookie": ["a=1", "b=2"],
          });
          res.end(
            JSON.stringify({
              method: req.method,
              url: req.url,
              body,
              realIp: req.headers["x-real-ip"],
              host: req.headers.host,
            }),
          );
        });
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        `<!doctype html><title>Upstream</title><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><h1 id="ok">Upstream page ${req.url}</h1>`,
      );
    });
    server.listen(port, "127.0.0.1", () =>
      resolve({
        server,
        seen,
        url: `http://127.0.0.1:${server.address().port}`,
      }),
    );
  });

if (import.meta.main)
  startUpstream(Number(process.env.PORT ?? 3923)).then(({ url }) =>
    console.log(`upstream on ${url}`),
  );
