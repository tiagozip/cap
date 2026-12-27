import { randomBytes } from "node:crypto";
import { db, hgetall } from "#db";
import { defer, every, later, runtime } from "#platform";
import { record } from "../audit.js";
import { expandRange, resolveRange } from "../events/analytics.js";
import { getStore } from "../events/index.js";
import { profileQueries } from "../events/profile-queries.js";
import { flagLabel } from "../policy/webhook-services.js";
import { allowPrivate, notifyReview } from "../policy/webhooks.js";
import { openSecret, sealSecret } from "../secret-box.js";
import { CUSTOM_PREFIX, getCustomSignals } from "./custom-signals.js";
import { listPanels, panelUser, viewPanel } from "./panels.js";
import { decideAccount, reviewQueue, reviewVerdicts } from "./review.js";
import { groupQueue } from "./review-groups.js";
import {
  deleteRuns,
  dropRuns,
  logPrompt,
  logUsers,
  RUNS_KEPT,
  readLog,
  readLogUser,
  readRuns,
  writeRuns,
} from "./review-log.js";
import {
  askerFor,
  CLAUDE_MODELS,
  EFFORTS,
  RunStop,
  systemFor,
} from "./review-model.js";
import {
  disconnectWorker,
  WORKER_NAMES,
  WORKERS,
  workerReady,
  workerState,
} from "./review-worker.js";
import { keysOf, projectSettings } from "./scope.js";

export const PROVIDERS = ["claude", "claude-code", "codex", "compatible"];
export const EVERY_HOURS = [1, 6, 24];
export const ACTS = ["block", "challenge", "allow"];
export const LIMIT_MAX = 200;
export const INSTRUCTIONS_MAX = 2_000;
export const KEEP_DAYS = [0, 7, 30, 90];

const AGENTS = "reviewagents";
const LOCK_SECONDS = 600;
const PARALLEL = 4;
const PROJECTS = 3;
const SKIP_MAX = 2_500;
const PAGE = 50;
const PAGES_MAX = 20;
const PANEL_TEXT_MAX = 4_000;
const HINT_DAYS = 90;
const DAY = 86_400_000;
const AGENT_ACTOR = { type: "cap", name: "Review agent" };

const agentKey = (sk) => `ragent:${sk}`;
const lockKey = (sk) => `ragentlock:${sk}`;
const stopKey = (sk) => `ragentstop:${sk}`;
const hintKey = (sk) => `reviewhint:${sk}`;

const parse = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const DEFAULTS = {
  enabled: false,
  provider: "claude",
  url: "",
  model: CLAUDE_MODELS[0],
  effort: EFFORTS[1],
  every: 24,
  limit: 50,
  instructions: "",
  acts: [],
  keep: 0,
  names: false,
  panels: false,
};

const readAgent = async (sk) => parse(await db.get(agentKey(sk)));

const publicAgent = (agent) => ({
  ...Object.fromEntries(
    Object.entries(DEFAULTS).map(([k, v]) => [k, agent?.[k] ?? v]),
  ),
  hasKey: !!agent?.sealed,
});

const settled = (runs, running) =>
  runs.map((run, i) =>
    run.ms !== null
      ? run
      : i === 0 && running
        ? { ...run, running: true }
        : { ...run, ms: 0, error: "Cap restarted during this run" },
  );

async function readState(sk) {
  const [agent, runs, lock] = await Promise.all([
    readAgent(sk),
    readRuns(sk),
    db.exists(lockKey(sk)),
  ]);
  const running = Number(lock) > 0;
  const list = settled(runs, running);
  return {
    agent: publicAgent(agent),
    running,
    runs: list,
    next: agent?.enabled
      ? list.length
        ? list[0].at + agent.every * 3_600_000
        : Date.now()
      : null,
  };
}

export async function getReviewAgent(sk) {
  const [state, worker] = await Promise.all([readState(sk), workerState(sk)]);
  return { ...state, worker };
}

export async function getReviewRun(sk, id) {
  const { runs } = await readState(sk);
  const at = runs.findIndex((r) => r.id === id);
  if (at < 0) return null;
  const log = await readLog(sk, id);
  return {
    run: runs[at],
    newer: runs[at - 1]?.id ?? null,
    older: runs[at + 1]?.id ?? null,
    ...log,
  };
}

export const getReviewRunUser = (sk, id, account) =>
  readLogUser(sk, id, account);

export async function stopReviewAgent(sk) {
  const [run] = await readRuns(sk);
  if (!run || run.ms !== null || !(await db.exists(lockKey(sk))))
    return { error: "The review agent isn't running" };
  await db.send("SET", [stopKey(sk), run.id, "EX", String(LOCK_SECONDS)]);
  return { success: true };
}

function cleanUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return { error: "Enter the model's URL" };
  if (raw.length > 2_048 || !URL.canParse(raw))
    return { error: "That URL isn't valid" };
  const url = new URL(raw);
  if (url.username || url.password)
    return { error: "Put the API key in its own field, not in the URL" };
  if (url.protocol === "http:" && !allowPrivate())
    return {
      error:
        "The URL has to start with https://. For a model on your own network, let Cap reach private addresses in the Network settings first",
    };
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return { error: "The URL has to start with https://" };
  return { url: `${url.origin}${url.pathname.replace(/\/+$/, "")}` };
}

export async function saveReviewAgent(sk, input) {
  const current = { ...DEFAULTS, ...(await readAgent(sk)) };
  const next = { ...current };
  for (const field of Object.keys(DEFAULTS))
    if (input[field] !== undefined) next[field] = input[field];
  next.instructions = String(next.instructions).trim();
  next.acts = ACTS.filter((a) => next.acts.includes(a));
  if (WORKERS[next.provider]) {
    next.url = "";
    next.model = String(next.model).trim();
    if (!/^(?!-)[\w.:/[\]-]*$/.test(next.model))
      return { error: "That model name isn't valid" };
  } else if (next.provider === "claude") {
    next.url = "";
    if (!CLAUDE_MODELS.includes(next.model))
      return { error: `Pick one of ${CLAUDE_MODELS.join(", ")}` };
  } else {
    const { url, error } = cleanUrl(next.url);
    if (error) return { error };
    next.url = url;
    next.model = String(next.model).trim();
    if (!next.model) return { error: "Enter the model's name" };
  }
  const moved = next.provider !== current.provider || next.url !== current.url;
  if (moved) delete next.sealed;
  const key = input.key?.trim();
  if (key) {
    next.sealed = sealSecret(sk, key);
    if (!next.sealed)
      return { error: "Set ADMIN_KEY so Cap can encrypt the API key" };
  } else if (input.key === null) delete next.sealed;
  if (next.enabled && next.provider === "claude" && !next.sealed)
    return { error: "Enter an API key" };
  const asks = (a) =>
    JSON.stringify([
      a.provider,
      a.url,
      a.model,
      a.effort,
      a.instructions,
      a.names,
      a.panels,
    ]);
  if (!current.rev || asks(next) !== asks(current))
    next.rev = randomBytes(6).toString("hex");
  await db.set(agentKey(sk), JSON.stringify(next));
  if (next.enabled) await db.send("SADD", [AGENTS, sk]);
  else await db.send("SREM", [AGENTS, sk]);
  return { agent: publicAgent(next) };
}

export async function deleteReviewAgent(sk) {
  await Promise.all([
    db.del(agentKey(sk)),
    deleteRuns(sk),
    disconnectWorker(sk),
    db.del(hintKey(sk)),
    db.send("SREM", [AGENTS, sk]),
  ]);
}

const publicHint = ({ decision, reason, at, model, run }) => ({
  decision,
  reason,
  at,
  model,
  run,
});

export async function reviewHints(sk, rows) {
  if (!rows.length) return {};
  const raw = await db.send("HMGET", [
    hintKey(sk),
    ...rows.map((row) => row.account),
  ]);
  return Object.fromEntries(
    rows.flatMap((row, i) => {
      const hint = parse(raw?.[i]);
      return hint && hint.seen >= row.last
        ? [[row.account, publicHint(hint)]]
        : [];
    }),
  );
}

async function pruneHints(sk) {
  const oldest = Date.now() - HINT_DAYS * DAY;
  const stale = Object.entries((await hgetall(hintKey(sk))) ?? {})
    .filter(([, raw]) => !(parse(raw)?.at > oldest))
    .map(([account]) => account);
  if (stale.length) await db.send("HDEL", [hintKey(sk), ...stale]);
}

async function waiting(sk, agent) {
  const known = new Map(
    Object.entries((await hgetall(hintKey(sk))) ?? {}).map(([account, raw]) => [
      account,
      parse(raw),
    ]),
  );
  const siteKey = await keysOf(sk);
  const { from, to } = resolveRange(
    await expandRange(siteKey, { range: "all" }),
  );
  const judged = [...known]
    .filter(([, hint]) => hint?.rev === agent.rev)
    .map(([account]) => account);
  const seen = await profileQueries(getStore()).clusterMembers(
    { siteKey, from, to },
    judged.slice(0, SKIP_MAX),
  );
  const skip = seen
    .filter(({ v, last }) => known.get(v).seen >= last)
    .map(({ v }) => v);
  const exact = judged.length <= SKIP_MAX;
  const enough = agent.limit + (exact ? 0 : 1);
  const found = [];
  let later = 0;
  for (let page = 1; page <= PAGES_MAX; page++) {
    const queue = await reviewQueue(sk, {
      from,
      to,
      page,
      limit: PAGE,
      skip,
    });
    if (!queue) throw new RunStop("This server doesn't keep account events");
    for (const row of queue.rows) {
      const hint = known.get(row.account);
      if (hint?.rev === agent.rev && hint.seen >= row.last) continue;
      found.push({ ...row, threshold: queue.threshold });
    }
    later = exact ? Math.max(queue.total - page * PAGE, 0) : 0;
    if (found.length >= enough || page * PAGE >= queue.total) break;
  }
  const queue = found.slice(0, agent.limit);
  return {
    groups: await groupQueue(sk, { siteKey, to }, queue),
    hints: Object.fromEntries(known),
    total: queue.length,
    left: Math.max(found.length - agent.limit, 0) + later,
  };
}

const SKIPPED_PARTS = new Set(["button", "menu", "form", "frame", "divider"]);
const SKIPPED_FIELDS =
  /^(type|id|tone|icon|action|data|url|src|image|avatar|poster|user|account|confirm|kind|language|actions|buttons|submit)$/;

export function panelText(node, out = []) {
  if (typeof node === "string" || typeof node === "number") {
    if (String(node).trim()) out.push(String(node).trim());
  } else if (Array.isArray(node)) {
    for (const item of node) panelText(item, out);
  } else if (node && typeof node === "object" && !SKIPPED_PARTS.has(node.type))
    for (const [field, value] of Object.entries(node))
      if (!SKIPPED_FIELDS.test(field)) panelText(value, out);
  return out;
}

async function readPanels(sk, siteKey, account) {
  const panels = (await listPanels(sk)).filter(
    (p) => p.enabled && p.places.includes("review"),
  );
  if (!panels.length) return [];
  const user = await panelUser(sk, account);
  if (!user) return [];
  const views = await Promise.all(
    panels.map(async (panel) => {
      const view = await viewPanel(sk, panel, {
        request: crypto.randomUUID(),
        site_key: siteKey,
        project: sk,
        place: "review",
        user,
        reviewer: AGENT_ACTOR,
      });
      if (view.error) return null;
      const text = panelText(view.body).join("\n").slice(0, PANEL_TEXT_MAX);
      return text && { name: panel.name, text };
    }),
  );
  return views.filter(Boolean);
}

const iso = (ms) => new Date(ms).toISOString();
const named = (value) => (value ? value : undefined);

export function factsOf(
  row,
  { names = false, panels = [], signals = {} } = {},
) {
  const label = row.label ?? "";
  const domain = /@([^@\s]+)$/.exec(label)?.[1];
  return {
    ...(names && label && { name: label }),
    ...(!names && domain && { email_domain: domain }),
    scores: row.scores,
    events: row.events,
    first_seen: iso(row.first),
    last_seen: iso(row.last),
    results: row.outcomes,
    failed_logins: row.failed,
    successful_logins: row.succeeded,
    different: row.counts,
    signals: row.signals.map((s) =>
      flagLabel(s.startsWith("account:") ? s : `signal:${s}`, signals),
    ),
    rules: row.rules.map((r) => ({
      rule: r.name,
      action: r.action,
      events: r.n,
    })),
    networks: row.ips.map((ip) => ({
      network: named(ip.org),
      country: named(ip.country),
      events: ip.n,
      last: iso(ip.last),
    })),
    devices: row.devices.map((d) => ({
      browser: named(d.browser),
      os: named(d.os),
      events: d.n,
      last: iso(d.last),
    })),
    recent_events: row.recent.map((e) => ({
      at: iso(e.ts),
      event: e.event_action,
      result: e.event_outcome,
      city: named(e.city),
      country: named(e.country),
      network: named(e.org),
      browser: named(e.browser),
      os: named(e.os),
      takeover: e.risk_ato,
      abuse: e.risk_abuse,
    })),
    ...(panels.length && { panels }),
  };
}

async function takeLock(sk) {
  const token = randomBytes(8).toString("hex");
  const got = await db.send("SET", [
    lockKey(sk),
    token,
    "NX",
    "EX",
    String(LOCK_SECONDS),
  ]);
  if (got !== "OK") return null;
  return {
    extend: () => db.send("EXPIRE", [lockKey(sk), String(LOCK_SECONDS)]),
    release: async () => {
      if ((await db.get(lockKey(sk)).catch(() => null)) === token)
        await db.del(lockKey(sk)).catch(() => {});
    },
  };
}

class Stopped extends RunStop {}

async function stopped(sk, agent, run) {
  if ((await db.get(stopKey(sk))) === run.id) throw new Stopped("Stopped");
  const now = await readAgent(sk);
  if (now?.rev !== agent.rev || (agent.enabled && !now.enabled))
    throw new Stopped("The agent's settings changed during this run");
}

const HALT_EVERY = 1_000;

const haltOf = () => {
  const abort = new AbortController();
  const { promise, reject } = Promise.withResolvers();
  promise.catch(() => {});
  return {
    promise,
    signal: abort.signal,
    now: (reason) => {
      reject(reason);
      abort.abort();
    },
  };
};

async function judge(job, group, rows) {
  const { sk, siteKey, agent, ask, signals, run, sample, saveRun, halt } = job;
  const at = Date.now();
  const tries = [];
  const users = rows.map((row, i) => ({
    account: row.account,
    as: `A${i + 1}`,
    label: row.label,
    at,
    ms: null,
    state: "asking",
    decision: null,
    reason: "",
    applied: false,
    error: null,
    ask: rows[0].account,
    group: group.size,
  }));
  const { shares, group: shared } = await group.linked(rows, job.hints);
  const facts = {
    now: iso(at),
    risky_from: rows[0].threshold,
    ...(shared && { group: shared }),
    accounts: await Promise.all(
      rows.map(async (row, i) => ({
        account: users[i].as,
        ...factsOf(row, {
          names: agent.names,
          panels: agent.panels
            ? await readPanels(sk, siteKey, row.account)
            : [],
          signals,
        }),
        ...(shares?.has(row.account) && { shares: shares.get(row.account) }),
      })),
    ),
  };
  const save = async () => {
    if (await db.exists(agentKey(sk)))
      await logUsers(sk, run.id, users, { facts, tries });
  };
  await save();
  try {
    const answers = await Promise.race([
      ask(facts, tries, halt.signal),
      halt.promise,
    ]);
    for (const [i, user] of users.entries()) {
      await stopped(sk, agent, run);
      const answer = answers[user.as];
      Object.assign(user, answer, { ms: Date.now() - at });
      if ((await reviewVerdicts(sk, [user.account]))[user.account]) {
        run.skipped++;
        user.state = "skipped";
        continue;
      }
      run.looked++;
      run[answer.decision]++;
      const hint = {
        ...answer,
        at: Date.now(),
        model: tries.at(-1)?.model ?? agent.model,
        rev: agent.rev,
        run: run.id,
        seen: rows[i].last,
      };
      job.hints[user.account] = hint;
      await db.send("HSET", [hintKey(sk), user.account, JSON.stringify(hint)]);
      const now = await readAgent(sk);
      const applied =
        now?.acts.includes(answer.decision) &&
        (await decideAccount(sk, user.account, {
          decision: answer.decision,
          note: answer.reason,
          expires: now.keep ? now.keep * 86_400 : null,
          by: "agent",
        }));
      user.applied = !!applied?.success;
      user.state = "done";
      if (user.applied) run.applied++;
      const { account, label } = user;
      sample.push({ account, label, ...answer, applied: user.applied });
    }
    await save();
  } catch (e) {
    for (const user of users)
      if (user.state === "asking")
        Object.assign(user, {
          ms: Date.now() - at,
          decision: null,
          reason: "",
          state: e instanceof Stopped ? "stopped" : "failed",
          error: e instanceof RunStop ? e.message : "Something went wrong",
        });
    await save().catch(() => {});
    throw e;
  } finally {
    for (const t of tries) {
      run.input += t.input;
      run.cached += t.cached;
      run.output += t.output;
    }
    await saveRun();
  }
}

const RANK = { block: 0, challenge: 1, allow: 2, unsure: 3 };
const SAMPLE = 10;

async function work(sk, agent, lock, trigger) {
  const [siteKey] = await keysOf(sk);
  const run = {
    id: `${Date.now().toString(36)}${randomBytes(4).toString("hex")}`,
    at: Date.now(),
    ms: null,
    trigger,
    provider: agent.provider,
    model: agent.model,
    effort: agent.effort,
    acts: agent.acts,
    total: 0,
    looked: 0,
    block: 0,
    challenge: 0,
    allow: 0,
    unsure: 0,
    skipped: 0,
    applied: 0,
    left: 0,
    input: 0,
    cached: 0,
    output: 0,
    error: null,
  };
  const sample = [];
  const halt = haltOf();
  const watch = setInterval(
    () => stopped(sk, agent, run).catch(halt.now),
    HALT_EVERY,
  );
  const earlier = settled(await readRuns(sk), false);
  const saveRun = async () => {
    if (!(await db.exists(agentKey(sk)))) return;
    await writeRuns(sk, [run, ...earlier]);
  };
  await saveRun();
  await dropRuns(sk, earlier.slice(RUNS_KEPT - 1));
  try {
    const key = agent.sealed ? openSecret(sk, agent.sealed) : null;
    if (agent.sealed && !key)
      throw new RunStop("Cap can't read the API key, so enter it again");
    const { groups, hints, total, left } = await waiting(sk, agent);
    run.left = left;
    run.total = total;
    await saveRun();
    if (total) await logPrompt(sk, run.id, systemFor(agent.instructions));
    const ask = total ? await askerFor({ ...agent, sk, key }) : null;
    const job = {
      sk,
      siteKey,
      agent,
      ask,
      run,
      sample,
      hints,
      saveRun,
      halt,
      signals: Object.fromEntries(
        (await getCustomSignals(sk)).map((s) => [
          `${CUSTOM_PREFIX}${s.id}`,
          s.name,
        ]),
      ),
    };
    let stop = null;
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        while (groups.length && !stop) {
          const group = groups.shift();
          for (const rows of group.parts) {
            if (stop) break;
            await lock.extend();
            await judge(job, group, rows).catch((e) => {
              stop ??= e;
            });
          }
        }
      }),
    );
    if (stop) throw stop;
    await pruneHints(sk);
  } catch (e) {
    if (!(e instanceof RunStop))
      console.error(`[cap] the review agent failed for ${sk}:`, e);
    run.error = e instanceof RunStop ? e.message : "Something went wrong";
  }
  clearInterval(watch);
  run.ms = Date.now() - run.at;
  await saveRun();
  await db.del(stopKey(sk));
  if (run.applied)
    await record({
      project: sk,
      kind: "accounts",
      summary: `decided on ${run.applied} ${run.applied === 1 ? "user" : "users"} in Review`,
      count: run.applied,
      actor: AGENT_ACTOR,
      detail: {
        sample: sample
          .filter((s) => s.applied)
          .slice(0, SAMPLE)
          .map((s) => ({ kind: "user", value: s.account })),
      },
    }).catch(() => {});
  if (run.looked || (run.error && !earlier[0]?.error))
    await notifyReview(sk, {
      ...run,
      sample: sample
        .sort((a, b) => RANK[a.decision] - RANK[b.decision])
        .slice(0, SAMPLE),
    }).catch(() => {});
  return run;
}

export async function runReviewAgent(sk, trigger = "schedule") {
  const agent = await readAgent(sk);
  if (!agent) return { error: "Set up the review agent first" };
  if (agent.provider === "claude" && !agent.sealed)
    return { error: "Enter an API key" };
  if (WORKERS[agent.provider] && !(await workerReady(sk, agent.provider)))
    return {
      error: `${WORKER_NAMES[agent.provider]} isn't connected right now`,
    };
  if (!profileQueries(getStore()))
    return { error: "This server doesn't keep account events" };
  const lock = await takeLock(sk);
  if (!lock)
    return { error: "The review agent is already running", busy: true };
  return {
    done: work(sk, agent, lock, trigger).finally(lock.release),
  };
}

let lanes = 0;

async function runIfDue(sk) {
  const { agent, next, running } = await readState(sk);
  const exists =
    (await db.exists(`project:${sk}`)) || (await db.exists(`key:${sk}`));
  if (!agent.enabled || !exists) {
    await db.send("SREM", [AGENTS, sk]);
    return false;
  }
  if (running || next > Date.now()) return false;
  if (!(await projectSettings(sk)).enabled) return false;
  const { done } = await runReviewAgent(sk);
  if (!done) return false;
  await done;
  return true;
}

export async function runDueReviewAgents() {
  if (lanes >= PROJECTS || !profileQueries(getStore())) return 0;
  const projects = (await db.smembers(AGENTS)) ?? [];
  let ran = 0;
  const lane = async () => {
    lanes++;
    try {
      while (projects.length)
        if (await runIfDue(projects.shift()).catch(() => false)) ran++;
    } finally {
      lanes--;
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(PROJECTS - lanes, 0) }, lane),
  );
  return ran;
}

export function startReviewAgents() {
  if (runtime !== "bun") return;
  later(() => defer(runDueReviewAgents().catch(() => {})), 45_000);
  every(() => runDueReviewAgents().catch(() => {}), 60_000);
}
