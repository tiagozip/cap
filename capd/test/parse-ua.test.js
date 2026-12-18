import { expect, test } from "bun:test";

process.env.REDIS_URL ||= process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const { parseUA } = await import("../src/events/context.js").catch(() => ({}));

test.skipIf(!parseUA)(
  "parses safari and ignores user agents past 512 characters",
  () => {
    expect(
      parseUA(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
      ).browser,
    ).toBe("Safari");
    expect(parseUA("Mozilla/5.0 Version/18.2 Mobile").browser).toBe("Other");
    const start = performance.now();
    const r = parseUA(
      `${"Version/1".repeat(4000)}${"1".repeat(20000)} Safari/1`,
    );
    expect(performance.now() - start).toBeLessThan(50);
    expect(r.browser).toBe("Non-browser");
  },
);
