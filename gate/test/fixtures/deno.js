import { withCapGate } from "../../src/adapters/fetch.js";

const server = Deno.serve(
  { port: 0, hostname: "127.0.0.1", onListen: () => {} },
  withCapGate(
    (request) => new Response(`app:${new URL(request.url).pathname}`),
    {
      secret: "test-secret-0123456789abcdef-0123",
      instrumentation: false,
      difficulty: 32,
    },
  ),
);
console.log(`http://127.0.0.1:${server.addr.port}`);
