<script>
import {
  Button,
  Empty,
  Icon,
  PageHeader,
  RangePicker,
  Select,
  Table,
} from "../../components/cap/index.js";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { fullFmt, minuteFmt, timeFmt } from "../../lib/format.js";
import { app, projectOf } from "../../lib/state.svelte.js";
import PeopleTabs from "../accounts/PeopleTabs.svelte";
import Detail from "../history/Detail.svelte";
import {
  actorDetail,
  actorName,
  dayLabel,
  fieldName,
  hasDetail,
  valueText,
} from "../history/history.js";
import { PROJECT_SETTINGS_TABS } from "../keyTabs.js";

const RANGES = [
  { id: "24h", label: "Past day", ms: 86_400_000 },
  { id: "7d", label: "Past 7 days", ms: 7 * 86_400_000 },
  { id: "30d", label: "Past 30 days", ms: 30 * 86_400_000 },
  { id: "90d", label: "Past 90 days", ms: 90 * 86_400_000 },
];
const KINDS = [
  ["", "All changes"],
  ["config", "Settings"],
  ["rules", "Rules"],
  ["blocks", "Blocks"],
  ["lists", "Lists"],
  ["webhooks", "Webhooks"],
  ["feeds", "Ban feeds"],
  ["metrics", "Metrics"],
  ["signals", "Custom signals"],
  ["shares", "Share links"],
  ["accounts", "Account data"],
  ["views", "Saved views"],
  ["keys", "Keys"],
  ["projects", "Project"],
];
const SOURCES = [
  ["api", "Any API key"],
  ["mcp", "MCP apps"],
  ["sync", "Site sync"],
  ["feed", "Ban feeds"],
  ["cap", "Cap"],
];

const project = $derived(
  app.key.project ?? projectOf(app.key.siteKey) ?? { id: app.key.siteKey },
);
const pid = $derived(project.id);
const keys = $derived(
  project.keys ?? [{ siteKey: app.key.siteKey, name: app.key.name }],
);

let kind = $state("");
let actor = $state("");
let key = $state("");
let range = $state("90d");
let custom = $state(null);
let entries = $state(null);
const anyDetail = $derived(!!entries?.some(hasDetail));
const showWhere = $derived(
  new Set((entries ?? []).map((e) => e.siteKey ?? "")).size > 1,
);
const showChange = $derived((entries ?? []).some((e) => brief(e)));
let next = $state(null);
let error = $state("");
let more = $state(false);
let open = $state(new Set());
let seen = $state(new Map());

const filtered = $derived(
  !!(kind || actor || key || custom || range !== "90d"),
);

const actorKey = (a) =>
  a?.type === "api" && a.id
    ? `api:${a.id}`
    : a?.type === "dashboard" && a.name
      ? `dashboard:${a.name}`
      : null;

const actors = $derived([
  ["", "Anyone"],
  ...[...seen].map(([id, a]) => [id, actorName(a)]),
  ...SOURCES,
]);

const where = $derived([
  ["", "All keys and project"],
  ["project", "Project only"],
  ...keys.map((k) => [k.siteKey, k.name || k.siteKey]),
]);

const span = () => {
  if (custom) return { from: custom.from, to: custom.to };
  const r = RANGES.find((x) => x.id === range) ?? RANGES.at(-1);
  return { from: Date.now() - r.ms };
};

let seq = 0;

async function load(cursor) {
  const req = ++seq;
  const res = await api(
    "GET",
    `/projects/${encodeURIComponent(pid)}/audit${qs({ kind, actor, siteKey: key, cursor, limit: 50, ...span() })}`,
  );
  if (req !== seq) return;
  if (!Array.isArray(res?.entries)) {
    error = res?.error || "Couldn't load the audit log";
    entries ??= [];
    return;
  }
  error = "";
  entries = cursor ? [...(entries ?? []), ...res.entries] : res.entries;
  next = res.next;
  const s = new Map(seen);
  for (const e of res.entries) {
    const id = actorKey(e.actor);
    if (id && !s.has(id)) s.set(id, e.actor);
  }
  if (s.size !== seen.size) seen = s;
}

$effect(() => {
  pid;
  kind;
  actor;
  key;
  range;
  custom;
  entries = null;
  open = new Set();
  load();
});

const toggle = (id) => {
  const s = new Set(open);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  open = s;
};

const sentence = (s) => s.replace(/^./, (c) => c.toUpperCase());

const brief = (e) => {
  const d = e.detail ?? {};
  if (d.changes?.length) {
    const [c] = d.changes;
    const rest = d.changes.length - 1;
    const first =
      (c.from === null || typeof c.from !== "object") &&
      (c.to === null || typeof c.to !== "object")
        ? `${fieldName(c.field)} ${valueText(c.from)} to ${valueText(c.to)}`
        : fieldName(c.field);
    return rest ? `${first}, and ${rest} more` : first;
  }
  const parts = [
    d.added?.length && `${d.added.length} added`,
    d.changed?.length && `${d.changed.length} changed`,
    d.removed?.length && `${d.removed.length} removed`,
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  if (e.count)
    return `${e.count.toLocaleString()} ${e.count === 1 ? "entry" : "entries"}`;
  return "";
};

const clear = () => {
  kind = "";
  actor = "";
  key = "";
  range = "90d";
  custom = null;
};
</script>

<PageHeader title="Project settings">
  {#snippet actions()}
    <RangePicker
      value={range}
      ranges={RANGES}
      {custom}
      onchange={(id) => {
        custom = null;
        range = id;
      }}
      oncustom={(c) => (custom = { from: c.from, to: c.to })}
    />
  {/snippet}
</PageHeader>

<div class="sticky top-12 z-10 border-b border-border bg-background md:top-0 md:-mt-11 md:pt-11">
  <PeopleTabs tabs={PROJECT_SETTINGS_TABS} label="Project settings" />
  <div class="flex min-h-12 flex-wrap items-center gap-2 px-4 py-2 md:px-5" role="group" aria-label="Filter changes">
    <label class="sr-only" for="audit-kind">Kind of change</label>
    <Select id="audit-kind" size="sm" class="w-40" options={KINDS} bind:value={kind} />
    <label class="sr-only" for="audit-actor">Made by</label>
    <Select id="audit-actor" size="sm" class="w-44" options={actors} bind:value={actor} />
    {#if keys.length > 1}
      <label class="sr-only" for="audit-key">Key</label>
      <Select id="audit-key" size="sm" class="w-44" options={where} bind:value={key} />
    {/if}
  </div>
</div>

{#if entries === null}
  <p class="px-4 py-5 text-sm text-muted-foreground md:px-5" role="status">Loading changes</p>
{:else if error && !entries.length}
  <p class="px-4 py-5 text-sm text-destructive md:px-5" role="alert">{error}</p>
{:else if !entries.length}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art={filtered ? "search" : "history"} variant={filtered ? "filtered" : "full"} title={filtered ? "No results" : "No changes yet"}>
      {filtered ? "Nothing matches in this range." : "Changes to this project's keys, rules, lists and blocks show up here."}
      {#snippet action()}{#if filtered}<Button size="sm" onclick={clear}>Clear filters</Button>{/if}{/snippet}
    </Empty>
  </div>
{:else}
  <Table flush>
    <TableHeader class="max-lg:hidden">
      <TableRow>
        <TableHead class="w-px">Time</TableHead>
        <TableHead class="w-px">Who</TableHead>
        <TableHead>What changed</TableHead>
        {#if showWhere}<TableHead class="w-px">Where</TableHead>{/if}
        {#if showChange}<TableHead class="max-lg:hidden">Change</TableHead>{/if}
      </TableRow>
    </TableHeader>
    <TableBody>
      {#each entries as e, i (e.id)}
        {@const expandable = hasDetail(e)}
        {@const expanded = open.has(e.id)}
        {@const detail = actorDetail(e.actor)}
        {#if !i || dayLabel(entries[i - 1].at) !== dayLabel(e.at)}
          <TableRow class="bg-muted/50 hover:bg-muted/50"><TableCell colspan="5" class="h-8! py-0! text-xs font-medium text-muted-foreground">{dayLabel(e.at)}</TableCell></TableRow>
        {/if}
        <TableRow class={expandable ? "cursor-pointer" : ""} onclick={expandable ? () => toggle(e.id) : undefined}>
          <TableCell class="whitespace-nowrap text-muted-foreground tabular-nums">
            <span class="flex items-center gap-1.5">
              {#if expandable}
                <button
                  type="button"
                  class="-ms-1.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
                  aria-expanded={expanded}
                  aria-label="{expanded ? 'Hide' : 'Show'} what changed"
                  onclick={(ev) => {
                    ev.stopPropagation();
                    toggle(e.id);
                  }}
                >
                  <Icon name="right" size={12} class="transition-transform duration-150 {expanded ? 'rotate-90' : ''}" />
                </button>
              {:else if anyDetail}
                <span class="-ms-1.5 size-6 shrink-0" aria-hidden="true"></span>
              {/if}
              <time datetime={new Date(e.at).toISOString()} title={fullFmt.format(new Date(e.at))}><span class="max-lg:hidden">{timeFmt.format(new Date(e.at))}</span><span class="lg:hidden">{minuteFmt.format(new Date(e.at))}</span></time>
            </span>
          </TableCell>
          <TableCell class="max-w-48 whitespace-nowrap max-lg:hidden">
            <span class="block truncate" title={actorName(e.actor)}>{actorName(e.actor)}</span>
            {#if detail}<span class="block truncate text-xs text-muted-foreground" title={detail}>{detail}</span>{/if}
          </TableCell>
          <TableCell class="w-full max-w-0">
            <span class="block text-pretty [overflow-wrap:anywhere]">{sentence(e.summary)}</span>
            <span class="block truncate text-xs text-muted-foreground lg:hidden"><span>{actorName(e.actor)}{showWhere ? ", " : ""}</span>{#if showWhere}{e.siteKey ? e.keyName || e.siteKey : "Project"}{/if}</span>
          </TableCell>
          {#if showWhere}
            <TableCell class="max-w-44 whitespace-nowrap max-lg:hidden">
              <span class="block truncate {e.siteKey ? '' : 'text-muted-foreground'}" title={e.siteKey}>{e.siteKey ? e.keyName || e.siteKey : "Project"}</span>
            </TableCell>
          {/if}
          {#if showChange}
            <TableCell class="max-w-64 whitespace-nowrap text-muted-foreground tabular-nums max-lg:hidden">
              <span class="block truncate" title={brief(e)}>{brief(e)}</span>
            </TableCell>
          {/if}
        </TableRow>
        {#if expanded}
          <TableRow class="hover:bg-transparent">
            <TableCell colspan="5" class="px-4 pt-0 pb-3 whitespace-normal md:ps-12 md:pe-5">
              <Detail detail={e.detail} />
            </TableCell>
          </TableRow>
        {/if}
      {/each}
    </TableBody>
  </Table>
  {#if next}
    <div class="flex items-center border-t border-border px-4 py-3 md:px-5">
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
{/if}
