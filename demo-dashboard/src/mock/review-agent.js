const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STEP_MS = 900;
const AT_ONCE = 4;
const TOGETHER = 20;
const LINKED_MIN = 3;
const isGroup = (list) => list?.length >= LINKED_MIN && list.length <= TOGETHER;
const RING_REASONS = [
  (n, abuse) => `Abuse score of ${abuse} on a device that ${n} accounts use`,
  (n) => `One of ${n} accounts on the same device, with no history before that`,
  (n, abuse) =>
    `Same device as ${n - 1} other accounts and the same abuse score of ${abuse}`,
  (n) => `Looks like the same person as the other ${n - 1} accounts`,
  (n) => `Throwaway email on a device shared with ${n - 1} others`,
];
const RULES =
  "You review user accounts for a website protected by Cap, a bot and fraud detection service. You get one account, or several that are linked, and decide what should happen to each of them. Judge a group as a whole first.";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hash = (text) =>
  [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
const runId = (at) => `run${Math.round(at).toString(36)}`;

function judge(row) {
  const { ato, abuse } = row.scores;
  const { devices, ips, countries } = row.counts;
  const spread = plural(countries, "country", "countries");
  const failed = plural(row.failed, "failed attempt");
  const seen = `The scores are ${ato} for takeover and ${abuse} for abuse. There are ${plural(row.events, "event")} from ${plural(ips, "IP")} in ${spread}, on ${plural(devices, "device")}, with ${failed}.`;
  if (abuse >= 85)
    return {
      decision: "block",
      reason: `Abuse score of ${abuse} with ${plural(devices, "device")} and ${row.failed ? failed : "no history before that"}, which looks automated`,
      thinking: `${seen}\n\nThe abuse score is what stands out. If this were a stolen account, I'd expect a calm history first and then a new device or country, but the activity looks the same from the first event.\n\nCould it be a real person? Someone who mistypes a password gives up after a few tries or resets it. This doesn't look like that, so a code would mostly cost the site an email. Blocking fits better.`,
    };
  if (ato >= 85 || (ato >= 70 && countries > 1))
    return {
      decision: "challenge",
      reason: `Logged in from ${spread} and ${plural(ips, "IP")}, but the rest looks like a real person, so a code would settle it`,
      thinking: `${seen}\n\nTakeover is the main risk here. The account has normal history, so there's probably a real owner behind it, and blocking would lock that person out too.\n\nTravel or a VPN could explain part of this, and I can't tell from the events alone. The owner can read a code sent to their email and a thief most likely can't, so asking for one separates the two cases.`,
    };
  if (row.failed <= 1 && countries === 1)
    return {
      decision: "allow",
      reason: `One country and ${plural(devices, "device")} throughout, which fits a person who changed browser`,
      thinking: `${seen}\n\nThe score comes from a device the account hadn't used before. Everything else is steady, with the same country and almost no failures.\n\nThat is what a new laptop or a browser update looks like. I don't see anything an attacker would leave behind, so this one is safe.`,
    };
  return {
    decision: "unsure",
    reason: "Too few events to tell an attack from a forgotten password",
    thinking: `${seen}\n\nThe failures could be somebody guessing passwords, or the owner trying old ones. Both look the same this early.\n\nNeither blocking nor marking it safe is justified with this little to go on, so a person should look at it.`,
  };
}

const factsOf = (row, names) => ({
  ...(names ? { name: row.name } : { email_domain: row.domain }),
  scores: row.scores,
  events: row.events,
  first_seen: new Date(row.first).toISOString(),
  last_seen: new Date(row.last).toISOString(),
  results: row.outcomes,
  failed_logins: row.failed,
  successful_logins: row.succeeded,
  different: row.counts,
  signals: row.signals,
});

export const reviewAgentRoutes = ({
  state,
  route,
  withKey,
  save,
  fail,
  queue,
}) => {
  const linkedOf = (list) =>
    Map.groupBy(list, (row) => row.latest?.fp ?? row.account);
  const requestsOf = (rows, linked) =>
    [
      ...Map.groupBy(rows, (row) => {
        const fp = row.latest?.fp;
        return isGroup(linked.get(fp)) ? fp : row.account;
      }),
    ].flatMap(([key, list]) => {
      const all = linked.get(key) ?? list;
      return Array.from(
        { length: Math.ceil(list.length / TOGETHER) },
        (_, i) => ({
          rows: list.slice(i * TOGETHER, (i + 1) * TOGETHER),
          all: isGroup(all) ? all : list,
        }),
      );
    });
  const groupOf = (rows, all) => {
    const { browser, os } = rows[0].latest;
    const ips = [...Map.groupBy(all, (row) => row.latest.ip).values()]
      .filter((list) => list.length > 1)
      .sort((a, b) => b.length - a.length);
    const sharesOf = (row) => [
      "device 1",
      ...ips.flatMap((list, i) => (list.includes(row) ? [`ip ${i + 1}`] : [])),
    ];
    return {
      sharesOf,
      group: {
        accounts: all.length,
        high_scores: all.length,
        new_accounts: 0,
        most_signups_in_an_hour: 0,
        shared: [
          { id: "device 1", accounts: all.length, browser, os },
          ...ips.map((list, i) => ({
            id: `ip ${i + 1}`,
            accounts: list.length,
            network: list[0].latest.org,
            country: list[0].latest.country,
          })),
        ],
        others: all
          .filter((row) => !rows.includes(row))
          .map((row) => ({
            takeover: row.scores.ato,
            abuse: row.scores.abuse,
            failed_logins: row.failed || undefined,
            shares: sharesOf(row),
          })),
      },
    };
  };
  const askAbout = ({ rows, all }, { at, thinks, model, names }, i) => {
    const several = rows.length > 1;
    const linked = all.length > 1 ? groupOf(rows, all) : null;
    const judged = rows.map((row, k) => {
      const one = judge(row);
      return linked && one.decision === "block"
        ? {
            ...one,
            reason: RING_REASONS[k % RING_REASONS.length](
              all.length,
              row.scores.abuse,
            ),
          }
        : one;
    });
    const n = hash(rows[0].account);
    const ms = 2_100 + (n % 3_800) + rows.length * 300;
    const start = at + Math.floor(i / AT_ONCE) * STEP_MS;
    const facts = {
      now: new Date(start).toISOString(),
      risky_from: 60,
      ...(linked && { group: linked.group }),
      accounts: rows.map((row, k) => ({
        account: `A${k + 1}`,
        ...factsOf(row, names),
        ...(linked && { shares: linked.sharesOf(row) }),
      })),
    };
    const thinking = several
      ? `All ${rows.length} accounts used device 1, so I'll look at them as a group before judging each one.\n\n${judged.map((j, k) => `A${k + 1}: ${j.thinking.split("\n\n")[0]}`).join("\n\n")}\n\nA shared device can also be a family or an office, so I decide on each account by its own history.`
      : judged[0].thinking;
    const tries = [
      {
        thinking: thinks ? thinking : "",
        text: JSON.stringify({
          accounts: judged.map(({ decision, reason }, k) => ({
            account: `A${k + 1}`,
            reason,
            decision,
          })),
        }),
        model,
        stop: "end_turn",
        ms,
        input: 1_320 + (n % 420) + (rows.length - 1) * 410,
        cached: i ? 910 : 0,
        output: 160 + (n % 240) + (rows.length - 1) * 120,
      },
    ];
    return rows.map((row, k) => ({
      account: row.account,
      label: row.label,
      at: start,
      ms,
      state: "done",
      decision: judged[k].decision,
      reason: judged[k].reason,
      applied: false,
      error: null,
      as: facts.accounts[k].account,
      ask: rows[0].account,
      group: all.length,
      facts,
      tries,
    }));
  };
  const tally = (run) => {
    const { users } = run;
    const count = (decision) =>
      users.filter((u) => u.decision === decision).length;
    const requests = users.filter((u) => u.ask === u.account);
    const sum = (key) =>
      requests.reduce((n, u) => n + (u.tries[0]?.[key] ?? 0), 0);
    return Object.assign(run, {
      looked: users.length,
      block: count("block"),
      challenge: count("challenge"),
      allow: count("allow"),
      unsure: count("unsure"),
      input: sum("input"),
      cached: sum("cached"),
      output: sum("output"),
    });
  };
  const makeRun = (agent, rows, at, trigger) => ({
    id: runId(at),
    at,
    ms: null,
    trigger,
    provider: agent.provider,
    model: agent.model,
    effort: agent.effort,
    acts: agent.acts,
    names: agent.names,
    total: rows.length,
    skipped: 0,
    applied: 0,
    left: 0,
    error: null,
    prompt: `${RULES}${agent.instructions ? `\n\nThe site's owner adds:\n${agent.instructions}` : ""}`,
    users: [],
  });
  const answer = (run, rows, linked) =>
    requestsOf(rows, linked).map((request, i) =>
      askAbout(
        request,
        {
          at: run.at,
          thinks: run.provider !== "compatible",
          model: run.model || "claude-opus-5-6",
          names: run.names,
        },
        i,
      ),
    );

  state.reviewAgent ??= {
    agent: {
      enabled: true,
      provider: "claude",
      url: "",
      model: "claude-opus-5-6",
      effort: "medium",
      every: 24,
      limit: 50,
      instructions: "",
      acts: [],
      keep: 0,
      names: false,
      panels: false,
      hasKey: true,
    },
    worker: { linked: false, online: false, host: null, clis: {} },
    linkedAt: 0,
    runs: null,
    live: null,
  };
  const store = state.reviewAgent;

  const settle = (sk) => {
    if (!store.runs) {
      const rows = queue(sk);
      const every = (step, from, most) =>
        rows.filter((_, i) => i % step === from).slice(0, most);
      const linked = linkedOf(rows);
      const isLinked = (row) => isGroup(linked.get(row.latest?.fp));
      const ring = (linked.get(rows.find(isLinked)?.latest.fp) ?? []).slice(
        0,
        5,
      );
      const alone = rows.filter((row) => !isLinked(row)).slice(0, 8);
      const parts = [
        [...alone.slice(0, 2), ...ring, ...alone.slice(2)],
        [],
        every(9, 4, 6),
        every(7, 3, 3),
      ];
      store.runs = parts.map((part, i) => {
        const at = Date.now() - 5 * HOUR - i * DAY;
        const run = makeRun(store.agent, part, at, "schedule");
        run.users = answer(run, part, linked).flat();
        run.ms = Math.max(140, Math.ceil(part.length / AT_ONCE) * 5_200);
        return tally(run);
      });
      Object.assign(store.runs[3], {
        error: "Anthropic's rate limit was reached",
      });
    }
    const { live } = store;
    if (!live) return;
    const run = store.runs[0];
    const done = Math.min(
      live.length,
      Math.floor((Date.now() - run.at) / STEP_MS) * AT_ONCE,
    );
    run.users = live.slice(0, done).flat();
    tally(run);
    if (done < live.length)
      run.users = [
        ...run.users,
        ...live
          .slice(done, done + AT_ONCE)
          .flat()
          .map((u) => ({
            ...u,
            state: "asking",
            ms: null,
            decision: null,
            reason: "",
            tries: [],
          })),
      ];
    else {
      run.ms = Date.now() - run.at;
      store.live = null;
      save();
    }
  };

  const light = ({ users, prompt, names, ...run }) =>
    run.ms === null ? { ...run, running: true } : run;
  const worker = () => {
    if (store.linkedAt && Date.now() - store.linkedAt > 6_000)
      Object.assign(store.worker, {
        online: true,
        host: "macbook",
        clis: { claude: "2.1.355 (Claude Code)", codex: "codex-cli 0.179.0" },
      });
    return store.worker;
  };
  const base = "/keys/:siteKey/review/agent";
  const on = (method, path, fn) =>
    route(
      method,
      `${base}${path}`,
      withKey((ctx) => {
        settle(ctx.params.siteKey);
        return fn(ctx);
      }),
    );

  on("GET", "", () => ({
    agent: store.agent,
    worker: worker(),
    running: !!store.live,
    runs: store.runs.map(light),
    next: store.agent.enabled
      ? (store.runs[0]?.at ?? Date.now()) + store.agent.every * HOUR
      : null,
  }));
  on("PUT", "", ({ body }) => {
    const { key, ...rest } = body;
    const moved =
      (rest.provider && rest.provider !== store.agent.provider) ||
      (rest.url ?? store.agent.url) !== store.agent.url;
    const next = {
      ...store.agent,
      ...rest,
      hasKey: !!key || (store.agent.hasKey && !moved),
    };
    if (next.provider === "claude" && next.enabled && !next.hasKey)
      return fail("Enter an API key");
    store.agent = next;
    save();
    return { success: true, agent: next };
  });
  on("POST", "/run", ({ params }) => {
    if (store.live) return fail("The review agent is already running");
    const names = { "claude-code": "Claude Code", codex: "Codex" };
    if (names[store.agent.provider] && !worker().online)
      return fail(`${names[store.agent.provider]} isn't connected right now`);
    const waiting = queue(params.siteKey);
    const rows = waiting.slice(0, store.agent.limit);
    const run = makeRun(store.agent, rows, Date.now(), "manual");
    store.live = answer(run, rows, linkedOf(waiting));
    store.runs = [tally(run), ...store.runs].slice(0, 50);
    settle(params.siteKey);
    return { success: true };
  });
  on("POST", "/stop", () => {
    if (!store.live) return fail("The review agent isn't running");
    const run = store.runs[0];
    run.users = run.users.filter((u) => u.state === "done");
    run.ms = Date.now() - run.at;
    run.error = "Stopped";
    store.live = null;
    tally(run);
    save();
    return { success: true };
  });
  on("GET", "/runs/:run", ({ params }) => {
    const at = store.runs.findIndex((r) => r.id === params.run);
    if (at < 0) return fail("Run not found");
    const run = store.runs[at];
    return {
      run: light(run),
      newer: store.runs[at - 1]?.id ?? null,
      older: store.runs[at + 1]?.id ?? null,
      prompt: run.total ? run.prompt : null,
      users: run.users.map(({ facts, tries, ...user }) => user),
    };
  });
  on("GET", "/runs/:run/users/:account", ({ params }) => {
    const run = store.runs.find((r) => r.id === params.run);
    return (
      run?.users.find((u) => u.account === params.account) ??
      fail("This user isn't in the run's log")
    );
  });
  on("POST", "/worker", () => {
    store.worker = { linked: true, online: false, host: null, clis: {} };
    store.linkedAt = Date.now();
    save();
    return { success: true, token: `capw_${"demo".repeat(12)}` };
  });
  on("DELETE", "/worker", () => {
    store.worker = { linked: false, online: false, host: null, clis: {} };
    store.linkedAt = 0;
    save();
    return { success: true };
  });

  return (row, sk) => {
    settle(sk);
    const run = store.runs.find((r) =>
      r.users.some((u) => u.account === row.account && u.state === "done"),
    );
    const user = run?.users.find((u) => u.account === row.account);
    return user
      ? {
          decision: user.decision,
          reason: user.reason,
          at: user.at,
          model: user.tries[0].model,
          run: run.id,
        }
      : null;
  };
};
