import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RedisClient } from "bun";
import { sentinelTarget, valkeySentinels } from "../src/config.js";

describe("VALKEY_SENTINELS parsing", () => {
  test("unset means no sentinels", () => {
    expect(valkeySentinels({})).toBeNull();
    expect(valkeySentinels({ VALKEY_SENTINELS: " , " })).toBeNull();
  });

  test("reads hosts, default port, master and credentials", () => {
    expect(
      valkeySentinels({
        VALKEY_SENTINELS: "s1:26380, s2,[::1]:26381",
        VALKEY_SENTINEL_MASTER: "cap",
        VALKEY_SENTINEL_USERNAME: "u",
        VALKEY_SENTINEL_PASSWORD: "p",
      }),
    ).toEqual({
      hosts: [
        { host: "s1", port: 26380 },
        { host: "s2", port: 26379 },
        { host: "[::1]", port: 26381 },
      ],
      master: "cap",
      username: "u",
      password: "p",
    });
    expect(valkeySentinels({ VALKEY_SENTINELS: "s1" }).master).toBe("mymaster");
  });

  test("rejects entries it can't read", () => {
    expect(() => valkeySentinels({ VALKEY_SENTINELS: "a:b:c" })).toThrow(
      /VALKEY_SENTINELS/,
    );
  });

  test("swaps the master address in and keeps the rest of the url", () => {
    expect(
      sentinelTarget("rediss://user:pw@old:6379/2?x=1", "10.0.0.5", 6380),
    ).toBe("rediss://user:pw@10.0.0.5:6380/2?x=1");
    expect(sentinelTarget("redis://old:6379", "fd00::1", 6379)).toBe(
      "redis://[fd00::1]:6379",
    );
  });
});

const sentinelBin = Bun.which("redis-sentinel") ?? Bun.which("valkey-sentinel");
const serverBin = Bun.which("redis-server") ?? Bun.which("valkey-server");

const cluster = () => {
  const dir = mkdtempSync(join(tmpdir(), "cap-sentinel-"));
  const base = 30000 + Math.floor(Math.random() * 20000);
  const ports = { master: base, replica: base + 1, sentinel: base + 2 };
  const spawn = (args) =>
    Bun.spawn(args, { cwd: dir, stdout: "ignore", stderr: "ignore" });
  const procs = {
    master: spawn([serverBin, "--port", String(ports.master), "--save", ""]),
    replica: spawn([
      serverBin,
      "--port",
      String(ports.replica),
      "--save",
      "",
      "--replicaof",
      "127.0.0.1",
      String(ports.master),
    ]),
  };
  writeFileSync(
    join(dir, "sentinel.conf"),
    [
      `port ${ports.sentinel}`,
      `dir ${dir}`,
      `sentinel monitor capmaster 127.0.0.1 ${ports.master} 1`,
      "sentinel down-after-milliseconds capmaster 1000",
      "sentinel failover-timeout capmaster 5000",
      "",
    ].join("\n"),
  );
  procs.sentinel = spawn([sentinelBin, join(dir, "sentinel.conf")]);
  const ask = async (port, args) => {
    const c = new RedisClient(`redis://127.0.0.1:${port}`, {
      autoReconnect: false,
      connectionTimeout: 1000,
    });
    try {
      return await c.send(args[0], args.slice(1));
    } finally {
      c.close();
    }
  };
  const until = async (check, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await check().catch(() => false)) return;
      await Bun.sleep(200);
    }
    throw new Error("timed out waiting for the sentinel cluster");
  };
  const stop = () => {
    for (const p of Object.values(procs)) p.kill(9);
    rmSync(dir, { recursive: true, force: true });
  };
  return { ports, procs, ask, until, stop };
};

const writer = (ports) =>
  Bun.spawn(
    [
      process.execPath,
      "-e",
      `const { db } = await import(${JSON.stringify(join(import.meta.dir, "../src/db.js"))});
let ok = 0, failed = 0, last = "";
console.log("ready");
const end = Date.now() + Number(process.env.RUN_MS);
while (Date.now() < end) {
  try {
    await db.send("SET", ["cap-sentinel", String(ok)]);
    if ((await db.send("GET", ["cap-sentinel"])) !== String(ok)) throw new Error("stale read");
    ok++;
  } catch (e) { failed++; last = e.message; }
  await Bun.sleep(100);
}
console.log(JSON.stringify({ ok, failed, last }));
process.exit(0);`,
    ],
    {
      env: {
        ...process.env,
        VALKEY_URL: `redis://127.0.0.1:${ports.master}`,
        REDIS_URL: "",
        REDIS_PREFIX: "",
        VALKEY_SENTINELS: `127.0.0.1:${ports.sentinel}`,
        VALKEY_SENTINEL_MASTER: "capmaster",
        RUN_MS: "12000",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );

const lines = async function* (stream) {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of stream) {
    buf += decoder.decode(chunk);
    let i = buf.indexOf("\n");
    while (i >= 0) {
      yield buf.slice(0, i);
      buf = buf.slice(i + 1);
      i = buf.indexOf("\n");
    }
  }
};

describe.skipIf(!sentinelBin || !serverBin)("sentinel failover", () => {
  let c;
  afterEach(() => c?.stop());

  const failover = async (trigger) => {
    c = cluster();
    const { ports, ask, until } = c;
    await until(async () => {
      const replicas = await ask(ports.sentinel, [
        "SENTINEL",
        "REPLICAS",
        "capmaster",
      ]);
      return replicas?.length > 0;
    });
    const child = writer(ports);
    const out = lines(child.stdout);
    expect((await out.next()).value).toBe("ready");
    await Bun.sleep(1000);
    await trigger(c);
    await until(async () => {
      const [, port] = await ask(ports.sentinel, [
        "SENTINEL",
        "GET-MASTER-ADDR-BY-NAME",
        "capmaster",
      ]);
      return Number(port) === ports.replica;
    });
    const result = JSON.parse((await out.next()).value);
    await child.exited;
    return result;
  };

  test("a graceful SENTINEL FAILOVER loses no operations", async () => {
    const result = await failover(({ ports, ask }) =>
      ask(ports.sentinel, ["SENTINEL", "FAILOVER", "capmaster"]),
    );
    expect(result.failed).toBe(0);
    expect(result.ok).toBeGreaterThan(40);
  }, 40000);

  test("killing the master moves writes to the promoted replica", async () => {
    const result = await failover(({ procs }) => procs.master.kill(9));
    expect(result.ok).toBeGreaterThan(30);
    expect(result.failed).toBeLessThanOrEqual(3);
  }, 40000);
});
