import { describe, expect, test } from "bun:test";
import {
  parseSentinels,
  resolveValkeyUrl,
  sentinelConfig,
  withMasterAddress,
} from "../src/config.js";

const fakeClients = (replies) => {
  const seen = [];
  const createClient = (url) => {
    seen.push(url);
    const reply = replies[seen.length - 1];
    return {
      send: async () => {
        if (reply instanceof Error) throw reply;
        return reply;
      },
      close() {},
    };
  };
  return { seen, createClient };
};

describe("parseSentinels", () => {
  test("parses hosts, default port and IPv6", () => {
    expect(parseSentinels(" a:26380, b ,[::1]:5000")).toEqual([
      { host: "a", port: 26380 },
      { host: "b", port: 26379 },
      { host: "::1", port: 5000 },
    ]);
  });

  test("empty means sentinel mode is off", () => {
    expect(parseSentinels("")).toEqual([]);
    expect(sentinelConfig({})).toBeNull();
  });

  test("master name defaults to mymaster", () => {
    expect(sentinelConfig({ VALKEY_SENTINELS: "s1" }).master).toBe("mymaster");
  });
});

describe("withMasterAddress", () => {
  test("keeps scheme, credentials and db", () => {
    expect(
      withMasterAddress("rediss://u:p%40ss@old:6379/2", "10.0.0.5", 6380),
    ).toBe("rediss://u:p%40ss@10.0.0.5:6380/2");
  });

  test("brackets IPv6 hosts", () => {
    expect(withMasterAddress("redis://x:6379", "fe80::1", 7000)).toBe(
      "redis://[fe80::1]:7000",
    );
  });
});

describe("resolveValkeyUrl", () => {
  test("without sentinels returns VALKEY_URL unchanged", async () => {
    expect(await resolveValkeyUrl({ VALKEY_URL: "redis://v:6379" })).toBe(
      "redis://v:6379",
    );
  });

  test("asks sentinels in order and skips failing ones", async () => {
    const { seen, createClient } = fakeClients([
      new Error("connection refused"),
      null,
      ["10.0.0.9", "6379"],
    ]);
    const url = await resolveValkeyUrl(
      {
        VALKEY_URL: "redis://:secret@ignored:6379",
        VALKEY_SENTINELS: "s1,s2:26380,s3",
        VALKEY_SENTINEL_PASSWORD: "sp",
      },
      { createClient },
    );
    expect(url).toBe("redis://:secret@10.0.0.9:6379");
    expect(seen).toEqual([
      "redis://:sp@s1:26379",
      "redis://:sp@s2:26380",
      "redis://:sp@s3:26379",
    ]);
  });

  test("throws with every sentinel's error when none answers", async () => {
    const { createClient } = fakeClients([new Error("down"), null]);
    await expect(
      resolveValkeyUrl(
        { VALKEY_SENTINELS: "a,b", VALKEY_SENTINEL_MASTER: "cap" },
        { createClient },
      ),
    ).rejects.toThrow(/a:26379: down; b:26379: unknown master "cap"/);
  });
});
