import { describe, expect, test } from "bun:test";
import { networkFactor, networksOf } from "../src/account/reputation.js";

const net = (attempts, failures) => ({ attempts, failures });

describe("network reputation", () => {
  test("groups an IP with its range and network", () => {
    expect(networksOf({ ip: "203.0.113.9", asn: 64500 })).toEqual([
      ["ip", "203.0.113.9"],
      ["range", "203.0.113"],
      ["asn", "64500"],
    ]);
    expect(networksOf({ ip: "::ffff:203.0.113.9" })[0]).toEqual([
      "ip",
      "203.0.113.9",
    ]);
    expect(networksOf({ ip: "2001:db8:1:2:aaaa::1" })).toEqual([
      ["ip", "2001:0db8:0001:0002"],
      ["range", "2001:0db8:0001"],
    ]);
    expect(networksOf({ ip: "127.0.0.1", asn: 0 })).toEqual([]);
    expect(networksOf({ ip: "::1" })).toEqual([]);
    expect(networksOf({ ip: "10.0.3.7", asn: 0 })).toEqual([]);
    expect(networksOf({ ip: "100.64.9.1" })).toEqual([]);
    expect(networksOf({ ip: "fd00::5" })).toEqual([]);
    expect(networksOf({})).toEqual([]);
  });

  test("a normal visitor and a busy shared IP keep the normal puzzle", () => {
    expect(networkFactor({}).factor).toBe(1);
    expect(networkFactor({ ip: net(3, 3) }).factor).toBe(1);
    expect(
      networkFactor({ ip: net(2000, 400), range: net(9000, 1500) }),
    ).toEqual({ factor: 1, reasons: [] });
  });

  test("failure-heavy networks pay more, up to the cap", () => {
    expect(networkFactor({ ip: net(5, 5) })).toEqual({
      factor: 1.3,
      reasons: ["ip_failures"],
    });
    expect(networkFactor({ ip: net(8, 8) }).factor).toBe(2);
    expect(networkFactor({ ip: net(500, 500) }, [], 4).factor).toBe(4);
    expect(networkFactor({ ip: net(500, 500) }, [], 3).factor).toBe(3);
    expect(networkFactor({ range: net(20, 20) })).toEqual({
      factor: 1.6,
      reasons: ["range_failures"],
    });
    expect(networkFactor({ asn: net(110, 100) })).toEqual({
      factor: 2,
      reasons: ["asn_failures"],
    });
    expect(networkFactor({ asn: net(200, 100) }).factor).toBe(1);
  });

  test("anonymizing networks cost a little more, consumer VPNs don't", () => {
    expect(networkFactor({}, ["tor"]).factor).toBe(2);
    expect(networkFactor({}, ["datacenter"]).factor).toBe(1.5);
    expect(networkFactor({}, ["vpn"]).factor).toBe(1);
    expect(networkFactor({ ip: net(8, 8) }, ["proxy"])).toEqual({
      factor: 2,
      reasons: ["ip_failures", "proxy"],
    });
  });
});
