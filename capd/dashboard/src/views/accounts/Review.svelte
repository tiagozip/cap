<script>
import { onMount, tick, untrack } from "svelte";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  Icon,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  PageHeader,
  RangePicker,
  ScoreRing,
  toast,
} from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, go, pageHref } from "../../lib/state.svelte.js";
import { signalName } from "../explore/fields.js";
import Avatar from "./Avatar.svelte";
import { ACTION_TEXT, DURATIONS } from "./blocking.svelte.js";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityHeader from "./entity/EntityHeader.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import EventTable from "./entity/EventTable.svelte";
import StatStrip from "./entity/StatStrip.svelte";
import { deviceName, RANGES, topScore, userName } from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import Section from "./Section.svelte";

const sk = app.key.siteKey;
const REFILL = 5;
let risky = $state(70);
const RULE_ACTIONS = {
  block: "Denies",
  challenge: "Asks for a code",
  allow: "Allows",
  flag: "Flags",
  harder: "Makes the puzzle harder",
};
const DONE = {
  block: "Blocked",
  challenge: "Cap now asks for a code from",
  allow: "Marked safe",
};

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let rows = $state([]);
let at = $state(0);
let total = $state(0);
let gone = $state(0);
let loaded = $state(false);
let failed = $state(null);
let busy = $state(false);
let note = $state("");
let noteEl = $state(null);
let rail = $state(null);
let pane = $state(null);
let height = $state(0);
let safeFor = $state("forever");
let history = $state([]);
let pending = new Set();
let seq = 0;

const current = $derived(rows[at] ?? null);
const left = $derived(Math.max(total - gone, rows.length));
const rangeLong = $derived(RANGES.find((r) => r.id === range)?.long);
const peaks = $derived(rows.map((r) => topScore(r.scores)));
const ringSpread = $derived.by(() => {
  const v = peaks.map((p) => p[1]).filter((x) => x != null);
  return v.length ? Math.max(...v) - Math.min(...v) : 0;
});
const showRing = $derived(ringSpread >= 10);
const showThreat = $derived(new Set(peaks.map((p) => p[0])).size > 1);
const showAgo = $derived(new Set(rows.map((r) => ago(r.last))).size > 1);

const fetchQueue = async (replace = false) => {
  const my = ++seq;
  const r = await api(
    "GET",
    `/keys/${sk}/review${qs({ range, limit: 20, skip: [...pending].join(",") })}`,
  );
  if (my !== seq) return;
  loaded = true;
  if (!r || r.error) {
    failed = r?.error ?? "Couldn't load the review queue";
    return;
  }
  failed = null;
  total = r.total;
  if (typeof r.threshold === "number") risky = r.threshold;
  gone = 0;
  const have = new Set(replace ? [] : rows.map((x) => x.account));
  const fresh = r.rows.filter(
    (x) => !have.has(x.account) && !pending.has(x.account),
  );
  rows = replace ? fresh : [...rows, ...fresh];
  if (replace) at = 0;
};

$effect(() => {
  range;
  untrack(() => {
    loaded = false;
    rows = [];
    fetchQueue(true);
  });
});

const select = async (i) => {
  if (!rows.length) return;
  at = Math.max(0, Math.min(i, rows.length - 1));
  note = "";
  if (rows.length - at < REFILL) fetchQueue();
  await tick();
  rail
    ?.querySelector(`[data-at="${at}"]`)
    ?.scrollIntoView({ block: "nearest" });
};

const nameOf = (row) => userName(row.label, row.account, row.name);

const decide = async (decision) => {
  const row = current;
  if (!row || busy) return;
  const index = at;
  const expires =
    decision === "allow" && safeFor !== "forever" ? Number(safeFor) : null;
  const body = { decision, note: note.trim() || undefined, expires };
  pending.add(row.account);
  history = [...history, { row, index }];
  rows = rows.filter((x) => x !== row);
  gone += 1;
  select(index);
  const r = await api("POST", `/keys/${sk}/review/${row.account}`, body);
  pending.delete(row.account);
  if (!r?.success) {
    history = history.filter((h) => h.row !== row);
    rows = rows.toSpliced(Math.min(index, rows.length), 0, row);
    gone -= 1;
    select(index);
    toast.error(r?.error || "Couldn't save that decision, try again", {
      id: "review",
    });
    return;
  }
  toast.success(`${DONE[decision]} ${nameOf(row)}`, {
    id: "review",
    action: { label: "Undo", run: undo },
  });
};

const undo = async () => {
  const last = history.at(-1);
  if (!last || busy) return;
  busy = true;
  const r = await api("POST", `/keys/${sk}/review/${last.row.account}/undo`);
  busy = false;
  if (!r?.success) {
    toast.error(r?.error || "Couldn't undo that, try again", { id: "review" });
    return;
  }
  history = history.slice(0, -1);
  const rest = rows.filter((x) => x.account !== last.row.account);
  const index = Math.min(last.index, rest.length);
  rows = rest.toSpliced(index, 0, last.row);
  gone -= 1;
  select(index);
  toast.success(`Put ${nameOf(last.row)} back in the queue`, { id: "review" });
};

onMount(() => {
  let chordAt = 0;
  const keys = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (e.repeat && "bcsu".includes(e.key.toLowerCase())) return;
    if (performance.now() - chordAt < 1200) {
      chordAt = 0;
      return;
    }
    if (e.key === "Escape" && e.target === noteEl) {
      noteEl.blur();
      return;
    }
    if (
      e.target.closest?.(
        "input, textarea, select, [contenteditable]:not([contenteditable=false])",
      ) ||
      document.querySelector(
        "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open]",
      )
    )
      return;
    if (e.key.toLowerCase() === "g" && !e.shiftKey) {
      chordAt = performance.now();
      return;
    }
    const run = {
      b: () => decide("block"),
      c: () => decide("challenge"),
      s: () => decide("allow"),
      j: () => select(at + 1),
      arrowdown: () => select(at + 1),
      k: () => select(at - 1),
      arrowup: () => select(at - 1),
      n: () => noteEl?.focus(),
      o: () => {
        if (current) go(`/keys/${sk}/users/${current.account}`);
      },
      u: undo,
    }[e.key.toLowerCase()];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  window.addEventListener("keydown", keys, { capture: true });
  return () => window.removeEventListener("keydown", keys, { capture: true });
});

$effect(() => {
  const main = document.getElementById("main");
  if (!main || !pane) return;
  const fit = () => {
    height = Math.max(
      360,
      main.getBoundingClientRect().bottom - pane.getBoundingClientRect().top,
    );
  };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(main);
  return () => ro.disconnect();
});

const why = (row) => {
  if (row.outcomes.block) return `${compact(row.outcomes.block)} denied`;
  if (row.failed) return `${compact(row.failed)} failed`;
  if (row.outcomes.challenge)
    return `${compact(row.outcomes.challenge)} asked for a code`;
  return `${compact(row.events)} ${row.events === 1 ? "event" : "events"}`;
};
</script>

<PageHeader title="Review" back={{ href: pageHref(`/keys/${sk}/users`), label: "All users" }}>
  {#snippet actions()}
    {#if loaded && rows.length}
      <div class="flex items-center min-[56rem]:hidden" role="group" aria-label="Review queue position">
        <Button size="sm" variant="ghost" icon aria-label="Previous account" disabled={at <= 0} onclick={() => select(at - 1)}><Icon name="left" size={14} /></Button>
        <span class="px-1 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums" role="status">{compact(at + 1)} of {compact(left)}</span>
        <Button size="sm" variant="ghost" icon aria-label="Next account" disabled={at >= rows.length - 1} onclick={() => select(at + 1)}><Icon name="right" size={14} /></Button>
      </div>
    {/if}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
  {/snippet}
</PageHeader>

{#snippet key(k, onRed = false)}
  <kbd aria-hidden="true" class="ms-1.5 rounded-[4px] max-xl:hidden border px-1 text-[11px] leading-4 font-normal {onRed ? 'border-white/35 text-white/80' : 'border-border text-muted-foreground'}">{k}</kbd>
{/snippet}

<div bind:this={pane} class="flex min-h-0 min-w-0 border-t border-border" style:height={height ? `${height}px` : undefined}>
  <nav aria-label="Review queue" class="hidden w-64 shrink-0 flex-col border-e border-border min-[56rem]:flex xl:w-80">
    <div class="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border px-4 text-[13px]">
      <span class="font-medium">Queue</span>
      {#if loaded && !failed}
        <span class="text-muted-foreground tabular-nums" role="status">{compact(left)} left</span>
      {/if}
    </div>
    <ul bind:this={rail} class="flex min-h-0 flex-1 flex-col overflow-y-auto py-1">
      {#if !loaded}
        {#each Array(8) as _, i (i)}<li class="px-4 py-1.5"><span class="block h-10 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></span></li>{/each}
      {/if}
      {#each rows as r, i (r.account)}
        {@const [peakLabel, peakValue] = peaks[i] ?? ["", null]}
        <li>
          <button type="button" data-at={i} aria-current={i === at ? "true" : undefined} class="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-start outline-none focus-visible:bg-nav-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset {i === at ? 'bg-foreground/[0.07]' : '[@media(hover:hover)]:hover:bg-nav-hover'}" onclick={() => select(i)}>
            <Avatar text={r.label} account={r.account} src={r.avatar} />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-[13px] {i === at ? 'font-medium' : ''}" title={nameOf(r)}>{nameOf(r)}</span>
              <span class="truncate text-xs text-muted-foreground tabular-nums">{showThreat && peakLabel ? `${peakLabel}, ` : ""}{why(r)}{showAgo ? `, ${ago(r.last)}` : ""}</span>
            </span>
            {#if showRing}<ScoreRing value={peakValue} label={peakLabel} size="sm" />{/if}
          </button>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="flex min-w-0 flex-1 flex-col">
    {#if failed && !rows.length}
      <div class="grid flex-1 place-items-center px-4">
        <Empty art="offline" title="Couldn't load the review queue">
          {failed}
          {#snippet action()}<Button size="sm" onclick={() => fetchQueue(true)}>Try again</Button>{/snippet}
        </Empty>
      </div>
    {:else if !loaded}
      <div class="@container mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-5 md:px-6" aria-busy="true">
        <span class="block h-12 w-72 max-w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none"></span>
        <span class="block h-16 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></span>
        <div class="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
          <span class="block h-72 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></span>
          <span class="block h-72 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></span>
        </div>
      </div>
    {:else if !current}
      <div class="grid flex-1 place-items-center px-4">
        <Empty art="inbox" title="Nothing to review">
          Accounts land here when a takeover or abuse score reaches {risky} or Cap asks for a code.
          {#snippet action()}
            <div class="flex flex-wrap justify-center gap-2">
              {#if history.length}<Button size="sm" variant="ghost" disabled={busy} onclick={undo}>Undo last decision</Button>{/if}
              <Button size="sm" href={pageHref(`/keys/${sk}/users`)}>Show all users</Button>
            </div>
          {/snippet}
        </Empty>
      </div>
    {:else}
      {@const row = current}
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="@container mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-4 px-4 py-5 md:px-6">
          <EntityHeader title={nameOf(row)} id={row.account} idLabel="Account hash" subtitle={row.label && row.label !== nameOf(row) ? row.label : ""} href={pageHref(`/keys/${sk}/users/${row.account}`)} avatar={row.label ?? null} avatarSrc={row.avatar} scores={row.scores}>
            {#snippet meta()}
              {#if row.block}<span class="text-[13px] text-warning-ink">{ACTION_TEXT[row.block.action] ?? "Blocked"} on this key already</span>{/if}
            {/snippet}
          </EntityHeader>

          <StatStrip items={[
            { label: "Events", value: row.events },
            { label: "Failed", value: row.failed, tone: "text-destructive" },
            { label: "Asked for a code", value: row.outcomes.challenge, tone: "text-warning-ink" },
            { label: "Denied", value: row.outcomes.block, tone: "text-destructive" },
            { label: "Last seen", value: ago(row.last), title: new Date(row.last).toLocaleString() },
          ]} />

          <div class="grid items-start gap-4 {row.counts.devices || row.counts.ips ? '@3xl:grid-cols-[minmax(0,1fr)_20rem]' : ''}">
            <div class="flex min-w-0 flex-col gap-4">
              <Section title="Why it's in review" class="@container">
                <div class="grid min-w-0 gap-x-8 gap-y-4 @xl:grid-cols-2">
                  <div class="flex min-w-0 flex-col gap-1">
                    <h3 class="text-xs text-muted-foreground">Signals<span class="ms-1.5 tabular-nums">{row.signals.length}</span></h3>
                    {#if row.signals.length}
                      <p class="text-sm/6 text-pretty">
                        {#each row.signals as sig, i (sig)}<a href={pageHref(`/keys/${sk}/signals/${sig.replace(/^account:/, '')}`)} class="rounded-sm underline decoration-border underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground">{signalName(sig.startsWith("account:") ? sig : `signal:${sig}`)}</a>{#if i < row.signals.length - 1}<span class="text-muted-foreground">,</span>{" "}{/if}{/each}
                      </p>
                    {:else}
                      <p class="text-sm text-muted-foreground">None in {rangeLong}</p>
                    {/if}
                  </div>
                  {#if row.rules.length}
                  <div class="flex min-w-0 flex-col gap-1">
                    <h3 class="text-xs text-muted-foreground">Rules<span class="ms-1.5 tabular-nums">{row.rules.length}</span></h3>
                    <EntityList size={row.rules.length}>
                      {#each row.rules as r (r.id)}
                        <EntityRow primary={r.name} title={r.name} secondary={RULE_ACTIONS[r.action] ?? "Removed"} unit="events" count={r.n} />
                      {/each}
                    </EntityList>
                  </div>
                  {/if}
                </div>
              </Section>
            </div>

            {#if row.counts.devices || row.counts.ips}
            <aside class="grid min-w-0 gap-4 {row.counts.devices && row.counts.ips ? '@xl:grid-cols-2' : ''} @3xl:grid-cols-1" aria-label="Where it came from">
              {#if row.counts.devices}
              <Section title="Devices" count={row.counts.devices}>
                {#snippet aside()}
                  {#if row.counts.devices > row.devices.length}<a href={pageHref(`/keys/${sk}/users/${row.account}`)} class="rounded-sm text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">Show all {row.counts.devices}</a>{/if}
                {/snippet}
                <EntityList size={row.devices.length} empty="None in {rangeLong}">
                  {#each row.devices as d (d.fp)}
                    <EntityRow href={pageHref(`/keys/${sk}/devices/${d.fp}`)} primary={pawName(d.fp)} secondary={ago(d.last)} title="Pawprint {d.fp}, {deviceName(d)}" unit="events" count={d.n}>
                      {#snippet lead()}<DeviceIcon device={d} />{/snippet}
                    </EntityRow>
                  {/each}
                </EntityList>
              </Section>
              {/if}
              {#if row.counts.ips}
              <Section title="IPs" count={row.counts.ips}>
                {#snippet aside()}
                  {#if row.counts.ips > row.ips.length}<a href={pageHref(`/keys/${sk}/users/${row.account}`)} class="rounded-sm text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">Show all {row.counts.ips}</a>{/if}
                {/snippet}
                <EntityList size={row.ips.length} empty="None in {rangeLong}">
                  {#each row.ips as i (i.ip)}
                    <EntityRow href={pageHref(`/keys/${sk}/ips/${encodeURIComponent(i.ip)}`)} primary={i.ip} secondary={[i.org, countryName(i.country)].filter(Boolean).join(", ")} unit="events" count={i.n}>
                      {#snippet lead()}
                        {#if flagUrl(i.country)}<img src={flagUrl(i.country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
                      {/snippet}
                    </EntityRow>
                  {/each}
                </EntityList>
              </Section>
              {/if}
            </aside>
            {/if}
          </div>

          <Section title="Recent events">
            <EventTable events={row.recent} />
          </Section>
        </div>
      </div>

      <div class="shrink-0 border-t border-border">
        <div class="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-3 md:px-6">
          <div class="flex items-center gap-2">
            <Input bind:ref={noteEl} class="h-8 min-w-0 flex-1 text-sm" maxlength={200} placeholder="Add a note (optional)" aria-label="Note" bind:value={note} autocomplete="off" />
            <Button size="sm" variant="ghost" class="shrink-0" disabled={busy || !history.length} onclick={undo}>Undo last decision{@render key("U")}</Button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="danger" class="ps-2" loading={busy} onclick={() => decide("block")}><Icon name="ban" size={14} />Block{@render key("B", true)}</Button>
            <Button size="sm" class="ps-2" disabled={busy} onclick={() => decide("challenge")}><Icon name="shield" size={14} />Ask for a code{@render key("C")}</Button>
            <Button size="sm" class="ps-2" disabled={busy} onclick={() => decide("allow")}><Icon name="check" size={14} />Mark safe{@render key("S")}</Button>
            <Menu align="start" side="top" width="w-48">
              {#snippet trigger(props)}
                <Button {...props} size="sm" variant="ghost" class="pe-2" aria-label="How long to mark accounts safe">{safeFor === "forever" ? "Safe until undone" : `Safe for ${DURATIONS.find(([id]) => id === safeFor)?.[1]}`}<Icon name="selector" size={14} class="text-muted-foreground" /></Button>
              {/snippet}
              <MenuLabel>Mark safe for</MenuLabel>
              {#each DURATIONS as [id, text] (id)}
                <MenuItem icon={safeFor === id ? "check" : undefined} inset={safeFor !== id} onselect={() => (safeFor = id)}>{id === "forever" ? "Until undone" : text}</MenuItem>
              {/each}
            </Menu>
            <Button size="sm" variant="ghost" class="sm:hidden" disabled={at >= rows.length - 1} onclick={() => select(at + 1)}>Skip</Button>
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>
