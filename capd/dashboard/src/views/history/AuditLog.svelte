<script>
import { tick, untrack } from "svelte";
import {
  Button,
  Empty,
  Icon,
  Input,
  LoadError,
  More,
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
import { dateFmt, fullFmt, minuteFmt } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { entityHover } from "../accounts/entity/hover.svelte.js";
import ActorIcon from "./ActorIcon.svelte";
import Detail from "./Detail.svelte";
import {
  actorDetail,
  actorName,
  entryName,
  fieldName,
  hasDetail,
  valueText,
} from "./history.js";

let {
  title,
  tabs,
  path,
  kinds,
  sources = [],
  keys = [],
  everywhere,
  elsewhere = "",
  blank,
} = $props();

const RANGES = [
  { id: "24h", label: "Past day", ms: 86_400_000 },
  { id: "7d", label: "Past 7 days", ms: 7 * 86_400_000 },
  { id: "30d", label: "Past 30 days", ms: 30 * 86_400_000 },
  { id: "90d", label: "Past 90 days" },
];
const SOURCES = [
  ["api", "Any API key"],
  ["mcp", "MCP apps"],
  ["sync", "Site sync"],
  ["feed", "Ban feeds"],
  ["cap", "Cap"],
];

const asked = new URLSearchParams(app.route.query ?? "");
const askedFrom = Number(asked.get("from"));
const askedTo = Number(asked.get("to"));
const focused = asked.get("entry");

let kind = $state("");
let actor = $state("");
let key = $state("");
let range = $state("90d");
let query = $state("");
let q = $state("");
let custom = $state.raw(
  askedFrom && askedTo > askedFrom ? { from: askedFrom, to: askedTo } : null,
);
const cacheKey = () =>
  `${path}${qs({ kind, actor, siteKey: key, q, range, from: custom?.from, to: custom?.to })}`;
const first = untrack(() => recall(cacheKey()));
let entries = $state.raw(first?.entries ?? null);
const anyDetail = $derived(!!entries?.some(hasDetail));
const showWhere = $derived(
  new Set((entries ?? []).map((e) => e.siteKey ?? "")).size > 1,
);
let next = $state(first?.next ?? null);
let error = $state("");
let more = $state(false);
let open = $state.raw(new Set());
let seen = $state.raw(new Map());

const filtered = $derived(
  !!(kind || actor || key || q || custom || range !== "90d"),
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
  ...sources,
  ...SOURCES,
]);

const where = $derived([
  ...everywhere,
  ...keys.map((k) => [k.siteKey, k.name || k.siteKey]),
]);

const placeOf = (e) => (e.siteKey ? e.keyName || e.siteKey : elsewhere);
const accountOf = (e) =>
  e.siteKey && e.route?.includes("/review/") ? e.params?.account : null;

const span = () => {
  if (custom) return { from: custom.from, to: custom.to };
  const { ms } = RANGES.find((r) => r.id === range);
  return ms ? { from: Date.now() - ms } : {};
};

const read = (cursor) =>
  api(
    "GET",
    `${path}${qs({ kind, actor, siteKey: key, q, cursor, limit: 50, ...span() })}`,
  );

let ahead = null;
const readOlder = () => {
  const at = `${cacheKey()} ${next}`;
  if (ahead?.at !== at) ahead = { at, answer: read(next) };
  return ahead.answer;
};

let seq = 0;

async function load(cursor) {
  const req = ++seq;
  const at = cacheKey();
  const known = !cursor && recall(at);
  if (known) ({ entries, next } = known);
  const res = await (cursor ? readOlder() : read());
  if (cursor) ahead = null;
  if (req !== seq) return;
  if (!Array.isArray(res?.entries)) {
    error = res?.error || "The server didn't answer.";
    if (!cursor) entries = [];
    return;
  }
  error = "";
  entries = cursor ? [...(entries ?? []), ...res.entries] : res.entries;
  next = res.next;
  if (!cursor) remember(at, { entries: res.entries, next: res.next });
  const hit = !cursor && focused && entries.find((e) => e.id === focused);
  if (hit) {
    if (hasDetail(hit)) open = new Set([hit.id]);
    tick().then(() =>
      document
        .querySelector("tr[data-focused]")
        ?.scrollIntoView({ block: "center" }),
    );
  }
  const s = new Map(seen);
  for (const e of res.entries) {
    const id = actorKey(e.actor);
    if (id && !s.has(id)) s.set(id, e.actor);
  }
  if (s.size !== seen.size) seen = s;
}

$effect(() => {
  path;
  kind;
  actor;
  key;
  q;
  range;
  custom;
  untrack(() => load());
});

let typing;
const search = (value) => {
  query = value;
  clearTimeout(typing);
  typing = setTimeout(() => {
    q = value.trim();
  }, 250);
};

const older = async () => {
  more = true;
  await load(next);
  more = false;
};

const toggle = (id) => {
  const s = new Set(open);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  open = s;
};

const MENTION =
  /(?<=\bthe list ")[^"]+(?=")|(?<=\brule ")[^"]+(?=")|\bAS\d+\b|(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d./])/g;
const pieces = ({ summary, siteKey }) => {
  const out = [];
  let from = 0;
  for (const { 0: text, index } of summary.matchAll(MENTION)) {
    const before = summary.slice(0, index);
    const named = before.endsWith('"');
    const kind = !named
      ? text.startsWith("AS")
        ? "network"
        : "ip"
      : before.endsWith('the list "')
        ? "list"
        : "rule";
    out.push(
      [before.slice(from)],
      [
        text,
        kind,
        kind === "network" ? text.slice(2) : text,
        { siteKey: siteKey || app.key?.siteKey, named },
      ],
    );
    from = index + text.length;
  }
  out.push([summary.slice(from)]);
  return out;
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
  const total = [d.added, d.changed, d.removed].reduce(
    (n, list) => n + (list?.length ?? 0),
    0,
  );
  if (total === 1) return sentence((d.changed?.[0]?.fields ?? []).join(", "));
  const parts = [
    d.added?.length && `${d.added.length} added`,
    d.changed?.length && `${d.changed.length} changed`,
    d.removed?.length && `${d.removed.length} removed`,
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  if (d.sample?.length) {
    const names = d.sample.slice(0, 2).map(entryName);
    const rest = (e.count ?? d.sample.length) - names.length;
    return `${names.join(", ")}${rest > 0 ? `, and ${rest.toLocaleString(locale)} more` : ""}`;
  }
  if (e.count)
    return `${e.count.toLocaleString(locale)} ${e.count === 1 ? "entry" : "entries"}`;
  return "";
};

const wordsOf = (text) =>
  text
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^["']+|["',.]+$/g, ""));

const extra = (e) => {
  const text = brief(e);
  const said = new Set(wordsOf(e.summary));
  return wordsOf(text).every((w) => said.has(w)) ? "" : text;
};

const clear = () => {
  clearTimeout(typing);
  query = "";
  q = "";
  kind = "";
  actor = "";
  key = "";
  range = "90d";
  custom = null;
};
</script>

{#snippet said(e)}
  {#each pieces({ ...e, summary: sentence(e.summary) }) as [text, ...hover], i (i)}{#if hover.length}<span {@attach entityHover(...hover)}>{text}</span>{:else}{text}{/if}{/each}
{/snippet}

<PageHeader {title}>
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
  {@render tabs()}
  <div class="grid min-h-12 grid-cols-2 items-center gap-2 px-4 py-2 sm:flex sm:flex-wrap md:px-5" role="group" aria-label="Filter changes">
    <label class="sr-only" for="audit-kind">Kind of change</label>
    <Select id="audit-kind" size="sm" class="w-full sm:w-40" options={kinds} bind:value={kind} />
    <label class="sr-only" for="audit-actor">Made by</label>
    <Select id="audit-actor" size="sm" class="w-full sm:w-44" options={actors} bind:value={actor} />
    {#if keys.length > 1}
      <label class="sr-only" for="audit-key">Key</label>
      <Select id="audit-key" size="sm" class="w-full sm:w-44" options={where} bind:value={key} />
    {/if}
    <label class="block sm:ms-auto sm:w-56 {keys.length > 1 ? '' : 'max-sm:col-span-2'}">
      <span class="sr-only">Search changes</span>
      <Input type="search" size="sm" icon="search" placeholder="Search changes" autocomplete="off" data-page-search value={query} oninput={(e) => search(e.currentTarget.value)} />
    </label>
  </div>
</div>

{#if entries && error && !entries.length}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art="offline" title="Couldn't load the audit log">
      {error}
      {#snippet action()}<Button size="sm" onclick={() => load()}>Try again</Button>{/snippet}
    </Empty>
  </div>
{:else if entries && !entries.length}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art={filtered ? "search" : "history"} variant={filtered ? "filtered" : "full"} title={filtered ? "No results" : "No changes yet"}>
      {filtered ? "Nothing matches these filters in this range." : blank}
      {#snippet action()}{#if filtered}<Button size="sm" onclick={clear}>Clear filters</Button>{/if}{/snippet}
    </Empty>
  </div>
{:else}
  <div aria-busy={!entries}>
  <More more={!!next} roll={false} busy={more} label="Show older changes" onmore={older} onpointerenter={readOlder} onfocus={readOlder}>
  <Table
    flush
    class="[&_td]:align-top [&_td:first-child]:ps-4! [&_td:last-child]:pe-4! md:[&_td:first-child]:ps-5! md:[&_td:last-child]:pe-5! [&_th:first-child]:ps-4! md:[&_th:first-child]:ps-5!"
  >
    <TableHeader class="max-lg:hidden">
      <TableRow>
        <TableHead class="w-40 min-w-40">Time</TableHead>
        <TableHead class="w-36 min-w-36 xl:w-72 xl:min-w-72">Who</TableHead>
        <TableHead class="w-full">What changed</TableHead>
        {#if showWhere}<TableHead class="w-px">Where</TableHead>{/if}
        {#if anyDetail}<TableHead class="w-px"><span class="sr-only">Details</span></TableHead>{/if}
      </TableRow>
    </TableHeader>
    <TableBody>
      {#each entries ?? [] as e (e.id)}
        {@const expandable = hasDetail(e)}
        {@const expanded = open.has(e.id)}
        {@const note = extra(e)}
        {@const place = placeOf(e)}
        {@const account = accountOf(e)}
        <TableRow
          data-focused={e.id === focused || undefined}
          data-state={e.id === focused ? "selected" : undefined}
          class="{expandable ? 'cursor-pointer' : 'hover:bg-transparent!'}"
          onclick={expandable ? (ev) => ev.target.closest("dl, a") || toggle(e.id) : undefined}
        >
          <TableCell class="h-auto! py-2.5! whitespace-nowrap text-muted-foreground tabular-nums">
            <time datetime={new Date(e.at).toISOString()} title={fullFmt.format(new Date(e.at))}>{dateFmt.format(e.at)}, {minuteFmt.format(e.at)}</time>
          </TableCell>
          <TableCell class="max-w-72 h-auto! py-2.5! whitespace-nowrap max-lg:hidden">
            <span class="flex items-center gap-2">
              <ActorIcon actor={e.actor} />
              <span class="truncate" title={[actorName(e.actor), actorDetail(e.actor)].filter(Boolean).join(", ")}>{actorName(e.actor)}{#if e.actor?.device}<span class="text-muted-foreground max-xl:hidden">{` / ${e.actor.device}`}</span>{/if}</span>
            </span>
          </TableCell>
          <TableCell class="w-full max-w-0 h-auto! py-2.5! whitespace-normal">
            <span class="me-2 text-pretty [overflow-wrap:anywhere]">{@render said(e)}</span>
            {#if note && !expanded}<span class="me-2 text-muted-foreground tabular-nums [overflow-wrap:anywhere]">{note}</span>{/if}
            {#if account}<a href={pageHref(`/keys/${e.siteKey}/users/${account}`)} class="rounded-sm text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" {@attach entityHover("user", account, { siteKey: e.siteKey })}>Open user</a>{/if}
            <span class="block truncate text-xs text-muted-foreground lg:hidden">{[actorName(e.actor), showWhere && place, e.actor?.device].filter(Boolean).join(", ")}</span>
            {#if expandable}
              <Unfold open={expanded} id="audit-detail-{e.id}" class="cursor-auto pt-2 pb-1">
                <Detail detail={e.detail} />
              </Unfold>
            {/if}
          </TableCell>
          {#if showWhere}
            <TableCell class="max-w-44 h-auto! py-2.5! whitespace-nowrap max-lg:hidden">
              <span class="block truncate {e.siteKey ? '' : 'text-muted-foreground'}" title={e.siteKey}>{place}</span>
            </TableCell>
          {/if}
          {#if anyDetail}
            <TableCell class="h-auto! py-2.5!">
              {#if expandable}
                <button
                  type="button"
                  class="relative -my-[3px] -me-1.5 flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
                  aria-expanded={expanded}
                  aria-controls="audit-detail-{e.id}"
                  aria-label="{expanded ? 'Hide' : 'Show'} what changed"
                  onclick={(ev) => {
                    ev.stopPropagation();
                    toggle(e.id);
                  }}
                >
                  <Icon name="down" size={14} class="chevron {expanded ? 'rotate-180' : ''}" />
                </button>
              {/if}
            </TableCell>
          {/if}
        </TableRow>
      {/each}
    </TableBody>
  </Table>
  </More>
  {#if error}<LoadError class="px-4 md:px-5" message={error} onretry={() => load(next)} />{/if}
  </div>
{/if}
