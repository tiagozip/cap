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
  process.env.DATA_DIR = `${tmpdir()}/cap-review-history-${process.pid}-${Date.now()}`;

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

    test("a bulk decision and its undo match deciding one by one", async () => {
      const { applyBlocks, blockState } = await import(
        "../src/account/blocking.js"
      );
      const made = (n) =>
        Array.from({ length: 6 }, (_, i) => `${n}${i}`.padStart(16, "a"));
      const [one, many] = [made(1), made(2)];
      const states = async (shorts) => {
        const entries = shorts.map((s) => `account:${s}`);
        const blocks = await blockState(sk, entries, { allow: true });
        const verdicts = await review.reviewVerdicts(sk, shorts);
        const logs = await Promise.all(
          shorts.map((s) => review.reviewHistory(sk, s)),
        );
        return shorts.map((s, i) => {
          const b = blocks[entries[i]];
          return {
            block: b && [b.action, b.note, !!b.expiresAt, b.by],
            verdict: verdicts[s]?.verdict,
            log: logs[i].map((l) => [l.verdict, l.undo, l.note, l.by]),
          };
        });
      };
      for (const [action, i, expires] of [
        ["block", 0, null],
        ["challenge", 1, 7200],
        ["allow", 2, null],
      ])
        for (const list of [one, many])
          await applyBlocks(sk, {
            action,
            targets: [{ kind: "user", value: list[i] }],
            expires,
            note: "before",
          });
      for (const decision of ["challenge", "block", "allow"]) {
        const opts = { decision, note: "shared", expires: 3600, by: "mcp" };
        for (const [i, s] of one.entries())
          await review.decideAccount(sk, s, {
            ...opts,
            note: i % 2 ? "own" : "shared",
          });
        const res = await review.decideAccounts(
          sk,
          many.map((account, i) => ({
            account,
            ...(i % 2 && { note: "own" }),
          })),
          opts,
        );
        expect(res.decided).toHaveLength(6);
        expect(await states(many)).toEqual(await states(one));
        if (decision === "block") continue;
        for (const s of one) await review.undoDecision(sk, s, "mcp");
        const back = await review.undoDecisions(sk, many, "mcp");
        expect(back.failed).toEqual([]);
        expect(await states(many)).toEqual(await states(one));
      }
      const mixed = await review.undoDecisions(sk, [
        many[0],
        "bbbbbbbbbbbbbbbb",
      ]);
      expect(mixed.undone.map((r) => r.account)).toEqual([many[0]]);
      expect(mixed.failed).toEqual([
        { account: "bbbbbbbbbbbbbbbb", error: "Nothing to undo" },
      ]);
    });

    test("a bulk decision writes one change log entry", async () => {
      process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
      const { createApp } = await import("../src/app.js");
      const app = createApp({}, { docs: false });
      const post = async (path, body, auth) => {
        const res = await app.handle(
          new Request(`http://localhost${path}`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(auth && { Authorization: auth }),
            },
            body: JSON.stringify(body),
          }),
        );
        return { status: res.status, json: await res.json().catch(() => null) };
      };
      const { json } = await post("/auth/login", {
        admin_key: process.env.ADMIN_KEY,
      });
      const auth = `Bearer ${btoa(JSON.stringify({ token: json.session_token, hash: json.hashed_token }))}`;
      const key = "rhbulk";
      await db.hmset(`key:${key}`, [
        "name",
        "Bulk",
        "config",
        JSON.stringify({ account: { enabled: true } }),
      ]);
      const accounts = Array.from({ length: 500 }, (_, i) =>
        i.toString(16).padStart(16, "0"),
      );
      const path = `/server/keys/${key}/review`;
      const body = {
        decision: "block",
        accounts: accounts.map((account) => ({ account })),
      };
      expect((await post(path, body)).status).toBe(401);
      const saved = await post(path, body, auth);
      expect(saved.json.decided).toHaveLength(500);
      const undone = await post(`${path}/undo`, { accounts }, auth);
      expect(undone.json.undone).toHaveLength(500);
      const over = { ...body, accounts: [...body.accounts, body.accounts[0]] };
      expect((await post(path, over, auth)).status).toBe(422);
      await Bun.sleep(100);
      const log = await db.send("LRANGE", [`audit:key:${key}`, "0", "-1"]);
      const entries = log.map(JSON.parse).filter((e) => e.kind === "accounts");
      expect(entries.map((e) => e.summary)).toEqual([
        "undid the last decision on 500 users",
        "blocked 500 users and marked them as fraud",
      ]);
    });

    test("the queue leaves out every decided account", async () => {
      const events = await import("../src/events/index.js");
      await events.initEvents();
      const key = "rhqueue";
      await db.hmset(`key:${key}`, ["name", "Queue", "config", "{}"]);
      const id = (n) => n.toString(16).padStart(16, "0");
      const add = (n, more) =>
        events.recordEvent({
          site_key: key,
          type: "account",
          account: id(n),
          action: "login:succeeded",
          outcome: "pass",
          ip: "203.0.113.9",
          flags: ["signal:new_device"],
          ts: Date.now() - n * 1000,
          ...more,
        });
      add(1, { risk_ato: 95 });
      add(2, { risk_ato: 95, ts: Date.now() - 9_000_000 });
      add(2, { risk_ato: 10 });
      add(3, { risk_abuse: 80 });
      add(4, { risk_ato: 90 });
      add(5, { risk_ato: 85 });
      await events.flush();
      const queue = (more) => review.reviewQueue(key, more);
      const shown = ({ rows }) => rows.map((row) => row.account);
      const all = await queue();
      expect(shown(all)).toEqual([1, 4, 5, 3].map(id));
      expect(all.rows[0]).toMatchObject({
        scores: { ato: 95, abuse: null, bot: null },
        events: 1,
        succeeded: 1,
        counts: { devices: 0, ips: 1, countries: 0 },
        signals: ["new_device"],
      });
      const decided = Array.from({ length: 6000 }, (_, i) => id(i + 10_000));
      await db.send("HSET", [
        `review:${key}`,
        ...[...decided, id(4)].flatMap((account, i) => [
          account,
          JSON.stringify({ verdict: "legit", at: 10_000 - i }),
        ]),
      ]);
      expect(await queue({ limit: 0 })).toMatchObject({ total: 3, rows: [] });
      expect(shown(await queue({ skip: [id(1)] }))).toEqual([5, 3].map(id));
      const second = await queue({ limit: 2, page: 2 });
      expect([second.total, ...shown(second)]).toEqual([3, id(3)]);
      const past = await queue({ limit: 2, page: 5 });
      expect([past.total, past.rows.length]).toEqual([3, 0]);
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
