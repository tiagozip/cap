import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { botScore, castleSignals, riskScores } from "../src/account/risk.js";
import { ipKinds, setIpLists } from "../src/ipintel.js";

describe("downloaded IP lists", () => {
  afterAll(() => setIpLists([]));

  test("name the type of an address and leave private relays alone", () => {
    expect(ipKinds({ ip: "203.0.114.9" })).toEqual([]);
    setIpLists([
      ["datacenter", "203.0.114.0/24"],
      ["vpn", "203.0.114.0/25"],
      ["tor", "198.51.101.4"],
      ["datacenter", "172.224.0.0/12"],
      ["datacenter", "2a02:26f7::/32"],
    ]);
    expect(ipKinds({ ip: "203.0.114.9" })).toEqual(["datacenter", "vpn"]);
    expect(ipKinds({ ip: "203.0.114.200" })).toEqual(["datacenter"]);
    expect(ipKinds({ ip: "198.51.101.4" })).toEqual(["tor"]);
    expect(ipKinds({ ip: "172.225.10.1" })).toEqual([]);
    expect(ipKinds({ ip: "2a02:26f7:c9c8::1" })).toEqual([]);
    expect(ipKinds({ ip: "172.232.1.1" })).toEqual(["datacenter"]);
  });
});

describe("IP list downloads", async () => {
  const { refreshIpLists, IP_LISTS } = await import("../src/iplists.js");
  const { getServerSettings } = await import("../src/server-settings.js");
  const settings = getServerSettings();
  const realFetch = globalThis.fetch;
  const dir = mkdtempSync(join(tmpdir(), "capd-ip-lists-"));
  const before = settings.ipListUpdates;
  let asked = [];
  const bodies = (least, v6) =>
    Array.from({ length: least }, (_, i) =>
      v6 ? `2a10:${(i + 1).toString(16)}::/48` : `45.${i >> 8}.${i & 255}.0/24`,
    );
  const answer = (list) =>
    list.id === "tor"
      ? Array.from({ length: 120 }, (_, i) => `198.51.101.${i + 1}`)
      : ["# note", "0.0.0.0/0", ...bodies(list.least, list.id.endsWith("6"))];
  const serve = (change = (lines) => lines) => {
    globalThis.fetch = async (url) => {
      asked.push(String(url));
      const list = IP_LISTS.find((l) => l.url === String(url));
      return new Response(change(answer(list)).join("\n"));
    };
  };

  beforeEach(() => {
    asked = [];
  });

  afterAll(() => {
    globalThis.fetch = realFetch;
    settings.ipListUpdates = before;
    setIpLists([]);
    rmSync(dir, { recursive: true, force: true });
  });

  test("download once, drop ranges that are too wide and refresh when old", async () => {
    settings.ipListUpdates = true;
    serve();
    expect(await refreshIpLists(dir)).toBeGreaterThan(5000);
    expect(asked).toHaveLength(IP_LISTS.length);
    expect(ipKinds({ ip: "198.51.101.7" })).toEqual(["tor"]);
    expect(ipKinds({ ip: "45.0.3.9" })).toEqual(["datacenter", "vpn"]);
    expect(ipKinds({ ip: "9.9.9.9" })).toEqual([]);
    expect(readFileSync(join(dir, "vpn-ipv4.txt"), "utf8")).not.toContain(
      "0.0.0.0/0",
    );
    await refreshIpLists(dir);
    expect(asked).toHaveLength(IP_LISTS.length);
  });

  test("keep the last good list when a download is broken", async () => {
    settings.ipListUpdates = true;
    const old = new Date(Date.now() - 3 * 86_400_000);
    const fresh = await import("../src/iplists.js?again");
    for (const { id } of IP_LISTS) utimesSync(join(dir, `${id}.txt`), old, old);
    serve(() => ["<html>Sign in</html>"]);
    await fresh.refreshIpLists(dir);
    expect(asked).toHaveLength(IP_LISTS.length);
    expect(ipKinds({ ip: "198.51.101.7" })).toEqual(["tor"]);
  });

  test("your own list replaces the built-in one and is checked first", async () => {
    const { checkIpList } = await import("../src/iplists.js");
    const url = "https://203.0.114.7/vpn.txt";
    let text = "192.0.5.0/24\n";
    const files = () => readdirSync(dir).filter((f) => f.startsWith("vpn-own"));
    const { webhookAllowPrivate } = settings;
    settings.webhookAllowPrivate = false;
    settings.ipListUpdates = true;
    serve();
    const builtIn = globalThis.fetch;
    globalThis.fetch = async (to, init) =>
      String(to) === url ? new Response(text) : builtIn(to, init);
    try {
      await checkIpList("vpnListUrl", url);
      settings.vpnListUrl = url;
      await refreshIpLists(dir);
      expect(ipKinds({ ip: "192.0.5.9" })).toEqual(["vpn"]);
      expect(ipKinds({ ip: "45.0.3.9" })).toEqual(["datacenter"]);
      expect(files()).toHaveLength(1);
      text = "<html>Sign in</html>";
      await expect(checkIpList("vpnListUrl", url)).rejects.toThrow(
        "no IP addresses",
      );
      await expect(
        checkIpList("torListUrl", "https://127.0.0.1/tor.txt"),
      ).rejects.toThrow("private or local");
      settings.vpnListUrl = "";
      await refreshIpLists(dir);
      expect(ipKinds({ ip: "192.0.5.9" })).toEqual([]);
      expect(ipKinds({ ip: "45.0.3.9" })).toEqual(["datacenter", "vpn"]);
      expect(files()).toHaveLength(0);
    } finally {
      settings.webhookAllowPrivate = webhookAllowPrivate;
      settings.vpnListUrl = "";
    }
  });

  test("the schedule decides when a list is old", async () => {
    settings.ipListUpdates = true;
    serve();
    const old = new Date(Date.now() - 3 * 3_600_000);
    for (const { id } of IP_LISTS) utimesSync(join(dir, `${id}.txt`), old, old);
    const fresh = await import("../src/iplists.js?schedule");
    await fresh.refreshIpLists(dir);
    expect(asked).toHaveLength(0);
    settings.ipListHours = 2;
    try {
      await fresh.refreshIpLists(dir);
      expect(asked).toHaveLength(IP_LISTS.length);
    } finally {
      settings.ipListHours = 24;
    }
  });

  test("stop using the lists when they're switched off", async () => {
    settings.ipListUpdates = false;
    serve();
    await refreshIpLists(dir);
    expect(asked).toEqual([]);
    expect(ipKinds({ ip: "198.51.101.7" })).toEqual([]);
  });
});

describe("IP scoring", () => {
  test("counts only the strongest type of one IP", () => {
    expect(riskScores(["datacenter_ip", "vpn_access", "proxy_ip"])).toEqual(
      riskScores(["datacenter_ip"]),
    );
    expect(riskScores(["tor_ip", "datacenter_ip"])).toEqual(
      riskScores(["tor_ip"]),
    );
    expect(botScore(["datacenter_ip", "vpn_access"], { score: 0.1 })).toBe(
      botScore(["datacenter_ip"], { score: 0.1 }),
    );
    expect(
      riskScores(["datacenter_ip", "vpn_access"], {
        overrides: { vpn_access: [50, 0] },
      }),
    ).toEqual({ ato: 50, abuse: 30 });
  });

  test("flags shared IPs and IPs of blocked users, but not both", () => {
    const at = (s, config) =>
      castleSignals({ ip_kinds: [], ...s }, [], {}, config);
    expect(at({ ip_accounts_24h: 24 })).toEqual([]);
    expect(at({ ip_accounts_24h: 25 })).toEqual(["busy_ip"]);
    expect(at({ ip_accounts_24h: 5 }, { ipDayAccounts: 5 })).toEqual([
      "busy_ip",
    ]);
    expect(at({ ip_accounts_24h: 2, ip_blocked_accounts_7d: 1 })).toEqual([
      "blocked_user_ip",
    ]);
    expect(at({ ip_accounts_24h: 90, ip_blocked_accounts_7d: 1 })).toEqual([
      "busy_ip",
    ]);
  });

  test("a failing IP doesn't pay twice for being busy", () => {
    expect(riskScores(["high_activity_ip", "busy_ip"])).toEqual(
      riskScores(["high_activity_ip"]),
    );
  });
});
