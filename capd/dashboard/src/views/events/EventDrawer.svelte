<script>
import { untrack } from "svelte";
import { botMarks, botName, namedBotId } from "../../../../src/policy/bots.js";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  CodeBlock,
  Drawer,
  Icon,
  LoadError,
  Menu,
  MenuItem,
  toast,
} from "../../components/cap/index.js";
import { wantLabels } from "../../lib/account-labels.svelte.js";
import { api } from "../../lib/api.js";
import {
  catalog,
  fetchRules,
  loadCatalog,
  reasonLabel,
  ruleLabel,
  ruleName,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { locale } from "../../lib/locale.js";
import { app, keyPath, navigate } from "../../lib/state.svelte.js";
import { copy } from "../../lib/ui.svelte.js";
import Activity from "../../polish/event-detail/Activity.svelte";
import BlockMenu from "../../polish/event-detail/BlockMenu.svelte";
import {
  BLOCK_NOUNS,
  createBlocks,
} from "../../polish/event-detail/blocks.svelte.js";
import Decision from "../../polish/event-detail/Decision.svelte";
import Details from "../../polish/event-detail/Details.svelte";
import { decided } from "../../polish/event-detail/decided.js";
import {
  eventPath,
  forgetEvents,
  readEvent,
  readLists,
  recall,
  scopeOf,
} from "../../polish/event-detail/known.js";
import {
  DECISIONS,
  decisionOf,
  issued,
  titleOf,
} from "../../polish/event-detail/outcome.js";
import RuleCheck from "../../polish/event-detail/RuleCheck.svelte";
import Timeline from "../../polish/event-detail/Timeline.svelte";
import Visitor from "../../polish/event-detail/Visitor.svelte";
import { loadMetricFields } from "../accounts/metrics.js";
import BlockBot from "../bots/BlockBot.svelte";
import { dropRule } from "../bots/bots.js";
import { accountsOn } from "../keyTabs.js";
import { ruleDraft } from "../rules/draft.svelte.js";
import AddToListModal from "./AddToListModal.svelte";
import {
  CHALLENGE_TTL,
  filterValueLabel,
  groupSolves,
  isFlagged,
} from "./labels.js";

let {
  open = $bindable(false),
  id,
  solve: group = null,
  step = null,
  preview = null,
  timedOut: expired = false,
  siteKey,
  onopen,
  onfilter,
  onstep,
  named = false,
  first = false,
  last = false,
} = $props();

const blocks = createBlocks(() => reweigh());
const TOOLS = { rule: "Check a rule", json: "JSON" };
let tool = $state(null);
let listCandidates = $state(null);
let top = $state(null);
const scope = $derived(siteKey && scopeOf(siteKey));

$effect(() => {
  if (!open || !scope) return;
  const asked = scope;
  untrack(() => {
    readLists(siteKey);
    blocks.follow(siteKey, asked);
  });
});

const NOTHING = {
  id: null,
  preview: null,
  solve: null,
  timedOut: false,
  res: null,
  ctx: null,
  partial: false,
  pending: false,
  failed: "",
};
const sketch = ({ fresh, ...event }) => ({
  res: {
    event,
    ipKinds: null,
    related: { ip: [], visitor: null, chain: [], challenge: null },
  },
  partial: true,
});
let at = $state.raw(NOTHING);
let entering = $state(true);
const res = $derived(at.res);
const ctx = $derived(at.ctx);
const timedOut = $derived(at.timedOut);

const wholeOf = ({ event, related }) => {
  const near = [event, related.challenge, ...related.chain, ...related.ip];
  const events = [
    ...new Map(near.filter(Boolean).map((x) => [x.id, x])).values(),
  ].toSorted((a, b) => b.ts - a.ts);
  const found = groupSolves(events).find((g) =>
    g.events.some((x) => x.id === event.id),
  );
  return found?.events.length > 1 ? found : null;
};

const solve = $derived(at.solve ?? (at.res ? wholeOf(at.res) : null));

let stepped = 0;
const fetchEvent = (want, pause = 0) => {
  const next = {
    ...NOTHING,
    id: want,
    preview,
    solve: group,
    timedOut: expired,
  };
  let stale = false;
  const show = (more) => {
    if (stale) return;
    at = { ...next, ...more };
  };
  const path = eventPath(siteKey, want);
  const whole = (found) => {
    if (!found || next.solve) return found;
    const main = wholeOf(found.res)?.main.id;
    return !main || main === want ? found : recall(eventPath(siteKey, main));
  };
  const known = whole(recall(path));
  const quick =
    known ??
    (preview?.id === want && !issued(preview) ? sketch(preview) : null);
  if (quick) {
    show(quick);
    top?.parentElement?.scrollTo(0, 0);
  } else if (entering || !at.res) show();
  if (known) return { done: Promise.resolve(), stop: () => {} };
  const load = async () => {
    if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
    if (stale) return;
    let { event, about } = readEvent(path);
    let r = await event;
    if (stale) return;
    const main = !next.solve && r?.event && wholeOf(r)?.main.id;
    if (main && main !== want) {
      const solved = readEvent(eventPath(siteKey, main));
      const answer = await solved.event;
      if (stale) return;
      if (answer?.event) {
        r = answer;
        about = solved.about;
      }
    }
    const error = /not found/i.test(r?.error ?? "")
      ? "missing"
      : (r?.error ?? "missing");
    if (!r?.event) {
      show(
        quick && error !== "missing" ? { ...quick, failed: error } : { error },
      );
      return;
    }
    show({ res: r, pending: true });
    if (!quick) top?.parentElement?.scrollTo(0, 0);
    about.then((found) => {
      show({ res: r, ctx: found });
    });
  };
  return {
    done: load(),
    stop: () => {
      stale = true;
    },
  };
};

let request;
let opened = false;
$effect(() => {
  const want = id;
  if (!want) return;
  untrack(() => {
    tool = null;
    entering = !opened;
    const now = performance.now();
    request = fetchEvent(want, now - stepped < 150 ? 100 : 0);
    stepped = now;
  });
  return () => request?.stop();
});

$effect(() => {
  opened = open;
});

const reweigh = async () => {
  const want = at.id;
  if (!at.ctx) return;
  const found = await readEvent(eventPath(siteKey, at.res.event.id)).about;
  if (found && at.id === want) at = { ...at, ctx: found };
};

const retry = () => {
  request?.stop();
  request = fetchEvent(id);
  return request.done;
};

const e = $derived(res?.event);
const head = $derived(e ?? at.preview);
const steps = $derived.by(() => {
  if (!e) return solve?.events ?? [];
  const asked = res.related.challenge;
  if (!solve) return [e];
  return asked && !solve.events.some((x) => x.type === "challenge")
    ? [asked, ...solve.events]
    : solve.events;
});
const who = $derived(
  e && !e.ip && !e.fp ? (steps.find((x) => x.ip || x.fp) ?? e) : e,
);
const people = $derived(accountsOn(siteKey));
const account = $derived(
  people ? (e?.account ?? steps.find((x) => x.account)?.account ?? null) : null,
);

$effect(() => {
  if (account) wantLabels(siteKey, [account]);
});

const decision = $derived.by(() => {
  if (solve) return DECISIONS[solve.decision] ?? DECISIONS.pass;
  if (timedOut) return DECISIONS.timeout;
  return head ? decisionOf(head) : null;
});
const plain = $derived(!solve && !timedOut && !!head && issued(head));
const shortFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const about = $derived.by(() => {
  if (!head) return undefined;
  const time = shortFmt.format(new Date(head.ts)).replaceAll(" ", "\u00a0");
  if (!plain) return `${solve?.title ?? titleOf(head)}, ${time}`;
  return steps.length < 2 && Date.now() - head.ts < CHALLENGE_TTL
    ? `Not solved yet, ${time}`
    : time;
});
const metrics = $derived(
  (e?.flags ?? [])
    .filter((f) => f.startsWith("metric:"))
    .map((f) => {
      const [metric, value] = f.slice(7).split("=");
      return { id: f, metric, value: Number(value) };
    }),
);
let metricsFor = null;
$effect(() => {
  if (!metrics.length || metricsFor === siteKey) return;
  metricsFor = siteKey;
  loadCatalog().then(() => loadMetricFields(siteKey));
});
const SELF_EXPLAINED = new Set([
  "webdriver_true",
  "headless_token",
  "chrome_object_missing",
  "cdp_console_trap",
]);
const flagDetails = $derived(
  Object.fromEntries(
    (e?.flag_details ?? []).map((d) => {
      const at = d.indexOf(": ");
      return [d.slice(0, at), d.slice(at + 2)];
    }),
  ),
);
const signals = $derived(
  (e?.flags ?? [])
    .filter(
      (f) =>
        !(e.rule && f.startsWith("rule:")) &&
        !(e.agent && f.startsWith("agent:")) &&
        !/^(metric|method|factor):/.test(f),
    )
    .map((f) => {
      const w = catalog.risk.weights[f];
      return {
        ...signalInfo(f),
        ...(f.startsWith("rule:") && {
          text: `Matched your rule ${ruleLabel(f.slice(5))}`,
        }),
        id: f,
        detail: SELF_EXPLAINED.has(f) ? null : flagDetails[f],
        w: w == null ? null : Math.round(w * 100),
      };
    })
    .toSorted((a, b) => (b.w ?? -1) - (a.w ?? -1)),
);
const scores = $derived(
  e
    ? [
        [
          "Bot",
          "How likely this came from automation",
          e.score == null ? null : Math.round(e.score * 100),
        ],
        [
          "Takeover",
          "How likely this is someone taking over the account",
          e.risk_ato,
        ],
        [
          "Abuse",
          "How likely this is fake or abusive account use",
          e.risk_abuse,
        ],
      ].filter(([name, , v]) => (name === "Bot" ? v != null : v))
    : [],
);

const bot = $derived(
  e?.type === "redeem" ? namedBotId(e.flags, e.outcome) : null,
);
const DRAFTED = new Set(["challenge", "redeem"]);
const decider = $derived(
  solve?.events.find(
    (x) => x.outcome !== "pass" && x.outcome === solve.decision,
  ) ?? e,
);
let others = $state.raw({});
const config = $derived(
  app.key?.siteKey === siteKey ? app.key.config : others[siteKey],
);
$effect(() => {
  if (!open || app.key?.siteKey === siteKey || others[siteKey]) return;
  const sk = siteKey;
  api("GET", keyPath(sk)).then((r) => {
    const found = r?.config ?? r?.key?.config;
    if (found) others = { ...others, [sk]: found };
  });
});
const line = $derived(
  config?.behavior === "block"
    ? Math.round((config.behaviorThreshold ?? catalog.risk.threshold) * 100)
    : null,
);
const VERBS = {
  pass: "Allowed",
  block: "Blocked",
  challenge: "Asked for a code",
};
const byAccountRule = (x) => {
  const id = x.rule ?? /^rule:(.+)/.exec(x.reason)?.[1];
  if (id && ruleName(id))
    return {
      before: `${VERBS[x.outcome] ?? "Decided"} by your rule `,
      label: ruleName(id),
      rule: id,
      after: ".",
    };
  if (x.reason) return { before: `${reasonLabel(x.reason)}.` };
  return {
    before:
      x.outcome === "pass"
        ? "Allowed because no rule matched."
        : "Decided by Cap's built-in checks.",
  };
};
const story = $derived.by(() => {
  if (!e || timedOut) return null;
  if (e.type === "account")
    return e.action?.includes(":failed") ? null : byAccountRule(e);
  const known = decided(decider, {
    config: config ?? {},
    names: {
      rule: ruleName,
      signal: (id) => signalInfo(id).text,
      reason: reasonLabel,
    },
  });
  if (known) return known;
  if (!isFlagged(e))
    return e.reason && !e.reason.startsWith("rule:")
      ? { before: `${reasonLabel(e.reason)}.` }
      : null;
  if (ruleName(e.rule))
    return {
      before: "Flagged by your rule ",
      label: ruleName(e.rule),
      rule: e.rule,
      after: ".",
    };
  return line && e.score != null && Math.round(e.score * 100) < line
    ? {
        before: "Allowed because its risk is under ",
        label: `your limit of ${line}`,
        to: { tab: "protection", query: "section=defaults" },
        after: ".",
        limit: true,
      }
    : null;
});
const weighed = $derived(
  !story?.limit &&
    (e?.outcome === "pass" || e?.reason === "behavior_automated"),
);
let blockingBot = $state.raw(null);
let keyRules = $state.raw({ siteKey: null, rules: [] });
const loadRules = async (sk) => {
  const rules = await fetchRules(sk);
  if (sk === siteKey && Array.isArray(rules)) keyRules = { siteKey: sk, rules };
};
$effect(() => {
  if (open && bot) loadRules(siteKey);
});
const marks = $derived(bot ? botMarks(bot) : []);
const clusterRules = $derived(
  bot && keyRules.siteKey === siteKey
    ? keyRules.rules.filter(
        (r) =>
          r.enabled &&
          r.action === "block" &&
          r.match !== "any" &&
          !(r.expires <= Date.now()) &&
          r.conditions.length === marks.length &&
          r.conditions.every(
            (c) =>
              c.field === "flag" && c.op === "has" && marks.includes(c.value),
          ),
      )
    : [],
);
const botHeld = $derived(clusterRules.length > 0);
let freeing = false;
const toggleBot = async () => {
  const sk = siteKey;
  if (!botHeld) {
    blockingBot = {
      siteKey: sk,
      onchange: () => {
        forgetEvents();
        loadRules(sk);
      },
      bot: { id: bot, name: botName(bot), marks },
    };
    return;
  }
  if (freeing) return;
  freeing = true;
  const name = botName(bot);
  let failed;
  for (const { id } of clusterRules)
    [failed] = failed ? [failed] : await dropRule([{ siteKey: sk, id }]);
  freeing = false;
  forgetEvents();
  loadRules(sk);
  if (failed) toast.error(failed.error);
  else toast.success(`Unblocked ${name}`);
};
const held = $derived(
  e?.outcome === "block"
    ? [
        { type: "user", value: account },
        { type: "device", value: e.fp },
        { type: "ip", value: e.ip },
        { type: "asn", value: e.asn },
        { type: "country", value: e.country },
      ].find((x) => x.value && blocks.has(x))
    : null,
);
const AFTER_SOLVE =
  /^(rule:|signal:|behavior_|instr_(automated_browser|automated_interaction|host_unreachable|isolated|widget_outdated)$)/;

const lateDevice = $derived(
  e?.outcome === "block" && !AFTER_SOLVE.test(e.reason ?? ""),
);

const nameOf = ({ type, value }) => {
  if (type === "device") return pawName(value);
  if (type === "asn") return e.asn_org || `AS${value}`;
  if (type === "country") return filterValueLabel("country", value);
  return type === "user" ? "this user" : value;
};
const draftRule = (rule) => {
  ruleDraft.rule = { ...rule, enabled: true, match: "all" };
  open = false;
  navigate({ view: "key", siteKey, tab: "protection" });
};
let acting = $state(null);
const fix = $derived(
  held && {
    text: `Unblock ${BLOCK_NOUNS[held.type]}`,
    title: `Unblock ${nameOf(held)}`,
    busy: blocks.saving,
    run: () => blocks.toggle(siteKey, { ...held, name: nameOf(held) }),
  },
);
const matching = $derived(
  (ctx?.rules ?? []).filter((r) => !r.enabled || r.id !== story?.rule),
);

const lists = $derived([
  ...new Map(
    [...(e?.lists ?? []), ...(who?.lists ?? []), ...(ctx?.lists ?? [])]
      .filter((l) => !l.id.startsWith("blk_"))
      .map((l) => [l.id, l]),
  ).values(),
]);
const openList = (first = "ip") => {
  listCandidates = [
    { kind: "ip", value: who.ip },
    ...(who.fp ? [{ kind: "visitor", value: who.fp }] : []),
    ...(who.asn
      ? [{ kind: "asn", value: String(who.asn), label: who.asn_org }]
      : []),
  ].toSorted((a, b) => (b.kind === first) - (a.kind === first));
};

const shortcut = (ev) => {
  if (
    !open ||
    at.id !== id ||
    !who ||
    listCandidates ||
    ev.defaultPrevented ||
    ev.metaKey ||
    ev.ctrlKey ||
    ev.altKey ||
    ev.isComposing ||
    ev.target.closest?.(
      "input, textarea, select, [contenteditable]:not([contenteditable=false])",
    ) ||
    document.querySelector(
      "[role=alertdialog][data-state=open], [role=menu][data-state=open]",
    )
  )
    return;
  const k = ev.key.toLowerCase();
  const action = ev.shiftKey
    ? { f: "flag", a: "allow" }[k]
    : k === "b" && "block";
  if (action) {
    if (tool) return;
    ev.preventDefault();
    acting = action;
    return;
  }
  if (!who.ip || ev.shiftKey) return;
  if (k === "a") {
    ev.preventDefault();
    openList();
  } else if (k === "f") {
    ev.preventDefault();
    onfilter(`ip:${who.ip}`);
  }
};
</script>

<svelte:window onkeydown={shortcut} />

<Drawer
  bind:open
  docked
  title={plain ? titleOf(head) : decision ? decision[0] : "Event"}
  titleClass={plain || !decision ? "" : decision[1]}
  description={about}
>
  {#snippet actions()}
    {#if onstep}
      {#each [[-1, "left", "Previous event", "K"], [1, "right", "Next event", "J"]] as [d, icon, label, key] (d)}
        <Button variant="ghost" size="sm" icon aria-label={label} aria-keyshortcuts={key} title="{label}, {key}" aria-disabled={d < 0 ? first : last} class={(d < 0 ? first : last) ? "opacity-40" : ""} onclick={() => (d < 0 ? first : last) || onstep(d)}>
          <Icon name={icon} size={16} />
        </Button>
      {/each}
    {/if}
    {#if e}
      <Menu width="w-52">
        {#snippet trigger(props)}<Button {...props} variant="ghost" size="sm" icon aria-label="More for this event"><Icon name="more" size={16} /></Button>{/snippet}
        {#if DRAFTED.has(e.type)}<MenuItem needs="rules" icon="sliders" onselect={() => (tool = "rule")}>Check a rule</MenuItem>{/if}
        <MenuItem icon="code" onselect={() => (tool = "json")}>Show JSON</MenuItem>
        <MenuItem icon="copy" onselect={() => copy(e.id)}>Copy event ID</MenuItem>
      </Menu>
    {/if}
  {/snippet}
  {#snippet lead()}
    {#if decision?.[2]}
      <span class="flex size-8 shrink-0 items-center justify-center rounded-lg {decision[3]}" aria-hidden="true">
        <Icon name={decision[2]} size={15} stroke={2.25} />
      </span>
    {/if}
  {/snippet}
  <div bind:this={top} class="text-sm" aria-busy={at.id !== id || (at.partial && !at.failed)}>
    {#if at.error === "missing"}
      <p class="text-muted-foreground">This event is past its retention period and was deleted.</p>
    {:else if at.error}
      <LoadError class="py-0" message="Couldn't load this event." onretry={retry} />
    {:else if e}
      {#if tool}
        <div class="-mt-1 mb-4 flex items-center gap-2">
          <Button variant="ghost" size="sm" icon class="-ms-2" aria-label="Back to the event" onclick={() => (tool = null)}><Icon name="left" size={16} /></Button>
          <h3 class="font-semibold">{TOOLS[tool]}</h3>
        </div>
        {#if tool === "rule"}
          <RuleCheck event={e} {siteKey} />
        {:else}
          <CodeBlock wrap code={JSON.stringify(steps.length > 1 ? steps.map((x) => (x.id === e.id ? e : x)) : e, null, 2)} language="json" lineNumbers={false} download={false} />
        {/if}
      {:else}
        <div class="space-y-5">
          <Decision
            event={e}
            {siteKey}
            {story}
            {timedOut}
            {fix}
            {bot}
            {botHeld}
            {scores}
            line={weighed || story?.limit ? line : null}
            {signals}
            {metrics}
            {onfilter}
          >
            {#snippet buttons()}<BlockMenu event={who} {siteKey} {account} {bot} {botHeld} onbot={toggleBot} {blocks} {lateDevice} onrule={draftRule} bind:open={acting} />{/snippet}
          </Decision>
          {#if who.ip || who.browser || who.os || who.platform || who.fp || account || who.country || who.asn_org}
            <Visitor
              event={who}
              {siteKey}
              {account}
              {people}
              {ctx}
              kinds={res.ipKinds ?? []}
              {blocks}
              {onfilter}
              onlist={openList}
            />
          {/if}
          {#if at.failed}<LoadError class="py-0" message="Couldn't load this visitor's history." onretry={retry} />{/if}
          <Timeline event={e} {siteKey} {steps} focus={step ?? id} told={!!story?.rule} {named} ip={who.ip} average={ctx?.avgSolve} {onfilter} />
          <Activity event={who.id === e.id ? e : { ...e, ip: who.ip }} {siteKey} {steps} {ctx} related={at.partial || at.pending ? [] : res.related.ip} {onopen} {onfilter} />
          <Details event={e} {who} {siteKey} {lists} rules={matching} {onfilter} />
        </div>
      {/if}
    {/if}
  </div>
</Drawer>

{#if blockingBot}
  <BlockBot
    bot={blockingBot.bot}
    siteKey={blockingBot.siteKey}
    onchange={blockingBot.onchange}
    onclose={() => (blockingBot = null)}
  />
{/if}

{#if listCandidates}
  <AddToListModal {siteKey} candidates={listCandidates} onLists={ctx?.lists ?? []} onclose={() => (listCandidates = null)} />
{/if}
