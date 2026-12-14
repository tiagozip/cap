<script>
import {
  Button,
  Empty,
  Group,
  Icon,
  Select,
} from "../../components/cap/index.js";
import { Collapsible, CollapsibleContent } from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { fullFmt, minuteFmt, timeFmt } from "../../lib/format.js";
import Detail from "./Detail.svelte";
import { actorDetail, actorName, dayLabel, hasDetail } from "./history.js";

let { id = "history", title = "Changes", description } = $props();

const kinds = [
  ["", "All changes"],
  ["rules", "Rules"],
  ["config", "Settings"],
  ["blocks", "Blocks"],
  ["lists", "Lists"],
  ["webhooks", "Webhooks"],
  ["feeds", "Ban feeds"],
  ["metrics", "Metrics"],
  ["signals", "Custom signals"],
  ["shares", "Share links"],
  ["accounts", "Account data"],
  ["keys", "Site keys"],
  ["projects", "Projects"],
  ["apikeys", "API keys"],
  ["access", "Sign-in and MCP"],
  ["settings", "Server settings"],
];
const actors = [
  ["", "Anyone"],
  ["dashboard", "Dashboard"],
  ["api", "API keys"],
  ["mcp", "MCP apps"],
  ["sync", "Site sync"],
  ["feed", "Ban feeds"],
  ["cap", "Cap"],
];

let kind = $state("");
let actor = $state("");
let entries = $state(null);
let next = $state(null);
let error = $state("");
let more = $state(false);
let open = $state(new Set());
let generation = 0;

async function load(cursor, request = ++generation) {
  const res = await api(
    "GET",
    `/audit${qs({ kind, actor, cursor, limit: 50 })}`,
  );
  if (request !== generation) return;
  if (!Array.isArray(res?.entries)) {
    error = res?.error || "Couldn't load the history";
    entries ??= [];
    return;
  }
  error = "";
  entries = cursor ? [...(entries ?? []), ...res.entries] : res.entries;
  next = res.next;
}

$effect(() => {
  kind;
  actor;
  entries = null;
  error = "";
  next = null;
  open = new Set();
  load();
});

const days = $derived.by(() => {
  const out = [];
  for (const e of entries ?? []) {
    const label = dayLabel(e.at);
    if (out.at(-1)?.label !== label) out.push({ label, items: [] });
    out.at(-1).items.push(e);
  }
  return out;
});

const toggle = (eid) => {
  const s = new Set(open);
  if (s.has(eid)) s.delete(eid);
  else s.add(eid);
  open = s;
};
</script>

<Group {id} {title} {description} flush>
  {#snippet action()}
    <div class="flex items-center gap-2">
      <label class="sr-only" for="{id}-kind">Kind of change</label>
      <Select id="{id}-kind" size="sm" class="w-36" options={kinds} bind:value={kind} />
      <label class="sr-only" for="{id}-actor">Made by</label>
      <Select id="{id}-actor" size="sm" class="w-32" options={actors} bind:value={actor} />
    </div>
  {/snippet}
  {#if entries === null}
    <p class="px-5 py-5 text-sm text-muted-foreground" role="status">Loading changes</p>
  {:else if error && !entries.length}
    <div class="flex flex-wrap items-center gap-3 px-5 py-5" role="alert">
      <p class="text-sm text-destructive">{error}</p>
      <Button size="sm" onclick={() => load()}>Try again</Button>
    </div>
  {:else if !entries.length}
    <Empty art={kind || actor ? "search" : "history"} variant={kind || actor ? "filtered" : "full"} title={kind || actor ? "No results" : "No changes yet"}>
      {kind || actor ? "Nothing matches in the past 90 days." : "Changes to settings, rules, blocks and lists show up here with who made them."}
      {#snippet action()}{#if kind || actor}<Button size="sm" onclick={() => { kind = ""; actor = ""; }}>Clear filters</Button>{/if}{/snippet}
    </Empty>
  {:else}
    <div class="flex flex-col gap-5 px-5 py-4">
      {#each days as day (day.label)}
        <section aria-label={day.label}>
          <h3 class="pb-1 text-xs font-medium text-muted-foreground">{day.label}</h3>
          <ol class="flex flex-col divide-y divide-border">
            {#each day.items as e (e.id)}
              {@const detail = actorDetail(e.actor)}
              <li class="flex flex-col gap-1 py-2.5">
                <div class="flex items-baseline gap-3">
                  <p class="min-w-0 flex-1 text-sm text-pretty [overflow-wrap:anywhere]">
                    <span class="font-medium">{actorName(e.actor)}</span>
                    {e.summary}{#if e.siteKey}{" "}<span class="text-muted-foreground">on {e.keyName || e.siteKey}</span>{/if}
                  </p>
                  <time class="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums" datetime={new Date(e.at).toISOString()} title={fullFmt.format(new Date(e.at))}><span class="max-sm:hidden">{timeFmt.format(new Date(e.at))}</span><span class="sm:hidden">{minuteFmt.format(new Date(e.at))}</span></time>
                </div>
                {#if detail || hasDetail(e)}
                  <div class="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                    {#if detail}<span>{detail}</span>{/if}
                    {#if hasDetail(e)}
                      <button
                        type="button"
                        class="inline-flex h-6 cursor-pointer items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
                        aria-expanded={open.has(e.id)}
                        onclick={() => toggle(e.id)}
                      >
                        {open.has(e.id) ? "Hide details" : "Show details"}
                        <Icon name={open.has(e.id) ? "up" : "down"} size={12} />
                      </button>
                    {/if}
                  </div>
                {/if}
                {#if hasDetail(e)}
                  <Collapsible open={open.has(e.id)}>
                    <CollapsibleContent>
                      <Detail class="mt-1" detail={e.detail} />
                    </CollapsibleContent>
                  </Collapsible>
                {/if}
              </li>
            {/each}
          </ol>
        </section>
      {/each}
      {#if next}
        <div>
          <Button
            size="sm"
            disabled={more}
            aria-busy={more}
            onclick={async () => {
              more = true;
              await load(next);
              more = false;
            }}
          >
            {more ? "Loading" : "Show older changes"}
          </Button>
        </div>
      {/if}
    </div>
    {#if error}
      <div class="flex flex-wrap items-center gap-3 px-5 pb-4" role="alert">
        <p class="text-sm text-destructive">{error}</p>
        <Button size="sm" onclick={() => load(next)}>Try again</Button>
      </div>
    {/if}
  {/if}
</Group>
