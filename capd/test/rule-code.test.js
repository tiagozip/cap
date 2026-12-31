import { beforeAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { extractRuleCode } from "../dashboard/rule-code/extract.mjs";
import { BLOCKED_WITH } from "../dashboard/src/views/protection/defaults.js";
import { CONNECTOR_SIGNALS } from "../src/account/connector-catalog.js";
import { REASON_SIGNALS, SIGNAL_CHECKS } from "../src/account/risk.js";
import { KNOWN_AGENTS, SIGNAL_GROUPS } from "../src/policy/signals.js";

const installed = path.dirname(
  createRequire(import.meta.url).resolve("capjs-core"),
);
const here = path.join(import.meta.dir, "../../core/src");

describe.each([
  ["the installed core", installed],
  ["the core in this repo", here],
])("rule code from %s", (_, core) => {
  let found;
  beforeAll(async () => {
    found = await extractRuleCode({ core });
  });

  const covered = (kind, id) =>
    found.without[id] ||
    (found[kind][id]?.length &&
      found[kind][id].every((key) => found.snippets[key]?.code.trim()));

  test("has the code of every detection Cap can raise", () => {
    const ids = SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id));
    expect(ids.filter((id) => !covered("signals", id))).toEqual([]);
    expect(found.gating.filter((id) => !covered("signals", id))).toEqual([]);
    expect(
      KNOWN_AGENTS.filter(([id]) => !covered("agents", id)).map(([id]) => id),
    ).toEqual([]);
  });

  test("every signal that can block has a row, and says what blocks it", () => {
    const ids = SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id));
    expect(found.gating.filter((id) => !ids.includes(id))).toEqual([]);
    expect(BLOCKED_WITH.automation.toSorted()).toEqual(found.gating.toSorted());
  });

  test("has the code of every account check that isn't a connector's", () => {
    const ids = [
      ...Object.keys(SIGNAL_CHECKS),
      ...Object.values(REASON_SIGNALS),
    ].filter((id) => !CONNECTOR_SIGNALS[id]);
    expect(ids.filter((id) => !covered("account", id))).toEqual([]);
  });

  test("explains every detection in plain words", () => {
    const wanted = {
      signals: SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id)),
      agents: KNOWN_AGENTS.map(([id]) => id),
      account: Object.keys(found.account),
    };
    for (const [kind, ids] of Object.entries(wanted))
      expect(ids.filter((id) => !found.about[kind][id]?.length)).toEqual([]);
    const texts = Object.values(found.about)
      .flatMap((kind) => Object.values(kind))
      .flat();
    expect(texts.filter((t) => /[\u2013\u2014]|undefined/.test(t))).toEqual([]);
  });

  test("shows the statement that raises a detection", () => {
    const codeOf = (kind, id) =>
      found[kind][id].map((key) => found.snippets[key].code).join("\n");
    for (const id of Object.keys(found.signals))
      expect(codeOf("signals", id)).toContain(id);
    expect(Object.values(found.snippets).map((s) => s.code)).not.toContainEqual(
      expect.stringContaining('A("'),
    );
    expect(codeOf("signals", "webdriver_true")).toContain(
      "navigator.webdriver",
    );
    expect(codeOf("signals", "bh_linear_path")).toContain("LINEAR_TOL");
    expect(codeOf("account", "impossible_travel")).toContain("TRAVEL_KMH");
  });

  test("names what it can't find", async () => {
    const copy = mkdtempSync(path.join(tmpdir(), "rule-code-"));
    cpSync(core, path.join(copy, "src"), { recursive: true });
    cpSync(path.join(core, "../package.json"), path.join(copy, "package.json"));
    const file = path.join(copy, "src/behavior.js");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replaceAll('"bh_center_hit"', '"bh_renamed"'),
    );
    const error = await extractRuleCode({ core: path.join(copy, "src") }).then(
      () => null,
      (e) => e,
    );
    rmSync(copy, { recursive: true });
    expect(error?.message).toContain("no code found for bh_center_hit");
  }, 30_000);
});
