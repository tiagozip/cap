import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip(`review history skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `review-history-test-${process.pid}:`;
  process.env.DUCKDB_PATH = `${tmpdir()}/cap-review-history-${process.pid}-${Date.now()}.duckdb`;

  const { db } = await import("../src/db.js");
  const review = await import("../src/account/review.js");
  const sk = `rh${Date.now()}`;
  const short = "0123456789abcdef";

  describe("review history", () => {
    test("keeps marks and undos newest first", async () => {
      await review.decideAccount(sk, short, { decision: "challenge" });
      await review.decideAccount(sk, short, { decision: "block" });
      await review.undoDecision(sk, short, "mcp");
      const list = await review.reviewHistory(sk, short);
      expect(list.map((h) => h.undo ?? h.verdict)).toEqual([
        "fraud",
        "fraud",
        "suspect",
      ]);
      expect(list[0]).toMatchObject({ verdict: "suspect", by: "mcp" });
    });

    test("starts from a mark made before the history existed", async () => {
      const other = "fedcba9876543210";
      await db.send("HSET", [
        `review:${sk}`,
        other,
        JSON.stringify({ verdict: "suspect", by: "dashboard", at: 1 }),
      ]);
      expect(await review.reviewHistory(sk, other)).toEqual([
        { verdict: "suspect", by: "dashboard", at: 1 },
      ]);
      await review.undoDecision(sk, other);
      const list = await review.reviewHistory(sk, other);
      expect(list.map((h) => h.undo ?? h.verdict)).toEqual([
        "suspect",
        "suspect",
      ]);
    });

    test("undo keeps a block made after the mark", async () => {
      const { applyBlocks, blockState } = await import(
        "../src/account/blocking.js"
      );
      const third = "aaaabbbbccccdddd";
      const entry = `account:${third}`;
      await review.decideAccount(sk, third, { decision: "challenge" });
      await Bun.sleep(5);
      await applyBlocks(sk, {
        action: "block",
        targets: [{ kind: "user", value: third }],
      });
      await review.undoDecision(sk, third);
      expect((await blockState(sk, [entry]))[entry]?.action).toBe("block");
      expect(await review.reviewVerdicts(sk, [third])).toEqual({});
    });

    test("flagging a blocked user keeps the block", async () => {
      const { applyBlocks, blockState } = await import(
        "../src/account/blocking.js"
      );
      const fifth = "5555666677778888";
      const entry = `account:${fifth}`;
      await applyBlocks(sk, {
        action: "block",
        targets: [{ kind: "user", value: fifth }],
      });
      await review.decideAccount(sk, fifth, { decision: "challenge" });
      expect((await blockState(sk, [entry]))[entry]?.action).toBe("block");
      await review.undoDecision(sk, fifth);
      expect((await blockState(sk, [entry]))[entry]?.action).toBe("block");
    });

    test("hides expired marks", async () => {
      const fourth = "1111222233334444";
      await db.send("HSET", [
        `review:${sk}`,
        fourth,
        JSON.stringify({ verdict: "fraud", at: 1, expiresAt: 2 }),
      ]);
      expect(await review.reviewVerdicts(sk, [fourth])).toEqual({});
    });

    test("forgetting an account drops its history", async () => {
      await review.forgetVerdict(sk, short);
      expect(await review.reviewHistory(sk, short)).toEqual([]);
    });
  });
}
