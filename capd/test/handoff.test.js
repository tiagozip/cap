import { describe, expect, test } from "bun:test";
import { castleSignals } from "../src/account/risk.js";
import { noteSolve } from "../src/policy/decide.js";
import { askerMark, handoffFlags } from "../src/policy/handoff.js";

const SECRET = "meow".repeat(8);
const visitor = { ua: "Mozilla/5.0 meow", asn: 3352 };

describe("who asked for the puzzle against who solved it", () => {
  const solvedBy = (ctx, asker = visitor) =>
    handoffFlags(SECRET, askerMark(SECRET, asker), { ...visitor, ...ctx });

  test("the same browser on the same network is clean", () => {
    expect(solvedBy({})).toEqual([]);
    expect(solvedBy({ ip: "1.2.3.4" })).toEqual([]);
  });

  test("another browser or another network is flagged on its own", () => {
    expect(solvedBy({ ua: "python-requests/3" })).toEqual([
      "solver_browser_changed",
    ]);
    expect(solvedBy({ asn: 12430 })).toEqual(["solver_network_changed"]);
    expect(solvedBy({ ua: "", asn: 12430 })).toEqual([
      "solver_browser_changed",
      "solver_network_changed",
    ]);
  });

  test("an unknown network, private relay and Tor are never flagged", () => {
    expect(solvedBy({ asn: 0 })).toEqual([]);
    expect(solvedBy({}, { ...visitor, asn: 0 })).toEqual([]);
    expect(solvedBy({ asn: 36183 }, { ...visitor, asn: 13335 })).toEqual([]);
    expect(solvedBy({ asn: 12430, country: "T1" })).toEqual([]);
  });

  test("a puzzle from before the update isn't flagged", () => {
    expect(handoffFlags(SECRET, undefined, visitor)).toEqual([]);
  });

  test("the mark reveals neither the browser nor the network", () => {
    const mark = askerMark(SECRET, visitor);
    expect(JSON.stringify(mark)).toMatch(/^\["[\w-]{8}","[\w-]{8}"\]$/);
    expect(askerMark("purr".repeat(8), visitor)).not.toEqual(mark);
  });

  test("it reaches rules and the risk score", () => {
    const ctx = {};
    const result = { riskFlags: ["canvas_noise"] };
    noteSolve(ctx, result, ["solver_browser_changed"]);
    expect(ctx.flags).toEqual(["canvas_noise", "solver_browser_changed"]);
    expect(castleSignals({}, [], { flags: ctx.flags })).toContain(
      "solver_browser_changed",
    );
  });
});
