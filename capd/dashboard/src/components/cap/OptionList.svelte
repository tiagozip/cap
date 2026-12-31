<script module>
const entry = (o) => (Array.isArray(o) ? { value: o[0], label: o[1] } : o);

export const toOptions = (options) => options.map(entry);
export const same = (a, b) => String(a ?? "") === String(b ?? "");

const rankOf = ({ label, hint }, needle) => {
  const name = String(label).toLowerCase();
  if (name.startsWith(needle)) return 0;
  if (name.includes(` ${needle}`)) return 1;
  if (name.includes(needle)) return 2;
  return String(hint ?? "")
    .toLowerCase()
    .includes(needle)
    ? 3
    : -1;
};
</script>

<script>
import { untrack } from "svelte";
import Icon from "../Icon.svelte";
import { checkRow } from "../ui/dropdown-menu/sizes.js";

let {
  id,
  options,
  value,
  query = "",
  label,
  eager = true,
  onpick,
  onkeydown,
  ref = $bindable(null),
  active = $bindable(-1),
  count = $bindable(0),
} = $props();

const PAUSE = 700;
const STEPS = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 };

let list = $state();
const needle = $derived(query.trim().toLowerCase());
const shown = $derived(
  needle
    ? options
        .map((o) => ({ ...o, rank: rankOf(o, needle) }))
        .filter((o) => o.rank >= 0)
    : options,
);

$effect(() => {
  count = shown.length;
});

const reveal = (i) => {
  if (i === 0) list?.scrollTo({ top: 0 });
  else
    list
      ?.querySelector(`[data-index="${i}"]`)
      ?.scrollIntoView({ block: "nearest" });
};

$effect(() => {
  needle;
  if (!list) return;
  untrack(() => {
    const best = needle
      ? shown.reduce((at, o, i) => (o.rank < shown[at].rank ? i : at), 0)
      : Math.max(
          0,
          shown.findIndex((o) => same(o.value, value)),
        );
    active = eager && shown.length ? best : -1;
    reveal(active);
  });
});

const go = (to) => {
  active = to;
  reveal(to);
};

let said = "";
let saidAt = 0;

export const jump = (key) => {
  const now = Date.now();
  said = now - saidAt < PAUSE ? said + key.toLowerCase() : key.toLowerCase();
  saidAt = now;
  const again = [...said].every((c) => c === said[0]);
  const find = again ? said[0] : said;
  const from = active + (again ? 1 : 0);
  const order = shown.map((_, i) => (i + Math.max(0, from)) % shown.length);
  const hit = order.find((i) =>
    String(shown[i].label).toLowerCase().startsWith(find),
  );
  if (hit !== undefined) go(hit);
};

export const keydown = (e) => {
  const last = shown.length - 1;
  if (e.isComposing || last < 0) return;
  const step =
    STEPS[e.key] ?? (e.ctrlKey ? { n: 1, p: -1 }[e.key] : undefined);
  if (step) {
    e.preventDefault();
    const to = active + step;
    if (Math.abs(step) > 1) go(Math.min(last, Math.max(0, to)));
    else go(to > last ? 0 : to < 0 ? last : to);
    return;
  }
  if (!needle && (e.key === "Home" || e.key === "End")) {
    e.preventDefault();
    go(e.key === "Home" ? 0 : last);
    return;
  }
  if ((e.key === "Enter" || (e.key === " " && !needle)) && shown[active]) {
    e.preventDefault();
    e.stopPropagation();
    onpick(shown[active]);
  }
};
</script>

<div bind:this={() => list, (el) => { list = el; ref = el; }} {id} role="listbox" tabindex="-1" aria-label={label} aria-activedescendant={onkeydown && active >= 0 ? `${id}-${active}` : undefined} {onkeydown} class="outline-none min-h-0 flex-1 scroll-slim overflow-y-auto overscroll-contain p-1.5 scroll-py-1.5">
  {#each shown as o, i (o.value)}
    {#if o.group && o.group !== shown[i - 1]?.group}
      <span class="block px-2.5 pb-1 text-xs font-medium text-muted-foreground {i ? 'pt-2.5' : 'pt-1'}">{o.group}</span>
    {/if}
    {@const picked = value !== undefined && same(o.value, value)}
    <div
      id="{id}-{i}"
      data-index={i}
      role="option"
      tabindex="-1"
      aria-selected={picked}
      data-highlighted={i === active ? "" : undefined}
      class="{checkRow} {value === undefined ? 'pe-2.5' : ''}"
      onpointermove={(e) => {
        if (e.movementX || e.movementY) active = i;
      }}
      onpointerdown={(e) => e.preventDefault()}
      onclick={() => onpick(o)}
    >
      {#if o.icon}<Icon name={o.icon} size={16} class="text-muted-foreground" />{/if}
      <span class="flex min-w-0 flex-1 flex-col" title={o.label}>
        <span class="truncate">{o.label}</span>
        {#if o.hint}<span class="truncate text-xs text-muted-foreground">{o.hint}</span>{/if}
      </span>
      {#if picked}<Icon name="check" size={16} class="absolute end-2.5" />{/if}
    </div>
  {:else}
    <p class="px-2.5 py-4 text-center text-sm text-pretty wrap-anywhere text-muted-foreground" role="status">Nothing matches "{query.trim()}"</p>
  {/each}
</div>
