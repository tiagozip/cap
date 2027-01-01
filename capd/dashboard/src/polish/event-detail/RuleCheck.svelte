<script>
import { untrack } from "svelte";
import { Icon, LoadError, Select } from "../../components/cap/index.js";
import { fetchRules, loadCatalog } from "../../lib/catalog.svelte.js";
import { pageHref } from "../../lib/state.svelte.js";
import { filterValueLabel } from "../../views/events/labels.js";
import { loadLists } from "../protection/impact.js";
import { readLists } from "./known.js";
import { checkable, checkRule, listsFor } from "./rule-check.js";
import { LINK } from "./styles.js";

let { event, siteKey } = $props();

let rules = $state.raw(null);
let named = $state.raw([]);
let lists = $state.raw({});
let failed = $state("");
let picked = $state("");
let ready = $state("");

let asking = false;
const load = async () => {
  if (asking) return;
  asking = true;
  failed = "";
  const [r, l] = await Promise.all([
    fetchRules(siteKey),
    readLists(siteKey),
    loadCatalog(),
  ]);
  asking = false;
  if (!Array.isArray(r)) {
    failed = r?.error || "Couldn't load your rules.";
    return;
  }
  named = l ?? [];
  rules = r.filter(checkable);
};

const choose = async (id) => {
  picked = id;
  const until = rules.findIndex((r) => r.id === id) + 1;
  const missing = listsFor(rules.slice(0, until)).filter((x) => !lists[x]);
  if (missing.length)
    try {
      const found = Object.entries(await loadLists(missing));
      lists = {
        ...lists,
        ...Object.fromEntries(found.filter(([, m]) => m)),
      };
    } catch {}
  if (picked === id) ready = id;
};

$effect(() => {
  untrack(load);
});

const rule = $derived(rules?.find((r) => r.id === ready));
const result = $derived(
  rule ? checkRule(rule, rules, event, lists, named) : null,
);

const shown = (row) =>
  row.actual == null || row.actual === ""
    ? "not set"
    : row.actual === true
      ? "yes"
      : row.actual === false
        ? "no"
        : filterValueLabel(row.name, String(row.actual));

const verdict = $derived.by(() => {
  if (!result) return "";
  if (result.early) return "This rule only runs once a puzzle is solved.";
  if (result.first) return `"${result.first.name}" runs first and decides.`;
  if (result.except) return `Doesn't match the rule, because ${result.except}.`;
  if (result.matched == null)
    return "Events don't record everything this rule needs, so it may or may not match.";
  if (!result.matched) return "Doesn't match the rule as it is now.";
  return rule.enabled
    ? "Matches the rule as it is now."
    : "Would match, but the rule is off.";
});
</script>

<div class="flex flex-col gap-3">
  {#if failed}
    <LoadError what="the rule check" class="py-2" message={failed} onretry={load} />
  {:else if rules && !rules.length}
    <p class="text-muted-foreground">This key has no rules yet. <a href={pageHref(`/keys/${siteKey}/rules`)} class="text-foreground {LINK}">Add a rule</a></p>
  {:else if rules}
    <Select
      bind:value={() => picked, (id) => choose(id)}
      class="w-full"
      aria-label="Check a rule against this event"
      options={[["", "Pick a rule"], ...rules.map((r) => [r.id, r.enabled ? r.name : `${r.name}, off`])]}
    />
    {#if result}
        {#if result?.rows.length}
          <ul class="flex flex-col gap-2 text-sm">
            {#each result.rows as row, i (i)}
              <li class="flex items-start gap-2.5">
                <span class="grid h-5 w-4 shrink-0 place-items-center {row.ok ? 'text-success-ink' : row.ok === false ? 'text-destructive' : 'text-muted-foreground'}">
                  <Icon name={row.ok ? "check" : row.ok === false ? "x" : "minus"} size={14} />
                  <span class="sr-only">{row.ok ? "Matches:" : row.ok === false ? "Doesn't match:" : "Unknown:"}</span>
                </span>
                <span class="min-w-0 [overflow-wrap:anywhere]">
                  {row.field} {row.op}{#if row.value != null}{" "}<span class="font-medium">{row.value}</span>{/if}{#if row.ok == null}<span class="text-muted-foreground">, not recorded</span>{:else if row.ok === false && row.actual !== undefined}<span class="text-muted-foreground">, was {shown(row)}</span>{/if}
                </span>
              </li>
            {/each}
          </ul>
          {#if rule.match === "any" && result.rows.length > 1}
            <p class="-mt-1 text-xs text-muted-foreground">Any one of these is enough.</p>
          {/if}
        {/if}
        {#if verdict}<p class="text-pretty text-muted-foreground" role="status">{verdict} <a href={pageHref(`/keys/${siteKey}/rules`)} class="whitespace-nowrap text-foreground {LINK}">Open rules</a></p>{/if}
    {/if}
  {/if}
</div>
