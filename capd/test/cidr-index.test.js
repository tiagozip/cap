import { describe, expect, test } from "bun:test";
import { ipKinds, setIntel } from "../src/ipintel.js";
import { isPrivateAddress } from "../src/policy/address.js";
import { cidrIndex, ipInCidr, parseCidr, parseIp } from "../src/policy/ip.js";

const RANGES = [
  "0.0.0.0/0",
  "10.0.0.0/8",
  "10.1.0.0/16",
  "203.0.113.128/25",
  "203.0.113.7/32",
  "::/0",
  "2001:db8::/32",
  "2001:db8:8000::/33",
  "2001:db8::1/128",
  "fe80::/10",
];
const ADDRESSES = [
  "10.1.2.3",
  "10.2.0.1",
  "203.0.113.7",
  "203.0.113.200",
  "255.255.255.255",
  "2001:db8::1",
  "2001:db8:8000::1",
  "2001:db9::1",
  "febf::1",
  "fec0::1",
];

describe("cidrIndex", () => {
  test("finds the same ranges as checking each one", () => {
    const index = cidrIndex();
    for (const range of RANGES) index.add(parseCidr(range), range);
    expect(index.size).toBe(RANGES.length);
    for (const ip of ADDRESSES)
      expect(index.find(parseIp(ip)).sort()).toEqual(
        RANGES.filter((range) => ipInCidr(ip, parseCidr(range))).sort(),
      );
    expect(index.find(parseIp("not an ip"))).toEqual([]);
  });

  test("backs the IP intelligence ranges", () => {
    const loaded = setIntel([
      ["vpn", "198.51.100.0/24"],
      ["datacenter", "198.51.100.0/25"],
      ["proxy", "2001:db8::/32"],
    ]);
    expect(loaded).toBe(3);
    expect(ipKinds({ ip: "198.51.100.9" })).toEqual(["datacenter", "vpn"]);
    expect(ipKinds({ ip: "198.51.100.200" })).toEqual(["vpn"]);
    expect(ipKinds({ ip: "2001:db8::5" })).toEqual(["proxy"]);
    expect(ipKinds({ ip: "185.220.101.4" })).toEqual(["tor"]);
    expect(ipKinds({ ip: "" })).toEqual([]);
    setIntel([]);
  });
});

test("isPrivateAddress covers mapped and 6to4 addresses", () => {
  for (const ip of ["10.0.0.1", "::ffff:10.0.0.1", "2002:0a00:0001::1", "::1"])
    expect(isPrivateAddress(ip)).toBe(true);
  for (const ip of ["8.8.8.8", "::ffff:8.8.8.8", "2002:0808:0808::1"])
    expect(isPrivateAddress(ip)).toBe(false);
});
