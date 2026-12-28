import { afterAll, describe, expect, test } from "bun:test";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
let probeClient;
try {
  probeClient = new RedisClient(REDIS_URL);
  await probeClient.send("PING", []);
  redisAvailable = true;
} catch (e) {
  console.warn(
    "[db-reconnect-test] redis not available, skipping reconnect tests:",
    e.message,
  );
}

if (!redisAvailable) {
  test.skip(`db reconnect skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  const backend = new URL(REDIS_URL);
  let listener = null;
  let connections = 0;

  function startProxy(port) {
    listener = Bun.listen({
      hostname: "127.0.0.1",
      port,
      socket: {
        open(socket) {
          socket.data = { upstream: null, buffered: [] };
          // Simulate a backend that is not ready on the first startup probe.
          if (++connections === 1) {
            socket.end();
            return;
          }
          Bun.connect({
            hostname: backend.hostname,
            port: Number(backend.port || 6379),
            socket: {
              open(upstream) {
                upstream.data = socket;
                socket.data.upstream = upstream;
                for (const chunk of socket.data.buffered) upstream.write(chunk);
                socket.data.buffered = [];
              },
              data(upstream, chunk) {
                upstream.data.write(chunk);
              },
              close(upstream) {
                upstream.data.end();
              },
            },
          }).catch(() => socket.end());
        },
        data(socket, chunk) {
          if (socket.data.upstream) {
            socket.data.upstream.write(chunk);
          } else {
            socket.data.buffered.push(chunk);
          }
        },
        close(socket) {
          socket.data.upstream?.end();
        },
      },
    });
    return listener.port;
  }

  const proxyPort = startProxy(0);
  const originalEnv = {
    REDIS_URL: process.env.REDIS_URL,
    VALKEY_URL: process.env.VALKEY_URL,
  };
  process.env.REDIS_URL = `redis://127.0.0.1:${proxyPort}`;
  delete process.env.VALKEY_URL;
  const { db } = await import("../src/db.js?reconnect");
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

  afterAll(async () => {
    try {
      await db.del("test:reconnect");
    } catch {}
    listener?.stop(true);
    probeClient?.close();
  });

  describe("db reconnect", () => {
    test("retries a closed connection on startup", async () => {
      expect(connections).toBeGreaterThan(1);
      expect(await db.send("PING", [])).toBe("PONG");
    });

    test("recovers after the redis connection drops", async () => {
      await db.set("test:reconnect", "before");
      expect(await db.get("test:reconnect")).toBe("before");

      listener.stop(true);
      await Bun.sleep(50);
      await expect(db.get("test:reconnect")).rejects.toThrow();

      startProxy(proxyPort);
      await Bun.sleep(50);

      expect(await db.get("test:reconnect")).toBe("before");
      await db.set("test:reconnect", "after");
      expect(await db.get("test:reconnect")).toBe("after");
    }, 60000);
  });
}
