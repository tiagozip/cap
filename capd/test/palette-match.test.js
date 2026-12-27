import { describe, expect, test } from "bun:test";
import { rank } from "../dashboard/src/polish/global/match.js";
import {
  findTargets,
  readPhrase,
  targetId,
} from "../dashboard/src/polish/global/phrase.js";

const commands = [
  { id: "events", group: "Go to", label: "Events", keywords: "logs" },
  { id: "settings", group: "Go to", label: "Key settings" },
  { id: "protection", group: "Go to", label: "Protection" },
  {
    id: "why",
    group: "Actions",
    label: "Explain the latest block",
    keywords: "why was this blocked, blocked",
  },
  { id: "blocked", group: "Events", label: "Blocked visitors" },
  {
    id: "key",
    group: "Site keys",
    label: "Events in Checkout",
    scope: "Checkout",
  },
];
const first = (q, boost) => rank(q, commands, boost)[0]?.id;

describe("palette ranking", () => {
  test("forgives typos only when nothing matches as typed", () => {
    expect(first("evnts")).toBe("events");
    expect(first("setings")).toBe("settings");
    expect(first("protecton")).toBe("protection");
    expect(rank("zzzzzz", commands)).toEqual([]);
  });

  test("a whole question beats a single matching word", () => {
    expect(first("why was this blocked?")).toBe("why");
    expect(first("blocked")).toBe("blocked");
  });

  test("ignores filler words and finds everyday names", () => {
    expect(first("show me the events")).toBe("events");
    expect(first("logs")).toBe("events");
  });

  test("offers another key's page only when a page is named too", () => {
    expect(first("events in checkout")).toBe("key");
    expect(rank("checkout", commands).some((c) => c.id === "key")).toBe(false);
  });

  test("applies what was picked before", () => {
    expect(first("e", (c) => (c.id === "why" ? 60 : 0))).toBe("why");
  });
});

describe("palette phrases", () => {
  test("reads the verb and the target", () => {
    expect(readPhrase("block 203.0.113.7")).toEqual({
      verb: "block",
      rest: "203.0.113.7",
    });
    expect(readPhrase("ban all traffic from Germany")).toEqual({
      verb: "block",
      rest: "Germany",
    });
    expect(readPhrase("unban AS9009").verb).toBe("unblock");
    expect(readPhrase("why was 203.0.113.7 blocked?")).toEqual({
      verb: "why",
      rest: "203.0.113.7",
    });
  });

  test("finds only targets it recognises", () => {
    const one = (q) => findTargets(q)[0];
    expect(one("203.0.113.7").type).toBe("ip");
    expect(one("10.0.0.0/8").type).toBe("cidr");
    expect(one("AS15169").filter).toBe("asn:15169");
    expect(one("germany").value).toBe("DE");
    expect(findTargets("999.1.1.1")).toEqual([]);
    expect(findTargets("20")).toEqual([]);
    expect(findTargets("dashboard")).toEqual([]);
    expect(
      findTargets("hetzner", {
        networks: [{ name: "Hetzner Online", asn: 24940, n: 5 }],
      })[0].value,
    ).toBe("AS24940");
  });

  test("treats AS9009 and 9009 as the same network", () => {
    expect(targetId({ type: "asn", value: "AS9009" })).toBe(
      targetId({ type: "asn", value: "9009" }),
    );
  });
});
