import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const raw = new RedisClient(REDIS_URL);
const redis = await raw.send("PING", []).then(
  () => true,
  () => false,
);

test.skipIf(!redis)(
  "closing the event store keeps every buffered event",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-close-"));
    const prefix = `close-${process.pid}:`;
    const proc = Bun.spawn(
      [process.execPath, join(import.meta.dir, "fixtures", "events-close.js")],
      {
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          VALKEY_URL: REDIS_URL,
          REDIS_PREFIX: prefix,
          DATA_DIR: dir,
          ANALYTICS: "duckdb",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    const keys = await raw.send("KEYS", [`${prefix}*`]);
    if (keys.length) await raw.send("DEL", keys);
    rmSync(dir, { recursive: true, force: true });
    expect(err).not.toContain("event insert failed");
    expect(err).not.toContain("event prune");
    expect(JSON.parse(out.trim().split("\n").at(-1))).toEqual({
      kept: ["a", "b", "c"],
      refused: true,
      reopened: ["a", "b", "c", "late"],
      closedMidway: true,
      marker: null,
    });
  },
  30_000,
);
