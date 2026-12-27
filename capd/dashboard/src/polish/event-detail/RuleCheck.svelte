<script>
import { Icon, LoadError, Select } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { pageHref } from "../../lib/state.svelte.js";
import { filterValueLabel } from "../../views/events/labels.js";
import { loadLists } from "../protection/impact.js";
import Unfold from "../settings-c/Unfold.svelte";
import { readLists } from "./known.js";
import { checkable, checkRule, listsFor } from "./rule-check.js";

let { event, siteKey } = $props();

let rules = $state.raw(null);
let named = $state.raw([]);
let lists = $state.raw({});
let failed = $state("");
let open = $state(false);
let picked = $state("");
let ready = $state("");

let asking = false;
const load = async () => {
  if (asking) return;
  asking = true;
  failed = "";
  const [r, l] = await Promise.all([
    api("GET", `/keys/${siteKey}/rules`),
    readLists(siteKey),
    loadCatalog(),
  ]);
  asking = false;
  if (!Array.isArray(r)) {
    failed = r?.error || "Couldn't load your rules.";
    return;
  }
  const usable = r.filter(checkable);
  named = l ?? [];
  if (usable.length) await choose(usable[0].id, usable);
  rules = usable;
};

const choose = async (id, from = rules) => {
  picked = id;
  const until = from.findIndex((r) => r.id === id) + 1;
  const missing = listsFor(from.slice(0, until)).filter((x) => !lists[x]);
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

const prepare = () => rules || failed || load();
const toggle = () => {
  open = !open;
  if (open) prepare();
};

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

<section class="-mx-5 border-t border-border px-5 py-2">
  <button
    type="button"
    aria-expanded={open}
    aria-controls="ed-rule-check"
    class="trail -mx-2 flex h-9 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 text-start text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
    onpointerenter={prepare}
    onfocus={prepare}
    onclick={toggle}
  >
    Check a rule
    <Icon name="right" size={14} class="-me-1 text-muted-foreground chevron {open ? 'rotate-90' : ''}" />
  </button>
  <Unfold {open} id="ed-rule-check" class="flex flex-col gap-3 pt-1.5 pb-3">
      {#if failed}
        <LoadError message={failed} onretry={load} />
      {:else if !rules}
        <div class="h-9"></div>
      {:else if !rules.length}
        <p class="text-sm text-muted-foreground">This key has no rules yet. <a href={pageHref(`/keys/${siteKey}/rules`)} class="rounded-sm text-foreground underline decoration-current/30 underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">Add a rule</a></p>
      {:else}
        <Select
          bind:value={() => picked, (id) => choose(id)}
          class="w-full"
          aria-label="Rule to check"
          options={rules.map((r) => [r.id, r.enabled ? r.name : `${r.name}, off`])}
        />
        {#if result.rows.length}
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
        <p class="text-sm text-pretty text-muted-foreground" role="status">{verdict} <a href={pageHref(`/keys/${siteKey}/rules`)} class="rounded-sm whitespace-nowrap text-foreground underline decoration-current/30 underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">Open rules</a></p>
      {/if}
  </Unfold>
</section>
