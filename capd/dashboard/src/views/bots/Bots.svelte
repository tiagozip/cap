<script module>
const kept = new Map();
</script>

<script>
import { tick, untrack } from "svelte";
import { Button, Drawer, Empty, Failed, Icon, PageHeader, RangePicker, Tag, toast } from "../../components/cap/index.js";
import { Card } from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import { app, navigate, pageQuery, setQuery } from "../../lib/state.svelte.js";
import { noteVisit } from "../../lib/visits.js";
import { setup } from "../../polish/first-run/setup.svelte.js";
import { EVENT_VIEWS } from "../keyTabs.js";
import PageTabs from "../PageTabs.svelte";
import BlockBot from "./BlockBot.svelte";
import BotProfile from "./BotProfile.svelte";
import {
  addRule,
  blockRule,
  dropRule,
  getsThrough,
  isStopped,
  STATUS,
  tells,
} from "./bots.js";
import Creature from "./Creature.svelte";
import { firstKind, scopeOf, sourcesPath, warm } from "./sources.js";
import Strip from "./Strip.svelte";

const RANGES = [
  { id: "24h", short: "1d", label: "Past day", long: "the last 24 hours" },
  { id: "7d", short: "7d", label: "Past 7 days", long: "the last 7 days" },
  { id: "30d", short: "30d", label: "Past 30 days", long: "the last 30 days" },
  { id: "90d", short: "90d", label: "Past 90 days", long: "the last 90 days" },
];

const NEW_FOR = 7 * 86_400_000;

const siteKey = app.key.siteKey;
const since = noteVisit(siteKey);
const asked = pageQuery();
const wantsSince = asked.get("since") === "visit" && since;

let range = $state(
  RANGES.some((r) => r.id === asked.get("range")) ? asked.get("range") : "7d",
);
let custom = $state(
  wantsSince
    ? { from: since, to: Date.now(), label: "Since your last visit" }
    : null,
);
let caught = $state(null);
let blocking = $state.raw(null);
const path = $derived(
  `/keys/${siteKey}/bots${qs(custom ? { from: custom.from, to: custom.to } : { range })}`,
);
let data = $state.raw(untrack(() => kept.get(path) ?? null));
let shown = untrack(() => ({ range, custom }));
let error = $state(null);
let loading = $state(false);
let picked = $state(asked.get("bot"));
let open = $state(!!asked.get("bot"));
let seq = 0;
let sort = $state("n");
let stopping = $state(null);

const long = $derived(
  custom
    ? custom.label
      ? "since your last visit"
      : "in this range"
    : `in ${RANGES.find((r) => r.id === range).long}`,
);
const groups = $derived.by(() => {
  const all = (data?.bots ?? []).map((b) =>
    b.status === "new" && Date.now() - b.first > NEW_FOR
      ? { ...b, status: "active" }
      : b,
  );
  all.sort((a, b) => b[sort] - a[sort] || b.n - a.n);
  return [
    { title: "Getting through", bots: all.filter(getsThrough) },
    { title: "Stopped", bots: all.filter((b) => !getsThrough(b)) },
  ].filter((g) => g.bots.length);
});
const bots = $derived(groups.flatMap((g) => g.bots));
const bot = $derived(bots.find((b) => b.id === picked));
const place = $derived(bots.findIndex((b) => b.id === picked));
const windowed = $derived(
  custom ? `window:${custom.from}-${custom.to}` : `range:${range}`,
);

const keep = (res) => {
  data = res;
  shown = { range, custom };
};

let early = null;
let peeking;
const peekRange = (id) => {
  clearTimeout(peeking);
  if (!id || (id === range && !custom)) return;
  peeking = setTimeout(() => {
    const path = `/keys/${siteKey}/bots${qs({ range: id })}`;
    if (early?.path === path && Date.now() - early.at < 10_000) return;
    early = { path, at: Date.now(), trip: api("GET", path) };
  }, 120);
};
const takeEarly = (path) => {
  clearTimeout(peeking);
  const found = early;
  early = null;
  return found?.path === path && Date.now() - found.at < 10_000
    ? found.trip
    : api("GET", path);
};

const load = async () => {
  const id = ++seq;
  const asked = path;
  loading = true;
  const known = kept.get(asked);
  if (known) keep(known);
  const res = await takeEarly(asked);
  if (id !== seq) return;
  loading = false;
  error = res?.error ? res.error : null;
  if (!error) {
    if (kept.size >= 20) kept.clear();
    kept.set(asked, res);
    keep(res);
    return;
  }
  if (!data) return;
  ({ range, custom } = shown);
  toast.error(`Couldn't load the signal clusters: ${error}`);
};
load();

const setRange = (r) => {
  range = r;
  custom = null;
  load();
};

let arrived = false;
$effect(() => {
  const next = new URLSearchParams(app.route.query);
  if (!arrived) {
    arrived = true;
    return;
  }
  untrack(() => {
    const span = next.get("range");
    if (RANGES.some((r) => r.id === span) && (custom || span !== range))
      setRange(span);
    if (!next.get("bot")) return;
    picked = next.get("bot");
    open = true;
  });
});

const warmBot = (b) => {
  if (!b) return;
  warm(
    sourcesPath(
      `/keys/${siteKey}/bots/${b.id}`,
      scopeOf({ by: firstKind(b), range, custom }),
    ),
  );
};
let resting;
const rest = (b) => {
  clearTimeout(resting);
  resting = setTimeout(warmBot, 80, b);
};
const leave = () => clearTimeout(resting);

const openerOf = (id) => document.querySelector(`[data-bot="${id}"]`);
const show = (b) => {
  if (open && picked === b.id) return;
  caught = null;
  picked = b.id;
  open = true;
  setQuery(`bot=${b.id}`);
  tick().then(() => {
    document
      .querySelector("[data-bot-profile]")
      ?.parentElement?.scrollTo({ top: 0 });
  });
};

const showDisguise = async (id) => {
  if (!bots.some((b) => b.id === id)) {
    range = "90d";
    custom = null;
    await load();
  }
  const next = bots.find((b) => b.id === id);
  if (next && open) show(next);
};

const glide = async (change) => {
  const rows = () => document.querySelectorAll("li[data-bot]");
  const before = new Map(
    [...rows()].map((r) => [r.dataset.bot, r.getBoundingClientRect().top]),
  );
  await change();
  await tick();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const row of rows()) {
    const by = before.get(row.dataset.bot) - row.getBoundingClientRect().top;
    if (by)
      row.animate(
        { translate: [`0 ${by}px`, "0 0"] },
        { duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
  }
};

const stop = async (b) => {
  if (stopping) return;
  stopping = b.id;
  const { added, failed } = await addRule([siteKey], blockRule(b));
  stopping = null;
  if (!added.length)
    return toast.error(`Couldn't block ${b.name}: ${failed[0].error}`);
  caught = b.id;
  await glide(load);
  toast.success(`Blocked ${b.name}`, {
    action: {
      label: "Undo",
      run: async () => {
        const [left] = await dropRule(added);
        if (left) toast.error(`Couldn't unblock ${b.name}: ${left.error}`);
        else toast.success(`Unblocked ${b.name}`);
        glide(load);
      },
    },
  });
};

const step = (by) => {
  const next = bots[place + by];
  if (!next) return;
  caught = null;
  picked = next.id;
  setQuery(`bot=${next.id}`);
  openerOf(next.id)?.scrollIntoView({ block: "nearest" });
  rest(bots[place + by]);
};

const hide = async () => {
  caught = null;
  setQuery("");
  await tick();
  if (document.activeElement === document.body)
    openerOf(picked)
      ?.closest("[data-bot]")
      ?.querySelector("[data-opener]")
      ?.focus({ preventScroll: true });
};

const keys = (e) => {
  if (!open || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (
    e.target.closest?.(
      "input, textarea, select, [contenteditable], [role=slider], [role=menu], [role=listbox], [role=grid], [data-slot=popover-content]",
    )
  )
    return;
  const dialog = e.target.closest?.("[role=dialog], [role=alertdialog]");
  if (dialog && !dialog.querySelector("[data-bot-profile]")) return;
  if (document.querySelector("[data-bot-profile] [data-selection]")) return;
  const by = { j: 1, k: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!by) return;
  e.preventDefault();
  step(by);
};
</script>

<PageHeader title="Signal clusters">
  {#snippet nav()}<span class="flex self-stretch max-md:hidden"><PageTabs items={EVENT_VIEWS} label="Events" /></span>{/snippet}
  {#snippet actions()}
    <RangePicker
      value={range}
      ranges={RANGES}
      {custom}
      {since}
      onchange={setRange}
      onpeek={peekRange}
      oncustom={(c) => {
        custom = c;
        load();
      }}
    />
  {/snippet}
</PageHeader>
<div class="overflow-x-auto border-b border-border px-2 md:hidden"><PageTabs items={EVENT_VIEWS} label="Events" compact /></div>

<div class="flex flex-1 flex-col gap-4 px-4 pt-5 pb-12 md:px-5">
  {#if error && !data}
    <Failed what="the signal clusters" error={error} onretry={load} />
  {:else if data?.storage === "redis" || data?.storage === "off"}
    <Empty art="signals" title="Signal clusters need stored events">
      {data.storage === "off" ? "Analytics are off, so Cap isn't recording events." : "Cap is only counting totals, so it can't group attempts by signal."}
      {#snippet action()}<Button onclick={() => navigate({ view: "settings", section: "analytics" })}>Open storage settings</Button>{/snippet}
    </Empty>
  {:else}
    <Card variant="layered" class="@container min-w-0" style={data && bots.every(isStopped) ? "--action: 0px" : undefined} aria-busy={loading} role="region" aria-label="Signal clusters">
      {#each groups.length ? groups : [{ title: "Signal clusters", bots: [] }] as group, i (group.title)}
        <div class="cols px-4 py-2 text-xs font-medium text-muted-foreground">
          <h2 class="text-sm {group.bots.some(getsThrough) ? 'text-destructive' : 'text-foreground'}">{group.title}</h2>
          {#if !i}
            <span class="tells" aria-hidden="true">Signals</span>
            <span class="strip" aria-hidden="true">Past 90 days</span>
            {#each [["n", "Attempts", "wide"], ["passed", "Let in", ""]] as [by, label, shown] (by)}
              <span class="{shown} text-end"><button type="button" aria-pressed={sort === by} title="Sort by {label.toLowerCase()}" class="-my-1 inline-flex cursor-pointer items-center gap-0.5 rounded-sm py-1 whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring {sort === by ? 'text-foreground' : '[@media(hover:hover)]:hover:text-foreground'}" onclick={() => (sort = by)}>{label}{#if sort === by}<Icon name="down" size={12} />{/if}</button></span>
            {/each}
          {/if}
        </div>
        <ul class="flex flex-col divide-y divide-border overflow-hidden rounded-lg bg-background {data ? '' : 'h-84'}" aria-label={group.title}>
          {#if data && !bots.length}
            <li class="cols h-14 px-4 text-sm text-muted-foreground">
              <span>No signal clusters {long}</span>
              <span class="tells"></span>
              <span class="strip"></span>
              <span class="wide text-end tabular-nums">0</span>
              <span class="text-end tabular-nums">0</span>
            </li>
            {#if setup[siteKey]?.startedDone !== false && (custom || range !== "90d")}
              <li class="grid h-40 place-items-center"><Button aria-busy={loading} onpointerenter={() => peekRange("90d")} onfocus={() => peekRange("90d")} onclick={() => setRange("90d")}>Show past 90 days</Button></li>
            {/if}
          {/if}
          {#each group.bots as b (b.id)}
            {@const status = STATUS[b.status]}
            {@const through = getsThrough(b)}
            {@const signs = tells(b.marks)}
            <li data-bot={b.id} class="relative">
              <button
                type="button"
                class="cols h-14 w-full cursor-pointer px-4 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [@media(hover:hover)]:hover:bg-nav-hover {open && picked === b.id ? 'bg-nav-active' : ''}"
                aria-haspopup="dialog"
                data-opener
                onpointerenter={() => rest(b)}
                onpointerleave={leave}
                onfocus={() => rest(b)}
                onblur={leave}
                onclick={() => show(b)}
              >
                <span class="flex min-w-0 items-center gap-3">
                  <Creature id={b.id} blocked={isStopped(b)} />
                  <span class="truncate font-medium">{b.name}</span>
                  {#if status && !isStopped(b)}<Tag tone={status.tone}>{status.label}</Tag>{/if}
                </span>
                <span class="tells line-clamp-2 leading-5 text-muted-foreground" title={signs.join(" / ")}>{signs.slice(0, 2).join(" / ")}</span>
                <Strip history={b.history} passed={b.passedHistory} blocked={b.blockedHistory} from={data.history.from} range={data.range} class="strip" />
                <span class="wide text-end tabular-nums">{compact(b.n)}</span>
                <span class="text-end tabular-nums {through ? 'font-semibold text-destructive' : 'text-muted-foreground'}">{#if b.passed && b.passed === b.n}<span class="wide">All</span><span class="narrow">{compact(b.passed)}</span>{:else}{b.passed ? compact(b.passed) : "None"}{/if}</span>
                {#if isStopped(b)}<span class="sr-only">Blocked</span>{/if}
              </button>
              {#if !isStopped(b)}
                <span class="pointer-events-none absolute inset-y-0 end-4 flex items-center">
                  <Button needs="rules" size="sm" class="pointer-events-auto relative after:absolute after:-inset-y-1.5 after:-inset-x-1" aria-label="Block {b.name}" loading={stopping === b.id} onclick={() => stop(b)}>Block</Button>
                </span>
              {/if}
            </li>
          {/each}
        </ul>
      {/each}
    </Card>
  {/if}
</div>

<svelte:window onkeydown={keys} />

<Drawer
  bind:open
  docked
  title={bot?.name ?? "Signal cluster"}
  onclose={hide}
>
  {#snippet lead()}{#if bot}<Creature id={bot.id} size={40} blocked={isStopped(bot)} caught={caught === bot.id} alive />{/if}{/snippet}
  {#snippet actions()}
    {#if bots.length > 1 && bot}
      {#each [[-1, "left", "Previous cluster", "ArrowLeft K"], [1, "right", "Next cluster", "ArrowRight J"]] as [by, icon, label, shortcut] (by)}
        <Button variant="ghost" size="sm" icon aria-label={label} aria-keyshortcuts={shortcut} title={label} disabled={!bots[place + by]} onpointerenter={() => rest(bots[place + by])} onpointerleave={leave} onfocus={() => rest(bots[place + by])} onclick={() => step(by)}>
          <Icon name={icon} size={16} />
        </Button>
      {/each}
    {/if}
  {/snippet}
  {#if bot}
    <div data-bot-profile class="flex min-h-full flex-col">{#key bot.id}<BotProfile {bot} history={data.history} span={data.range} {siteKey} window={windowed} {range} {custom} {long} ondisguise={showDisguise} onblock={() => (blocking = bot)} onrules={load} />{/key}</div>
  {:else if data}
    <p class="text-sm text-muted-foreground">This cluster didn't show up {long}.</p>
  {/if}
</Drawer>

{#if blocking}
  <BlockBot
    bot={blocking}
    {siteKey}
    {range}
    {custom}
    {long}
    onchange={async (added) => {
      const id = blocking?.id;
      if (added) caught = id;
      await glide(load);
      if (!open && document.activeElement === document.body)
        openerOf(id)
          ?.querySelector("[data-opener]")
          ?.focus({ preventScroll: true });
    }}
    onclose={() => (blocking = null)}
  />
{/if}

<style>
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 2.5rem var(--action, 3.5rem);
    align-items: center;
    column-gap: 0.5rem;
  }

  .cols > :global(:is(.tells, .strip)),
  .wide {
    display: none;
  }

  @container (min-width: 40rem) {
    .cols {
      column-gap: 1rem;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr) 5rem 3.75rem var(--action, 4.5rem);
    }

    .cols > .tells {
      display: -webkit-box;
    }

    .wide {
      display: inline;
    }

    .narrow {
      display: none;
    }
  }

  @container (min-width: 58rem) {
    .cols {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) 10rem 5rem 3.75rem var(--action, 4.5rem);
    }

    .cols > :global(.strip) {
      display: flex;
    }
  }
</style>
