import { beforeAll, describe, expect, test } from "bun:test";

let impact;
let checkRule;

beforeAll(async () => {
  globalThis.$state ??= Object.assign((v) => v, { raw: (v) => v });
  globalThis.$derived ??= Object.assign((v) => v, { by: (fn) => fn() });
  const { catalog } = await import("../dashboard/src/lib/catalog.svelte.js");
  const { RULE_FIELDS } = await import("../src/policy/rules.js");
  catalog.fields = RULE_FIELDS;
  impact = await import("../dashboard/src/polish/protection/impact.js");
  ({ checkRule } = await import(
    "../dashboard/src/polish/event-detail/rule-check.js"
  ));
});

const is = (field, value, op = "eq") => ({ field, op, value });
const rule = (extra) => ({
  id: "r",
  name: "Rule",
  enabled: true,
  match: "all",
  action: "block",
  conditions: [is("country", "US")],
  ...extra,
});
const event = (extra) => ({
  type: "redeem",
  country: "US",
  browser: "Chrome",
  flags: [],
  ...extra,
});

describe("rule impact with exceptions", () => {
  test("a matching exception leaves the event out", () => {
    const { test: hits, skipped } = impact.compileRule(
      rule({
        unless: [{ match: "all", conditions: [is("browser", "Firefox")] }],
      }),
    );
    expect(skipped).toEqual([]);
    expect(hits(event())).toBe(true);
    expect(hits(event({ browser: "Firefox" }))).toBe(false);
    expect(hits(event({ country: "DE" }))).toBe(false);
  });

  test("an exception condition events don't record never matches", () => {
    const header = { field: "header", header: "x-a", op: "exists" };
    const groups = (match) =>
      impact.compileRule(
        rule({
          unless: [{ match, conditions: [header, is("browser", "Firefox")] }],
        }),
      );
    const all = groups("all");
    expect(all.skipped).toEqual([header]);
    expect(all.replayed.unless).toBeUndefined();
    expect(all.test(event({ browser: "Firefox" }))).toBe(true);
    const any = groups("any");
    expect(any.skipped).toEqual([header]);
    expect(any.replayed.unless).toEqual([
      { match: "any", conditions: [is("browser", "Firefox")] },
    ]);
    expect(any.test(event({ browser: "Firefox" }))).toBe(false);
  });

  test("an exception on the solve's result waits for the redeem", () => {
    const scored = rule({
      unless: [{ match: "all", conditions: [is("score", 0.5, "lt")] }],
    });
    expect(impact.stageOf(scored)).toBe("challenge");
    const { test: hits } = impact.compileRule(scored);
    expect(hits(event({ type: "challenge", score: 0.1 }))).toBe(true);
    expect(hits(event({ score: 0.1 }))).toBe(false);
  });

  test("lists in exceptions are loaded too", () => {
    const listed = rule({
      unless: [
        { match: "all", conditions: [is("list", "l_office", "in_list")] },
      ],
    });
    expect(impact.listIdsOf(listed)).toEqual(["l_office"]);
  });

  test("checking a rule names the exception that applied", () => {
    const guarded = rule({
      unless: [{ match: "all", conditions: [is("browser", "Firefox")] }],
    });
    const check = (e) => checkRule(guarded, [guarded], event(e), {}, []);
    expect(check().matched).toBe(true);
    expect(check({ browser: "Firefox" })).toMatchObject({
      matched: false,
      except: "browser is Firefox",
    });
  });
});
