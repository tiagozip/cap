import { describe, expect, test } from "bun:test";
import {
  fromExplore,
  fromView,
  hoist,
  read,
  TOKEN_FIELDS,
  toView,
  wholeTree,
  write,
} from "../dashboard/src/views/events/filter.js";
import { FILTER_FIELDS } from "../src/events/schema.js";

const toQuery = (entries) => new URLSearchParams(entries).toString();
const moved = (query) => read(toQuery(fromExplore(query)));
const account = { field: "type", op: "eq", value: "account" };

describe("event filters in the address", () => {
  test("the page knows every field the server filters on", () => {
    expect([...TOKEN_FIELDS].sort()).toEqual([...FILTER_FIELDS].sort());
  });

  test("reads the links Events has always written", () => {
    const now = read(
      "f=ip:203.0.113.7&f=-country:US&f=outcome:block&range=7d&q=curl",
    );
    expect(now).toMatchObject({
      filters: ["ip:203.0.113.7", "-country:US", "outcome:block"],
      q: "curl",
      range: "7d",
      keys: null,
      tree: null,
      by: null,
    });
    expect(read("from=1000&to=2000").slice).toEqual({ from: 1000, to: 2000 });
    expect(read("").range).toBe("24h");
    expect(read("f=method:passkey").filters).toEqual(["flag:method:passkey"]);
  });

  test("writes back what it read", () => {
    const query = toQuery(
      write({
        filters: ["country:US"],
        q: "x",
        tree: { $and: [{ field: "score", op: "gt", value: 50 }] },
        range: "30d",
        keys: "all",
        by: "ip",
        split: "country",
        style: "line",
      }),
    );
    expect(toQuery(write(read(query)))).toBe(query);
  });

  test("a broken tree or field is ignored", () => {
    expect(read("tree=nope").tree).toBeNull();
    expect(read("by=nope&style=nope&range=nope")).toMatchObject({
      by: null,
      style: "bar",
      range: "24h",
    });
  });
});

describe("links to Explore", () => {
  test("meant account events of the whole project over 7 days", () => {
    expect(moved("")).toMatchObject({
      filters: ["type:account"],
      range: "7d",
      keys: "all",
      tree: null,
    });
    expect(moved("scope=all").filters).toEqual([]);
    expect(moved("f=type:redeem").filters).toEqual(["type:redeem"]);
  });

  test("keep their filters", () => {
    expect(
      moved("f=account:abc&f=-country:US&f=signal:new_device&range=30d"),
    ).toMatchObject({
      filters: [
        "type:account",
        "-country:US",
        "account:abc",
        "flag:signal:new_device",
      ],
      range: "30d",
      tree: null,
    });
    expect(moved("f=action:login:failed").filters).toEqual([
      "type:account",
      "action:login:failed",
    ]);
    expect(moved("f=fp:a,b").filters).toEqual(["type:account", "fp:a", "fp:b"]);
  });

  test("two signals still both have to be there", () => {
    const now = moved("f=signal:a&f=signal:b");
    expect(now.filters).toEqual(["type:account", "flag:signal:a"]);
    expect(now.tree).toEqual({
      $and: [{ field: "flag", op: "eq", value: "signal:b" }],
    });
  });

  test("keep groups, charts and time slices", () => {
    const either = {
      $or: [
        { field: "country", op: "eq", value: "US" },
        { field: "risk_ato", op: "gt", value: 70 },
      ],
    };
    const now = moved(
      `tree=${encodeURIComponent(JSON.stringify(either))}&group=ip&chart=line&from=10&to=20`,
    );
    expect(now).toMatchObject({
      filters: ["type:account"],
      tree: either,
      by: "ip",
      style: "line",
      slice: { from: 10, to: 20 },
    });
    expect(moved("chart=geo").show).toBe("map");
    expect(moved("chart=heatmap").show).toBe("hours");
  });

  test("open the same saved view", () => {
    expect(moved("view=abc")).toMatchObject({ view: "abc", keys: "all" });
  });
});

describe("saved views", () => {
  test("one saved in 4.1 opens with the same meaning", () => {
    const now = fromView({
      id: "v",
      name: "Risky logins",
      filters: {
        $and: [
          account,
          { field: "action", op: "starts", value: "login:" },
          { field: "outcome", op: "eq", value: "pass" },
          { field: "risk_ato", op: "gt", value: 70 },
          { field: "country", op: "eq", value: "US", off: true },
        ],
      },
      groupBy: "account",
      columns: ["time", "event", "connection", "asn"],
      range: "30d",
      split: { field: "country", limit: 8 },
      chart: "line",
    });
    expect(now).toMatchObject({
      filters: ["type:account", "action:login", "outcome:pass"],
      tree: {
        $and: [
          { field: "risk_ato", op: "gt", value: 70 },
          { field: "country", op: "eq", value: "US", off: true },
        ],
      },
      by: "account",
      columns: ["time", "event", "visitor", "asn"],
      range: "30d",
      split: "country",
      limit: 8,
      style: "line",
      keys: "all",
    });
  });

  test("allowed widget events keep flagged ones, as Explore did", () => {
    const pass = { field: "outcome", op: "eq", value: "pass" };
    expect(fromView({ filters: { $and: [pass] } })).toMatchObject({
      filters: [],
      tree: { $and: [pass] },
    });
  });

  test("a new one opens as it was saved", () => {
    const now = {
      filters: ["country:US", "country:DE", "action:login"],
      tree: { $and: [{ field: "score", op: "gt", value: 50 }] },
      q: "curl",
      range: "7d",
      keys: "this",
      by: null,
      split: "outcome",
      limit: 5,
      style: "bar",
      show: "map",
      columns: null,
    };
    expect(fromView({ id: "v", name: "V", ...toView(now) })).toMatchObject(now);
  });
});

describe("one tree for groups and actions", () => {
  test("same field is any of them, different fields all of them", () => {
    expect(
      wholeTree({
        filters: ["country:US", "country:DE", "-ip:1.1.1.1", "asn:13335"],
        tree: { field: "score", op: "gt", value: 50 },
      }),
    ).toEqual({
      $and: [
        { field: "country", op: "in", value: ["US", "DE"] },
        { field: "ip", op: "neq", value: "1.1.1.1" },
        { field: "asn", op: "eq", value: 13335 },
        { field: "score", op: "gt", value: 50 },
      ],
    });
    expect(wholeTree({})).toBeNull();
    expect(wholeTree({}, "abc")).toEqual({
      $and: [{ field: "site_key", op: "eq", value: "abc" }],
    });
  });

  test("an or group is never pulled apart", () => {
    const either = {
      $or: [
        { field: "country", op: "eq", value: "US" },
        { field: "ip", op: "eq", value: "1.1.1.1" },
      ],
    };
    expect(hoist(either)).toEqual({ filters: [], tree: either });
    expect(hoist({ $and: [either] })).toEqual({
      filters: [],
      tree: { $and: [either] },
    });
  });
});
