<script>
import { untrack } from "svelte";
import { api } from "../../lib/api.js";
import { catalog } from "../../lib/catalog.svelte.js";
import { compact } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { accountsOn } from "../../views/keyTabs.js";
import AccountImpact from "./AccountImpact.svelte";
import {
  botOfRule,
  compileRule,
  estimate,
  isListField,
  listIdsOf,
  loadBotSample,
  loadLists,
  loadSample,
  passesOf,
  stageOf,
} from "./impact.js";

let {
  rule,
  from = null,
  siteKey,
  ready = true,
  ahead = [],
  behind = [],
} = $props();

const VERBS = {
  block: "Would have blocked",
  allow: "Would have allowed",
  flag: "Would have flagged",
  harder: "Would have slowed down",
};
const RANGES = [
  ["24h", "24 hours"],
  ["7d", "7 days"],
];
const DAYS = { "24h": 1, "7d": 7 };
const QUIET = 50;
const custom = untrack(() => from?.custom ?? null);
const BOT_RANGES = [
  ...RANGES,
  ["30d", "30 days"],
  ["90d", "90 days"],
  ...(custom ? [["custom", custom.label]] : []),
];

const wide = untrack(() => (custom ? "custom" : (from?.range ?? "7d")));
let short = $state("24h");
const bot = $derived(ready && !rule.unless?.length ? botOfRule(rule) : null);
const range = $derived(bot ? wide : short);

const stage = $derived(stageOf(rule));
const listIds = $derived(
  [...new Set([rule, ...ahead].flatMap(listIdsOf))].join("\n"),
);

let samples = $state({});
let lists = $state({});
let edits = $state(0);
export const relist = (id) => {
  delete lists[id];
  answers.clear();
  edits++;
};
let failed = $state(false);

const sampleId = (type) => (bot ? `${bot.id}:${wide}` : `${type}:${range}`);

$effect(() => {
  if (stage === "account") return;
  const wanted = [...new Set([stage, "redeem"])].filter(
    (type) => !samples[sampleId(type)],
  );
  if (!wanted.length) return;
  failed = false;
  if (bot) {
    const id = sampleId(stage);
    loadBotSample(
      siteKey,
      bot.id,
      wide === "custom"
        ? { from: custom.from, to: custom.to }
        : { range: wide },
    ).then(
      (s) => {
        samples = { ...samples, [id]: s };
      },
      () => {
        if (id === sampleId(stage)) failed = true;
      },
    );
    return;
  }
  const days = DAYS[range];
  for (const type of wanted) {
    const id = sampleId(type);
    loadSample(siteKey, type, days).then(
      (s) => {
        samples = { ...samples, [id]: s };
        const total = s.windows.reduce((n, w) => n + w.total, 0);
        if (days === 1 && type === stage && total < QUIET) short = "7d";
      },
      () => {
        if (id === sampleId(stage)) failed = true;
      },
    );
  }
});

$effect(() => {
  const ids = listIds ? listIds.split("\n") : [];
  const missing = ids.filter((id) => !(id in lists));
  if (!missing.length) return;
  loadLists(missing).then((got) => {
    lists = { ...lists, ...got };
  });
});

const sample = $derived(samples[sampleId(stage)]);
const solves = $derived(samples[sampleId("redeem")]);
const listsReady = $derived(
  !listIds || listIds.split("\n").every((id) => id in lists),
);
const compiled = $derived(
  ready && listsReady ? compileRule(rule, lists) : null,
);
const blockers = $derived(
  listsReady
    ? ahead
        .filter(
          (r) =>
            r.enabled &&
            (r.action === "allow" || r.action === "block") &&
            (stage === "redeem" || stageOf(r) === "challenge"),
        )
        .map((r) => ({ name: r.name, test: compileRule(r, lists).test }))
        .filter((r) => r.test)
    : [],
);
const fresh = $derived(
  sample && compiled?.test ? estimate(sample, compiled.test) : null,
);
let kept = $state.raw(null);
let started = $state(false);
$effect.pre(() => {
  if (ready) started = true;
  if (fresh?.total) kept = { stage, range, result: fresh, sample };
});
const result = $derived(fresh ?? (kept?.stage === stage ? kept.result : null));
const shown = $derived(sample ?? kept?.sample);

const caught = $derived.by(() => {
  if (!result?.hits || !blockers.length) return null;
  const by = new Map();
  let n = 0;
  for (const e of result.events) {
    const first = blockers.find((b) => b.test(e));
    if (!first) continue;
    n++;
    by.set(first.name, (by.get(first.name) ?? 0) + 1);
  }
  if (!n) return null;
  const [name] = [...by].sort((a, b) => b[1] - a[1])[0];
  return { share: n / result.hits, name };
});
const passed = $derived(
  !bot && rule.action === "block" && solves && compiled?.test
    ? passesOf(solves, compiled.test)
    : 0,
);
const answers = new Map();
let answer = $state.raw(null);
let asking = $state(false);
const question = $derived(
  passed
    ? JSON.stringify({
        range,
        rules: [
          {
            name: "This rule",
            action: "block",
            ...compiled.replayed,
          },
        ],
      })
    : "",
);
$effect(() => {
  const body = question;
  edits;
  if (!body) {
    asking = false;
    if (ready) answer = null;
    return;
  }
  if (answers.has(body)) {
    asking = false;
    answer = answers.get(body);
    return;
  }
  asking = true;
  let gone = false;
  const timer = setTimeout(async () => {
    const res = await api(
      "POST",
      `/keys/${siteKey}/rules/preview`,
      JSON.parse(body),
    );
    if (gone) return;
    asking = false;
    if (!Array.isArray(res?.rules)) {
      answer = null;
      return;
    }
    answer = { body, verified: res.rules[0]?.verified ?? null };
    answers.set(body, answer);
  }, 150);
  return () => {
    gone = true;
    clearTimeout(timer);
  };
});

const verified = $derived(
  answer?.body === question && answer.verified?.checked
    ? Math.round((passed * answer.verified.accepted) / answer.verified.checked)
    : 0,
);
const risky = $derived(
  !bot &&
    (rule.action === "block" || rule.action === "allow") &&
    (result?.share ?? 0) >= 0.1,
);
const unit = $derived(stage === "challenge" ? "challenges" : "solves");
const skippedText = $derived(
  [
    ...new Set(
      (compiled?.skipped ?? []).map((c) =>
        c.field === "header"
          ? `the ${c.header || "request"} header`
          : isListField(c.field)
            ? "the list"
            : (catalog.fields[c.field]?.label ?? c.field).toLowerCase(),
      ),
    ),
  ].join(" and "),
);
const pct = (share) =>
  share >= 0.995
    ? "100%"
    : share < 0.001 && share > 0
      ? "<0.1%"
      : `${share >= 0.1 ? Math.round(share * 100) : (share * 100).toFixed(1)}%`;
const periodText = $derived(
  range === "custom"
    ? custom.label
    : `the last ${BOT_RANGES.find(([id]) => id === range)[1]}`,
);
const basis = $derived(
  bot || !result || result.exact || !result.total
    ? undefined
    : `Estimated from ${result.hits.toLocaleString(locale)} ${result.hits === 1 ? "match" : "matches"} in ${result.sampled.toLocaleString(locale)} sampled ${unit}`,
);
</script>

{#if !ready && !started}
{:else if stage === "account"}
  {#if accountsOn(siteKey)}
    <AccountImpact {edits} {rule} {siteKey} {ready} {ahead} {behind} />
  {/if}
{:else}
<section aria-label="What this rule would have done" aria-live="polite" aria-busy={(!sample && !failed) || !ready || asking}>
  <p class="rounded-lg border border-border bg-foreground/[0.03] px-3.5 py-2.5 text-sm text-pretty {ready ? '' : 'invisible'}" title={basis}>
    {#if failed}
      <span class="text-muted-foreground">Couldn't load recent traffic.</span>
    {:else if compiled && !compiled.test}
      <span class="text-muted-foreground">Events don't record {skippedText}.</span>
    {:else if !result}
      &nbsp;
    {:else if !result.total}
      <span class="text-muted-foreground">{bot ? `${bot.name} made no attempts` : `No ${unit}`} in {periodText}.</span>
    {:else if bot}
      {VERBS[rule.action]} {shown.total === 1 ? "" : "all "}<span class="font-medium tabular-nums">{shown.total.toLocaleString(locale)}</span> {shown.total === 1 ? "attempt" : "attempts"} in {periodText}
    {:else}
      {VERBS[rule.action]}{result.exact || !result.matched ? "" : " about"}
      <span class={risky ? "text-warning-ink" : ""}><span class="font-medium tabular-nums">{result.exact ? result.matched.toLocaleString(locale) : compact(result.matched)}</span></span>
      of {compact(result.total)} {unit} in {periodText}{#if verified}, <span class="text-warning-ink">about <span class="font-medium tabular-nums">{compact(verified)}</span> verified by your server</span>{/if}{#if caught?.share >= 0.995}, but "{caught.name}" decides first{/if}{#if skippedText}, leaving out {skippedText}{/if}
    {/if}
  </p>
</section>
{/if}
