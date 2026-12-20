import { afterEach, describe, expect, test } from "bun:test";
import {
  botScore,
  castleSignals,
  FAST_SOLVE_MS,
  riskScores,
  SCORE_WEIGHTS,
} from "../src/account/risk.js";
import { ipKinds, parseIntel, setIntel } from "../src/ipintel.js";
import { setHeaders } from "../src/settings-cache.js";

const headers = (h) => new Headers(h);

describe("ip kinds", () => {
  afterEach(() => {
    setIntel([]);
    setHeaders({ ipHeader: "", countryHeader: "", asnHeader: "" });
  });

  test("come from known hosting, vpn and tor networks", () => {
    expect(ipKinds({ ip: "3.0.0.1", asn: 16509 })).toEqual(["datacenter"]);
    expect(ipKinds({ ip: "89.187.160.1", asn: 60068 })).toEqual([
      "datacenter",
      "vpn",
    ]);
    expect(ipKinds({ ip: "193.32.249.1", asn: 39351 })).toEqual(["vpn"]);
    expect(ipKinds({ ip: "185.220.101.5", asn: 64500 })).toEqual(["tor"]);
    expect(
      ipKinds({ ip: "2a00:da00:f460:f800::1", asn: 8560, country: "T1" }),
    ).toEqual(["datacenter", "tor"]);
    expect(ipKinds({ ip: "109.70.100.2", asn: 208323 })).toEqual(["tor"]);
    expect(ipKinds({ ip: "81.84.1.1", asn: 2860, asn_org: "NOS" })).toEqual([]);
  });

  test("read the network's name but not a bare AS number", () => {
    expect(ipKinds({ asn: 1, asn_org: "Example Hosting Ltd" })).toEqual([
      "datacenter",
    ]);
    expect(ipKinds({ asn: 1, asn_org: "Fast VPN Inc" })).toEqual(["vpn"]);
    expect(ipKinds({ asn: 1, asn_org: "Big Proxies LLC" })).toEqual(["proxy"]);
    expect(ipKinds({ asn: 1, asn_org: "AS1" })).toEqual([]);
  });

  test("find a proxy from proxy headers but not from a forwarded chain", () => {
    setHeaders({ ipHeader: "X-Forwarded-For" });
    expect(
      ipKinds(
        { ip: "198.51.100.1" },
        headers({ "x-forwarded-for": "10.0.0.2, 198.51.100.1" }),
      ),
    ).toEqual([]);
    expect(
      ipKinds({ ip: "198.51.100.1" }, headers({ "proxy-connection": "keep" })),
    ).toEqual(["proxy"]);
  });

  test("operator files add IPs, ranges and networks", () => {
    const n = setIntel([
      ...parseIntel("# exits\n198.51.100.7\n\n2001:db8::9\n", "tor"),
      ...parseIntel("vpn 203.0.113.0/24\nproxy AS64501\nbogus 1.2.3.4\n"),
    ]);
    expect(n).toBe(4);
    expect(ipKinds({ ip: "198.51.100.7" })).toEqual(["tor"]);
    expect(ipKinds({ ip: "2001:db8::9" })).toEqual(["tor"]);
    expect(ipKinds({ ip: "203.0.113.200" })).toEqual(["vpn"]);
    expect(ipKinds({ ip: "192.0.2.1", asn: 64501 })).toEqual(["proxy"]);
    expect(ipKinds({ ip: "1.2.3.4" })).toEqual([]);
  });
});

describe("network signals", () => {
  test("map ip kinds to castle names and weigh in on both scores", () => {
    const names = castleSignals({}, [], {
      ipKinds: ["datacenter", "tor", "vpn", "proxy"],
    });
    expect(names).toEqual([
      "datacenter_ip",
      "tor_ip",
      "vpn_access",
      "proxy_ip",
    ]);
    for (const n of names) expect(SCORE_WEIGHTS[n]).toBeDefined();
    const s = riskScores(names);
    expect(s.ato).toBeGreaterThan(0);
    expect(s.abuse).toBeGreaterThan(0);
  });

  test("a vpn alone stays light", () => {
    expect(riskScores(["vpn_access"])).toEqual({ ato: 10, abuse: 10 });
  });
});

describe("bot score", () => {
  test("is null without a token or a measured score", () => {
    expect(botScore([])).toBeNull();
    expect(botScore(["headless_browser"])).toBeNull();
  });

  test("is zero for a clean token and keeps the interaction score", () => {
    expect(botScore([], { token: true, solveMs: 900 })).toBe(0);
    expect(botScore([], { token: true, score: 0.42 })).toBe(0.42);
    expect(botScore([], { score: 0.42 })).toBe(0.42);
  });

  test("adds solve timing, agents and bot signals", () => {
    expect(botScore([], { token: true, solveMs: FAST_SOLVE_MS - 1 })).toBe(0.3);
    expect(botScore([], { token: true, solveMs: FAST_SOLVE_MS })).toBe(0);
    expect(
      botScore([], { token: true, agent: { name: "x", verified: false } }),
    ).toBe(0.6);
    expect(
      botScore([], { token: true, agent: { name: "x", verified: true } }),
    ).toBe(0.3);
    expect(botScore(["headless_browser"], { token: true })).toBe(0.8);
    const loud = botScore(["headless_browser", "datacenter_ip", "tor_ip"], {
      token: true,
      score: 0.9,
      solveMs: 3,
    });
    expect(loud).toBeGreaterThan(0.99);
    expect(loud).toBeLessThanOrEqual(1);
  });

  test("ignores signals that say nothing about automation", () => {
    expect(botScore(["new_country", "new_device"], { token: true })).toBe(0);
  });
});
