import { ipInCidr, parseCidr, parseIp } from "../../../capd/src/policy/ip.js";
import {
  blocksBrowser,
  bypassFor,
  SIGNED_AGENTS,
  signalAction,
  signalIgnored,
} from "../../../capd/src/policy/signals.js";

export const SCORE_CLASSES = {
  clean: ["prod", 0, 0.32],
  mild: ["tri", 0.12, 0.45],
  scraperLow: ["tri", 0.1, 0.45],
  scraperHigh: ["tri", 0.75, 1],
  stealthMid: ["tri", 0.45, 0.745],
  stealthHigh: ["tri", 0.75, 0.98],
  agent: ["tri", 0.45, 0.74],
  solver: ["tri", 0.75, 1],
};

const RESULT_FIELDS = new Set([
  "score",
  "verdict",
  "agent",
  "agent_confidence",
  "agent_verified",
  "flag",
  "solve_ms",
  "visitor",
]);

const ranges = new Map();
const edges = new Map();
const rangeOf = (value) => {
  if (!ranges.has(value)) ranges.set(value, parseCidr(value));
  return ranges.get(value);
};
const covers = (range, { a, b }) => {
  const id = `${a}.${b}`;
  if (!edges.has(id))
    edges.set(id, [parseIp(`${id}.0.0`), parseIp(`${id}.255.255`)]);
  return edges.get(id).every((ip) => ipInCidr(ip, range));
};

export const holds = (cohort, items) => {
  const ips = new Set();
  for (const { kind, value } of items) {
    const want = String(value).toLowerCase();
    if (kind === "asn" && String(cohort.asn) === want) return true;
    if (kind === "country" && cohort.country.toLowerCase() === want)
      return true;
    if (kind === "org" && cohort.org.toLowerCase() === want) return true;
    if (kind === "ua" && cohort.ua.toLowerCase().includes(want)) return true;
    if (kind === "cidr") {
      const range = rangeOf(value);
      if (range && covers(range, cohort)) return true;
    }
    if (kind === "ip" && want.startsWith(`${cohort.a}.${cohort.b}.`))
      ips.add(want);
  }
  return ips.size >= cohort.U;
};

const compare = (op, low, high, want) => {
  if (op === "gte") return low >= want;
  if (op === "gt") return low > want;
  if (op === "lte") return high <= want;
  if (op === "lt") return high < want;
  if (op === "eq") return low === want && high === want;
  return op === "neq" && (high < want || low > want);
};

const met = ({ field, op, value }, cohort, solved, lists) => {
  if (field === "list") {
    if (op !== "in_list" && op !== "not_in_list") return false;
    return !!lists[value] === (op === "in_list");
  }
  if (field === "ip") {
    if (op !== "in" && op !== "not_in") return false;
    const items = value.map((v) => ({
      kind: v.includes("/") ? "cidr" : "ip",
      value: v,
    }));
    return holds(cohort, items) === (op === "in");
  }
  if (field === "flag") {
    const found = String(value).endsWith("*")
      ? solved.flags.some((f) => f.startsWith(value.slice(0, -1)))
      : solved.flags.includes(value);
    return op === "has" ? found : op === "not_has" && !found;
  }
  if (field === "score") {
    if (!solved.score) return false;
    const [, low, high] = SCORE_CLASSES[solved.score];
    return compare(op, low, high, Number(value));
  }
  const at = RESULT_FIELDS.has(field)
    ? solved[field]
    : field === "asn_org"
      ? cohort.org
      : cohort[field];
  if (at === undefined) return false;
  if (op === "is_true") return at === true;
  if (op === "is_false") return at === false;
  if (op === "exists") return at !== "";
  if (op === "not_exists") return at === "";
  if (typeof at === "number") return compare(op, at, at, Number(value));
  const text = String(at).toLowerCase();
  if (op === "in" || op === "not_in")
    return value.some((v) => v.toLowerCase() === text) === (op === "in");
  const want = String(value).toLowerCase();
  if (op === "eq") return text === want;
  if (op === "neq") return text !== want;
  if (op === "contains") return text.includes(want);
  if (op === "not_contains") return !text.includes(want);
  if (op === "starts_with") return text.startsWith(want);
  if (op !== "matches") return false;
  try {
    return new RegExp(value, "i").test(at);
  } catch {
    return false;
  }
};

const judge = ({ rules, lists }, cohort, solved) => {
  const out = { action: null, rule: null, flags: [], factor: 1, harder: null };
  const known = ({ conditions }) =>
    solved || !conditions.some((c) => RESULT_FIELDS.has(c.field));
  const test = (c) => met(c, cohort, solved, lists);
  const hits = ({ match, conditions }) =>
    match === "any" ? conditions.some(test) : conditions.every(test);
  for (const rule of rules) {
    if (!known(rule) || !hits(rule)) continue;
    if (rule.unless?.some((group) => known(group) && hits(group))) continue;
    if (rule.action === "flag") out.flags.push(`rule:${rule.id}`);
    if (rule.action === "harder" && (rule.factor ?? 2) > out.factor)
      Object.assign(out, { factor: rule.factor ?? 2, harder: rule.id });
    if (rule.action === "block" || rule.action === "allow")
      return { ...out, action: rule.action, rule: rule.id };
  }
  return out;
};

const refusalOf = (config, cohort) => {
  if (cohort.browser !== "Non-browser") return null;
  if (config.blockNonBrowserUA) return "non_browser_ua";
  return !cohort.lang && config.requiredHeaders?.includes("accept-language")
    ? "missing_header"
    : null;
};

const refusedAgent = (config, { agent, agent_confidence, agent_verified }) => {
  if (!agent) return false;
  const override =
    agent_verified || !SIGNED_AGENTS.has(agent)
      ? (config.agentActions?.[agent] ?? config.agentActions?.["*"])
      : undefined;
  if (override) return override === "block";
  return (
    !(config.allowVerifiedAgents && agent_verified) &&
    (config.blockAgents === "all" ||
      (config.blockAgents === "identified" && agent_confidence === "high"))
  );
};

const solveOf = (cohort, policy, allowed, moves) => {
  const { config } = policy;
  const { face } = cohort;
  const watching = config.behavior !== "off";
  const marks = config.instrumentation === false ? [] : face.marks;
  const flags = [
    ...marks,
    ...(face.agent ? [`agent:${face.agent}`] : []),
    ...(watching ? (moves ?? face.moves) : []),
  ].filter((f) => !signalIgnored(config, f));
  const solved = {
    flags,
    score: watching ? (moves?.length ? "mild" : face.score) : null,
    verdict: watching ? face.verdict : "",
    agent: face.agent ?? "",
    agent_confidence: face.agent_confidence ?? "",
    agent_verified: !!face.agent_verified,
  };
  const event = (outcome, reason = "", rule = "", extra = []) => ({
    type: "redeem",
    outcome,
    reason,
    rule,
    ...solved,
    flags: [...flags, ...extra],
  });
  const [, low = 0, high = 0] = SCORE_CLASSES[solved.score] ?? [];
  const robotic = (low + high) / 2 >= (config.behaviorThreshold || 0.75);
  const skip =
    !allowed &&
    bypassFor(config, {
      riskFlags: flags,
      agent: {
        detected: !!solved.agent,
        name: solved.agent,
        verified: solved.agent_verified,
      },
      behavior: { verdict: robotic ? "automated" : "" },
    });
  if (skip) {
    const { action, rule, flags: extra } = judge(policy, cohort, solved);
    return action === "block"
      ? event("block", `rule:${rule}`, rule, extra)
      : event("pass", action ? "" : `allowed:${skip}`, rule ?? "", extra);
  }
  if (!allowed && blocksBrowser(config, marks))
    return event("block", "instr_automated_browser");
  if (!allowed && config.behavior === "block" && robotic)
    return event("block", "behavior_automated");
  const { action, rule, flags: extra } = judge(policy, cohort, solved);
  if (action === "block") return event("block", `rule:${rule}`, rule, extra);
  if (action === "allow") return event("pass", "", rule, extra);
  if (refusedAgent(config, solved))
    return event("block", "behavior_agent", "", extra);
  const barred = flags.find(
    (f) => signalAction(config.signalActions, f) === "block",
  );
  if (barred) return event("block", `signal:${barred}`, "", extra);
  const flagged = extra[0]?.slice(5) ?? "";
  return event("pass", "", flagged, extra);
};

const LIMIT = { type: "challenge", outcome: "limit", reason: "rate_limited" };

export function pathsFor(cohort, policy) {
  const asked = judge(policy, cohort, null);
  const refusal = refusalOf(policy.config, cohort);
  const stop =
    asked.action === "block"
      ? { reason: `rule:${asked.rule}`, rule: asked.rule, flags: asked.flags }
      : asked.action !== "allow" && refusal
        ? { reason: refusal, flags: asked.flags }
        : null;
  if (stop) {
    let open = 0;
    const paths = [null];
    for (const [i, [step, w]] of cohort.steps.entries())
      if (step === "limit") paths[i] = [[LIMIT], w];
      else open += w;
    paths[0] = [[{ type: "challenge", outcome: "block", ...stop }], open];
    return { paths, solve: null };
  }
  const allowed = asked.action === "allow";
  const challenge = {
    type: "challenge",
    outcome: "pass",
    flags: asked.flags,
    ...(asked.factor > 1 && {
      reason: `harder_x${asked.factor}`,
      rule: asked.harder,
    }),
  };
  const verified = { type: "siteverify", outcome: "pass" };
  const done = solveOf(cohort, policy, allowed);
  const paths = cohort.steps.map(([step, w]) => {
    if (step === "limit") return [[LIMIT], w];
    if (step === "gone") return [[challenge], w];
    const [kind, what] = step.split(":");
    if (kind === "fail")
      return [
        [challenge, { type: "redeem", outcome: "fail", reason: what }],
        w,
      ];
    const solved =
      kind === "weak" ? solveOf(cohort, policy, allowed, [what]) : done;
    if (solved.outcome === "block" || kind === "unverified")
      return [[challenge, solved], w];
    if (kind === "late")
      return [
        [
          challenge,
          solved,
          { type: "siteverify", outcome: "fail", reason: "token_expired" },
        ],
        w,
      ];
    return [[challenge, solved, verified], w];
  });
  const level = (policy.config.hashwxDifficulty ?? 1_000_000) / 1_000_000;
  return {
    paths,
    solve: cohort.pace && [
      Math.round(cohort.pace[0] * level ** 0.9 * asked.factor),
      cohort.pace[1],
    ],
  };
}
