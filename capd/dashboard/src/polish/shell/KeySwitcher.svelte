<script>
import { untrack } from "svelte";
import Icon from "../../components/Icon.svelte";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { accountsOn, isAccountTab } from "../../views/keyTabs.js";
import { activity, refreshActivity } from "./activity.svelte.js";
import SwitchTrigger from "./SwitchTrigger.svelte";

let {
  projects,
  project,
  current: picked,
  open = $bindable(false),
  hint = false,
  tab,
  onpick,
  oncreate,
} = $props();

const keys = $derived(
  projects.flatMap((p) =>
    p.keys.map((k) => ({ ...k, projectId: p.id, projectName: p.name })),
  ),
);
const own = $derived(keys.filter((k) => k.projectId === project?.id));
const current = $derived(keys.find((k) => k.siteKey === picked?.siteKey));

const tabFor = (k) => {
  if (!tab || (tab === "gate" && !k.gate)) return "activity";
  return isAccountTab(tab) && !accountsOn(k.siteKey) ? "activity" : tab;
};

const switchTo = (k) => {
  const from = new URLSearchParams(app.route.query ?? "");
  const kept = ["range", "from", "to", "section"]
    .filter((name) => from.has(name))
    .map((name) => [name, from.get(name)]);
  onpick({
    view: "key",
    siteKey: k.siteKey,
    tab: tabFor(k),
    query: new URLSearchParams(kept).toString(),
  });
};

const step = (e) => {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (
    !by ||
    !tab ||
    !e.altKey ||
    e.shiftKey ||
    e.metaKey ||
    e.ctrlKey ||
    e.defaultPrevented ||
    e.target.closest?.(
      "input, textarea, select, [contenteditable]:not([contenteditable=false])",
    ) ||
    document.querySelector(
      "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open], [role=listbox]:not([hidden])",
    )
  )
    return;
  const at = own.findIndex((k) => k.siteKey === picked?.siteKey);
  const next = own[(at + by + own.length) % own.length];
  if (!next || next.siteKey === picked?.siteKey) return;
  e.preventDefault();
  switchTo(next);
};

$effect(() => {
  untrack(refreshActivity);
  if (!open) return;
  const timer = setInterval(refreshActivity, 10_000);
  return () => clearInterval(timer);
});

const uid = $props.id();
let query = $state("");
let active = $state(0);
let list = $state();
let pointed = $state(false);
let order = $state.raw([]);

const needle = $derived(query.trim().toLowerCase());
const hits = (name) => {
  const lower = name.toLowerCase();
  const at = lower.indexOf(needle);
  if (at >= 0)
    return { rank: at === 0 ? 0 : 1, at: [...needle].map((_, i) => at + i) };
  const at2 = [];
  let from = 0;
  for (const c of needle) {
    if (c === " ") continue;
    const i = lower.indexOf(c, from);
    if (i < 0) return null;
    at2.push(i);
    from = i + 1;
  }
  return { rank: 3, at: at2 };
};

const statusOf = (k) => activity.sites[k.siteKey]?.status ?? null;

const arrange = () =>
  own.toSorted((a, b) => !statusOf(a) - !statusOf(b)).map((k) => k.siteKey);
const away = (k) => k.projectId !== project?.id;

const rows = $derived.by(() => {
  if (!needle)
    return order
      .map((id) => ({ k: keys.find((k) => k.siteKey === id), at: [] }))
      .filter((r) => r.k);
  return keys
    .map((k, i) => {
      const hit =
        hits(k.name) ??
        (k.siteKey.toLowerCase().startsWith(needle) ||
        k.projectName.toLowerCase().includes(needle)
          ? { rank: 2, at: [] }
          : null);
      return hit && { k, i, ...hit };
    })
    .filter(Boolean)
    .sort((x, y) => x.rank - y.rank || away(x.k) - away(y.k) || x.i - y.i);
});
const shown = $derived(rows.map((r) => r.k));
const label = (k) =>
  keys.some(
    (o) => o !== k && o.name === k.name && o.projectName === k.projectName,
  )
    ? `${k.name} / ${k.siteKey}`
    : k.name;

const segments = (name, at) => {
  const marks = new Set(at);
  const out = [];
  for (const [i, c] of [...name].entries()) {
    const on = marks.has(i);
    if (out.length && out.at(-1).on === on) out.at(-1).text += c;
    else out.push({ on, text: c });
  }
  return out;
};

const reason = ({ kind, hours, usual }) => {
  if (kind === "down") return `Usually about ${compact(usual)} solves a day`;
  if (hours >= 48) return `No solves for ${Math.floor(hours / 24)} days`;
  return `No solves for ${hours} ${hours === 1 ? "hour" : "hours"}`;
};

$effect(() => {
  if (!open) return;
  untrack(() => {
    query = "";
    pointed = false;
    order = arrange();
    active = Math.max(0, order.indexOf(current?.siteKey));
  });
});

const loaded = $derived(Object.keys(activity.sites).length > 0);

$effect(() => {
  if (!open || !loaded) return;
  untrack(() => {
    const at = order[active];
    order = arrange();
    if (!needle) active = Math.max(0, order.indexOf(at));
  });
});

$effect(() => {
  if (needle) active = 0;
});

const rowAt = (i) => list?.querySelector(`#${CSS.escape(`${uid}-${i}`)}`);

$effect(() => {
  needle;
  const row = rowAt(active);
  if (!row || untrack(() => pointed)) return;
  if (active === 0) list.scrollTop = 0;
  else row.scrollIntoView({ block: "nearest" });
});

const href = (k) => pageHref(`/keys/${k.siteKey}/${tabFor(k)}`);

const pick = (k) => {
  if (!k) return;
  open = false;
  if (k.siteKey !== current?.siteKey) switchTo(k);
};

const keydown = (e) => {
  pointed = false;
  const n = shown.length;
  const step =
    {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: 5,
      PageUp: -5,
    }[e.key] ??
    (e.ctrlKey && e.key === "n" ? 1 : e.ctrlKey && e.key === "p" ? -1 : 0);
  if (step && n) {
    e.preventDefault();
    active =
      Math.abs(step) > 1
        ? Math.min(n - 1, Math.max(0, active + step))
        : (active + step + n) % n;
    return;
  }
  if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    if ((e.metaKey || e.ctrlKey) && shown[active]) {
      window.open(href(shown[active]), "_blank", "noopener");
      return;
    }
    pick(shown[active]);
  }
};
</script>

<svelte:window onkeydown={step} />

<Popover bind:open>
  <PopoverTrigger>
    {#snippet child({ props })}
      <SwitchTrigger {...props} name={current?.name} {hint} />
    {/snippet}
  </PopoverTrigger>
  <PopoverContent
    align="start"
    sideOffset={6}
    collisionPadding={8}
    arrow={false}
    onOpenAutoFocus={(e) => matchMedia("(pointer: coarse)").matches && e.preventDefault()}
    class="ks z-[95] w-72 max-md:w-(--bits-popover-anchor-width) gap-0 rounded-xl p-0"
  >
    <label class="ks-search" class:sr-only={keys.length < 6 && !query}>
      <Icon name="search" size={16} class="shrink-0 text-faint-foreground" />
      <span class="sr-only">Find a key</span>
      <input
        bind:value={query}
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls="{uid}-list"
        aria-autocomplete="list"
        aria-activedescendant={shown.length ? `${uid}-${active}` : undefined}
        autocomplete="off"
        spellcheck="false"
        placeholder="Find a key"
        onkeydown={keydown}
      />
    </label>

    <div
      bind:this={list}
      id="{uid}-list"
      role="listbox"
      aria-label="Site keys"
      class="scroll-slim scroll-end-1.5 overflow-y-auto overscroll-contain py-1.5 ps-1.5 ks-list"
    >
      {#each rows as { k, at }, i (k.siteKey)}
        {@const status = statusOf(k)}
        <a
          id="{uid}-{i}"
          href={href(k)}
          role="option"
          tabindex="-1"
          aria-selected={i === active}
          class="ks-row trail touch"
          data-active={i === active || undefined}
          onpointermove={() => {
            pointed = true;
            active = i;
          }}
          onclick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            pick(k);
          }}
        >
          <span class="ks-mark">
            {#if k.siteKey === current?.siteKey}<Icon name="check" size={16} /><span class="sr-only">Current key, </span>{/if}
          </span>
          <span class="min-w-0 flex-1 truncate" class:dim={at.length} title={label(k)}>{#each segments(label(k), at) as seg, j (j)}{#if seg.on}<mark>{seg.text}</mark>{:else}{seg.text}{/if}{/each}</span>
          {#if away(k) && k.projectName !== k.name}<span class="max-w-28 shrink-0 truncate text-xs text-muted-foreground">{k.projectName}</span>{/if}
          {#if k.secretOutdated}<span class="shrink-0 text-xs text-destructive">Secret outdated</span>{/if}
          {#if status}<span class="shrink-0 text-warning-ink" title={reason(status)}><Icon name="alert" size={14} /><span class="sr-only">, {reason(status)}, </span></span>{/if}
          <span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(k.solvesLast24h)} {k.solvesLast24h === 1 ? "solve" : "solves"} in 24h</span>
        </a>
      {:else}
        <p class="ks-empty" role="status">Nothing matches “{query.trim()}”</p>
      {/each}
    </div>

    <div class="ks-foot">
      {#if oncreate}
      <button
        type="button"
        class="ks-row ks-create trail touch"
        onclick={() => {
          open = false;
          oncreate();
        }}
      >
        <span class="ks-mark"><Icon name="plus" size={16} /></span>
        <span class="flex-1 text-start">Create site key</span>
      </button>
      {/if}
    </div>
  </PopoverContent>
</Popover>

<style>
  .ks-search {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding-inline: 14px 12px;
    border-bottom: 1px solid var(--border);
    cursor: text;
  }

  .ks-search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    background: transparent;
    font-size: 14px;
    outline: none;
  }

  .ks-search input::placeholder {
    color: var(--muted-foreground);
  }

  .ks-list {
    position: relative;
    max-height: min(420px, calc(var(--bits-popover-content-available-height) - 110px));
    scroll-padding-block: 6px;
  }

  .ks-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 30px;
    padding: 5px 10px;
    border-radius: var(--radius-md);
    font-size: 14px;
    cursor: pointer;
    user-select: none;
  }

  .ks-row[data-active] {
    background: var(--accent);
    color: var(--accent-foreground);
    transition-duration: 0.25s, 0s, 0s;
  }

  .ks-mark {
    display: grid;
    place-items: center;
    width: 16px;
    flex-shrink: 0;
    color: var(--muted-foreground);
  }

  mark {
    background: none;
    color: inherit;
  }

  .dim {
    color: var(--muted-foreground);
  }

  .dim mark {
    color: var(--foreground);
    font-weight: 500;
  }

  .ks-empty {
    padding: 18px 10px;
    text-align: center;
    font-size: 14px;
    color: var(--muted-foreground);
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }

  .ks-foot {
    padding: 6px;
    border-top: 1px solid var(--border);
  }

  .ks-create {
    outline: none;
  }

  .ks-create:focus-visible {
    background: var(--accent);
    color: var(--accent-foreground);
  }

  @media (pointer: coarse) {
    .ks-row {
      min-height: 44px;
    }
  }

  @media (hover: hover) {
    .ks-create:hover {
      background: var(--accent);
      color: var(--accent-foreground);
    }
  }
</style>
