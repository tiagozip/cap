import { afterAll, describe, expect, test } from "bun:test";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  redisAvailable = true;
} catch (e) {
  console.warn(
    "[error-reports-test] redis not available, skipping:",
    e.message,
  );
}

if (!redisAvailable) {
  test.skip(`error reports skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  const received = [];
  const receiver = Bun.serve({
    port: 0,
    async fetch(req) {
      received.push(await req.text());
      return Response.json({ ok: true });
    },
  });

  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `errors-test-${process.pid}:`;
  process.env.CAP_ERROR_REPORTS_URL = `http://127.0.0.1:${receiver.port}/v1/errors`;
  delete process.env.CAP_UPDATE_CHECK;
  delete process.env.CAP_ERROR_REPORTS;

  const { db } = await import("../src/db.js");
  const {
    describe: describeError,
    redact,
    reportError,
    pendingErrors,
  } = await import("../src/error-reports.js");
  const { sendPendingErrors, setUpdateCheck, updateCheckStatus } = await import(
    "../src/update-check.js"
  );
  const { parseErrors } = await import(
    "../../docs/update-check-worker/src/index.js"
  ).catch(() => ({}));

  const fake = (message, stack) => {
    const e = new TypeError(message);
    e.stack = stack;
    return e;
  };
  const stack = [
    "TypeError: boom",
    "    at evaluate (/usr/src/app/src/policy/rules.js:120:9)",
    "    at async handler (/home/someone/private-shop/node_modules/elysia/dist/index.js:1:2)",
    "    at /etc/secret/thing.js:3:4",
    "    at verify (/usr/src/app/src/siteverify.js:88:3)",
  ].join("\n");

  afterAll(async () => {
    receiver.stop(true);
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("error reports", () => {
    test("redact strips strings, numbers, paths, urls and emails", () => {
      const out = redact(
        `Unexpected "hunter2" from 203.0.113.9 at https://shop.example/x for a@b.co in /var/lib/data/x.db after 42 ms key sk_9f8e7d6c5b4a39281`,
      );
      for (const leak of [
        "hunter2",
        "203.0.113.9",
        "shop.example",
        "a@b.co",
        "/var/lib",
        "42",
        "9f8e7d6c5b4a39281",
      ])
        expect(out).not.toContain(leak);
      expect(out.startsWith("Unexpected <str> from <n>")).toBe(true);
    });

    test("frames keep only capd source files and package names", () => {
      const d = describeError(fake("boom", stack));
      expect(d.frames).toEqual([
        { fn: "evaluate", file: "policy/rules.js", line: 120 },
        { fn: "handler", file: "elysia", line: 0 },
        { fn: "verify", file: "siteverify.js", line: 88 },
      ]);
      expect(JSON.stringify(d)).not.toContain("someone");
      expect(d.od).toMatch(/^[0-9a-f]{16}$/);
      expect(describeError(fake("other text", stack)).od).toBe(d.od);
      expect(describeError("not an error")).toBeNull();
    });

    test("errors are counted, sent and accepted by the update server", async () => {
      await reportError(fake("boom 1", stack), "rules");
      await reportError(fake("boom 2", stack), "rules");
      await reportError(new RangeError("other"), "request");
      const pending = await pendingErrors();
      expect(pending).toHaveLength(2);
      expect(pending.find((e) => e.where === "rules").count).toBe(2);

      expect(await sendPendingErrors()).toBe(true);
      expect(received).toHaveLength(1);
      if (parseErrors) {
        const parsed = parseErrors(received[0]);
        expect(parsed).not.toBeNull();
        expect(parsed.errors).toHaveLength(2);
      }
      expect(await pendingErrors()).toHaveLength(0);
      expect(await sendPendingErrors()).toBe(false);
    });

    test("turning them off stops recording and clears the queue", async () => {
      await reportError(new Error("queued"), "request");
      await setUpdateCheck({ errorReports: false });
      expect(await pendingErrors()).toHaveLength(0);
      await reportError(new Error("ignored"), "request");
      expect(await pendingErrors()).toHaveLength(0);
      expect((await updateCheckStatus()).errorReports).toBe(false);
      await setUpdateCheck({ errorReports: true });
      process.env.CAP_UPDATE_CHECK = "0";
      await reportError(new Error("ignored"), "request");
      expect(await pendingErrors()).toHaveLength(0);
      delete process.env.CAP_UPDATE_CHECK;
    });

    test("CAP_ERROR_REPORTS=false turns off only crash reports", async () => {
      await reportError(new Error("queued"), "request");
      const before = received.length;
      for (const value of ["false", "0", "off", "No"]) {
        process.env.CAP_ERROR_REPORTS = value;
        await reportError(new RangeError("ignored"), "request");
        expect(await sendPendingErrors()).toBe(false);
        expect(await updateCheckStatus()).toMatchObject({
          enabled: true,
          lockedByEnv: false,
          errorReports: false,
          errorReportsLockedByEnv: true,
        });
      }
      expect(await pendingErrors()).toHaveLength(1);
      expect(received).toHaveLength(before);

      for (const value of ["true", ""]) {
        process.env.CAP_ERROR_REPORTS = value;
        expect(await updateCheckStatus()).toMatchObject({
          errorReports: true,
          errorReportsLockedByEnv: false,
        });
      }
      delete process.env.CAP_ERROR_REPORTS;
    });

    test("CAP_UPDATE_CHECK=false turns off both", async () => {
      process.env.CAP_UPDATE_CHECK = "false";
      process.env.CAP_ERROR_REPORTS = "true";
      expect(await updateCheckStatus()).toMatchObject({
        enabled: false,
        lockedByEnv: true,
        errorReports: false,
        errorReportsLockedByEnv: true,
      });
      delete process.env.CAP_UPDATE_CHECK;
      delete process.env.CAP_ERROR_REPORTS;
    });

    test("the update server rejects malformed reports", () => {
      if (!parseErrors) return;
      const ok = {
        id: "AbC-_123",
        version: "4.1.0",
        runtime: "bun",
        errors: [
          {
            od: "0123456789abcdef",
            name: "TypeError",
            code: null,
            where: "rules",
            message: "x",
            count: 1,
            frames: [{ fn: "a", file: "cap.js", line: 1 }],
          },
        ],
      };
      expect(parseErrors(JSON.stringify(ok))).not.toBeNull();
      const bad = (patch) =>
        parseErrors(
          JSON.stringify({ ...ok, errors: [{ ...ok.errors[0], ...patch }] }),
        );
      expect(bad({ od: "zz" })).toBeNull();
      expect(bad({ message: "x".repeat(161) })).toBeNull();
      expect(
        bad({ frames: [{ fn: "a", file: "/etc/passwd x", line: 1 }] }),
      ).toBeNull();
      expect(bad({ where: "<script>" })).toBeNull();
    });
  });
}
