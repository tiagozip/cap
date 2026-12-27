<script module>
import { nf } from "../../lib/locale.js";
import { entityHover } from "../accounts/entity/hover.svelte.js";

let live = null;
export const refresh = () => live?.reset();
</script>

<script>
import { onDestroy, tick, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import {
  Button,
  Checkbox,
  Empty,
  Icon,
  Menu,
  MenuItem,
  MenuLabel,
  More,
  Segmented,
  Tag,
  toast,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { keyHref } from "../../lib/state.svelte.js";
import { liftToasts } from "../../components/ui/toast.svelte.js";
import { DURATIONS } from "../accounts/blocking.svelte.js";
import { BROWSER_LOGOS, LOGOS } from "../accounts/logos.js";
import NetworkLogo from "../events/NetworkLogo.svelte";
import { guiseName } from "./bots.js";
import {
  firstKind,
  forget,
  peek,
  read,
  scopeOf,
  sourcesPath,
  warm,
} from "./sources.js";

let {
  bot,
  siteKey,
  range,
  custom,
  window: span,
} = $props();

const KINDS = [
  ["network", "Networks"],
  ["ip", "IPs"],
  ["country", "Countries"],
];
const NOUNS = {
  ip: ["IP", "IPs"],
  network: ["network", "networks"],
  country: ["country", "countries"],
};
const FILTERS = { ip: "ip", network: "asn", country: "country" };
const BLOCK_CAP = 10_000;
let by = $state(untrack(() => firstKind(bot)));
let view = $state(untrack(() => by));
let passed = $state(false);
let data = $state.raw(null);
let error = $state(null);
let loading = $state(false);
let busy = $state(false);
let everything = $state(false);
let root = $state(null);
const picked = new SvelteSet();
let last = null;
let ranged = false;
let seq = 0;

const base = $derived(`/keys/${siteKey}/bots/${bot.id}`);
const scope = $derived(scopeOf({ by, range, custom, passed }));
const path = $derived(sourcesPath(base, scope));
const pending = $derived(data?.path !== path);
const kind = $derived(data?.by ?? by);
const rows = $derived(data?.rows ?? []);
const open = $derived(rows.filter((r) => !r.blocked));
const reach = $derived(
  data ? Math.min(data.total - (rows.length - open.length), BLOCK_CAP) : 0,
);
const count = $derived(everything ? reach : picked.size);
const vague = $derived(
  !!data && data.total > rows.length && reach < BLOCK_CAP,
);
const amount = (n) => `${nf.format(n)} ${NOUNS[kind][n === 1 ? 0 : 1]}`;

const show = (res, more = []) => {
  const have = new Set(more.map((r) => r.value));
  error = null;
  data = {
    ...res,
    path,
    by,
    passed,
    span,
    rows: [...more, ...res.rows.filter((r) => !have.has(r.value))],
  };
};

const load = async (page = 1) => {
  const id = ++seq;
  loading = true;
  const res = await read(sourcesPath(base, scope, page));
  if (id !== seq) return;
  loading = false;
  if (page === 1 && !pending && (picked.size || everything || busy)) return;
  if (Array.isArray(res?.rows)) return show(res, page > 1 ? rows : []);
  if (page > 1) toast.error(res?.error || "Couldn't load more, try again");
  else if (pending) error = res?.error || "The server didn't answer";
};

const clear = () => {
  picked.clear();
  everything = false;
  last = null;
};

const reset = () => {
  clear();
  const known = peek(path);
  if (known) show(known);
  load();
};

const warmOthers = () => {
  for (const [id] of KINDS)
    warm(sourcesPath(base, scopeOf({ by: id, range, custom, passed })));
  if (bot.passed && bot.passed < bot.n)
    warm(sourcesPath(base, scopeOf({ by, range, custom, passed: !passed })));
};
const warmNext = () => {
  if (!pending && rows.length < data.total)
    warm(sourcesPath(base, scope, data.page + 1));
};

$effect.pre(() => {
  path;
  untrack(reset);
});

const pick = (row, on) => {
  const from = open.findIndex((r) => r.value === last);
  const to = open.indexOf(row);
  const span =
    ranged && from >= 0
      ? open.slice(Math.min(from, to), Math.max(from, to) + 1)
      : [row];
  if (everything) {
    everything = false;
    for (const r of open) picked.add(r.value);
  }
  for (const { value } of span)
    if (on) picked.add(value);
    else picked.delete(value);
  last = row.value;
};
const pickAll = (on) => {
  clear();
  if (on) for (const { value } of open) picked.add(value);
};

const mark = (of, values, blocked) => {
  forget();
  if (pending) return reset();
  seq++;
  loading = false;
  if (of !== kind) return;
  const set = new Set(values);
  data = {
    ...data,
    rows: data.rows.map((r) => (set.has(r.value) ? { ...r, blocked } : r)),
  };
  if (blocked) for (const value of set) picked.delete(value);
};
const self = { mark, reset };
live = self;
onDestroy(() => {
  if (live === self) live = null;
});

const undoBlock = async (target, of, changed) => {
  const values = changed.filter((c) => !c.previous).map((c) => c.value);
  const restore = changed.filter((c) => c.previous);
  const res = await api("POST", target, {
    by: of,
    action: "unblock",
    ...(values.length && { values }),
    ...(restore.length && { restore }),
  });
  if (!res?.success)
    return toast.error(res?.error || "Couldn't undo that, try again");
  forget();
  live?.mark(
    of,
    changed.filter((c) => c.previous?.action !== "block").map((c) => c.value),
    false,
  );
  toast.success("Block undone");
};

const block = async (expires) => {
  if (busy || pending || !count) return;
  busy = true;
  const of = by;
  const asked = scope;
  const target = `${base}/blocks`;
  const values = everything ? null : [...picked];
  const res = await api("POST", target, {
    ...asked,
    action: "block",
    expires: expires === "forever" ? null : Number(expires),
    ...(values && { values }),
  });
  busy = false;
  if (!res?.success)
    return toast.error(res?.error || "Couldn't block that, try again");
  forget();
  const skipped = new Set(res.skipped);
  const same = live === self && asked === scope;
  if (same) clear();
  if (values || same)
    live?.mark(
      of,
      (values ?? rows.map((r) => r.value)).filter((v) => !skipped.has(v)),
      true,
    );
  else live?.reset();
  const [one, many] = NOUNS[of];
  toast.success(
    `Blocked ${nf.format(res.applied)} ${res.applied === 1 ? one : many}`,
    res.changed.length
      ? {
          action: {
            label: "Undo",
            run: () => undoBlock(target, of, res.changed),
          },
        }
      : {},
  );
  await tick();
  if (document.activeElement === document.body)
    root?.focus({ preventScroll: true });
};

const leave = (e) => {
  if (
    e.key !== "Escape" ||
    e.defaultPrevented ||
    !count ||
    busy ||
    document.querySelector(
      "[role=menu][data-state=open], [role=listbox], [data-slot=popover-content]",
    ) ||
    [...document.querySelectorAll("[role=dialog][data-state=open]")].some(
      (d) => !d.contains(root),
    )
  )
    return;
  e.preventDefault();
  e.stopPropagation();
  clear();
};

const label = (r) =>
  kind === "country"
    ? countryName(r.value)
    : kind === "network"
      ? r.org || `AS${r.value}`
      : r.value;
const href = (r) =>
  keyHref("events", [
    `bot:${bot.id}`,
    `${FILTERS[kind]}:${r.value}`,
    ...(data.passed ? ["outcome:flagged"] : []),
    data.span,
  ]);
</script>

<svelte:window onkeydowncapture={leave} />

<section bind:this={root} tabindex="-1" class="flex flex-1 flex-col gap-2 outline-none" aria-label="Sources">
  <div class="flex flex-wrap items-center justify-between gap-2" role="presentation" onpointerover={warmOthers} onfocusin={warmOthers}>
    <Segmented label="Group by" size="sm" bind:value={() => view, (v) => { view = v; if (v === "browser") clear(); else by = v; }} options={[...KINDS, ["browser", "Browsers"]]} />
    {#if view !== "browser" && bot.passed && bot.passed < bot.n}
      <Segmented label="Attempts" size="sm" bind:value={() => (passed ? "flagged" : "all"), (v) => (passed = v === "flagged")} options={[["all", "All"], ["flagged", "Let in"]]} />
    {/if}
  </div>

  {#if view === "browser"}
    <div>
      <div class="flex h-9 items-center justify-between border-b border-border text-xs text-muted-foreground"><span>Claims to be</span><span>Attempts</span></div>
      <ul class="flex flex-col divide-y divide-border">
        {#each bot.guises as g (`${g.browser}|${g.os}`)}
          {@const logo = LOGOS[BROWSER_LOGOS[g.browser === "HeadlessChrome" ? "Chrome" : g.browser]]}
          <li class="flex h-10 min-w-0 items-center gap-3 text-sm">
            <span class="flex w-4.5 shrink-0 justify-center text-muted-foreground" aria-hidden="true">{#if logo}<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d={logo} /></svg>{:else}<Icon name="globe" size={15} />{/if}</span>
            <span class="min-w-0 flex-1 truncate">{guiseName(g)}</span>
            <span class="tabular-nums">{nf.format(g.n)}</span>
          </li>
        {/each}
      </ul>
    </div>
  {:else if error}
    <Empty art="offline" title="Couldn't load the list">
      {error}
      {#snippet action()}<Button size="sm" aria-busy={loading} onclick={() => load()}>Try again</Button>{/snippet}
    </Empty>
  {:else if data && !rows.length}
    <Empty title="None in this period" />
  {:else}
    <div inert={!!data && pending} aria-busy={pending}>
      <div class="flex h-9 items-center gap-3 border-b border-border text-xs text-muted-foreground">
        <Checkbox label="Select everything shown" disabled={busy || !open.length} checked={!!open.length && (everything || picked.size === open.length)} indeterminate={!everything && picked.size > 0 && picked.size < open.length} onchange={pickAll} />
        <span class="flex-1 tabular-nums" role="status">{data ? amount(data.total) : ""}</span>
        <span>Attempts</span>
      </div>
      <More more={!!data && rows.length < data.total} roll={false} busy={loading} onpointerenter={warmNext} onfocus={warmNext} onmore={() => load(data.page + 1)}>
      <ul class="flex flex-col divide-y divide-border">
        {#each rows as r (r.value)}
          <li class="flex h-10 min-w-0 items-center gap-3 text-sm">
            <span role="presentation" class="grid shrink-0" onclickcapture={(e) => (ranged = e.shiftKey)} onkeydowncapture={(e) => (ranged = e.shiftKey)}>
              <Checkbox label="Select {label(r)}" disabled={busy || r.blocked} checked={!r.blocked && (everything || picked.has(r.value))} onchange={(on) => pick(r, on)} />
            </span>
            {#if kind === "network"}<NetworkLogo asn={r.value} />{:else if flagUrl(r.country)}<img src={flagUrl(r.country)} alt={kind === "ip" ? countryName(r.country) : ""} title={kind === "ip" ? countryName(r.country) : undefined} width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
            <a href={href(r)} class="min-w-0 truncate rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline {kind === 'ip' ? 'max-w-[60%] shrink-0 font-mono text-[13px]' : ''}" {@attach entityHover({ ip: "ip", network: "network" }[kind], r.value, { siteKey, known: { country: r.country, org: r.org } })}>{label(r)}</a>
            {#if kind === "ip"}<span class="min-w-0 truncate text-xs text-muted-foreground" title={r.org}>{r.org ?? ""}</span>{/if}
            <span class="ms-auto flex shrink-0 items-center gap-3 tabular-nums">{#if r.blocked}<Tag>Blocked</Tag>{/if}{nf.format(r.n)}</span>
          </li>
        {/each}
      </ul>
      </More>
    </div>
  {/if}

  {#if count}
    <div class="sticky -bottom-5 z-10 -mx-5 mt-auto -mb-5 flex flex-wrap items-center gap-2 border-t border-border bg-(--pane-bg) px-5 py-3 text-sm" data-selection role="region" aria-label="Selection" {@attach liftToasts}>
      <span class="font-medium tabular-nums" role="status">{everything && vague ? "Up to " : ""}{amount(count)} selected</span>
      {#if !everything && picked.size === open.length && reach > picked.size}
        <Button size="sm" variant="ghost" disabled={busy} onclick={() => (everything = true)}>Select {vague ? "up to" : "all"} {nf.format(reach)}</Button>
      {/if}
      <span class="ms-auto flex items-center gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onclick={clear}>Clear</Button>
        <Menu align="end" side="top" width="w-40">
          {#snippet trigger(props)}
            <Button {...props} size="sm" variant="danger" class="pe-2" aria-busy={busy} disabled={busy}>Block<Icon name="down" size={14} /></Button>
          {/snippet}
          <MenuLabel>Block for</MenuLabel>
          {#each DURATIONS as [id, text] (id)}
            <MenuItem onselect={() => block(id)}>{text}</MenuItem>
          {/each}
        </Menu>
      </span>
    </div>
  {/if}
</section>
