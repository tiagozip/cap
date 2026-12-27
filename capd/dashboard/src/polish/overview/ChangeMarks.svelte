<script>
import { minuteFmt } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { pageHref } from "../../lib/state.svelte.js";
import { actorName, lowerFirst } from "../../views/history/history.js";

let { changes, view, bucket: raw, width, siteKey } = $props();

const bucket = $derived(view[0]?.end ? view[0].end - view[0].b : raw);

const DAY = 86_400_000;
const dayFmt = new Intl.DateTimeFormat(locale, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

let shown = $state(null);
let roving = $state(null);
let bar = $state();
let byTouch = $state(false);

const marks = $derived.by(() => {
  if (!view.length || !width) return [];
  const start = view[0].b;
  const groups = new Map();
  for (const c of changes) {
    const i = Math.floor((c.at - start) / bucket);
    if (i < 0 || i >= view.length) continue;
    if (!groups.has(i)) groups.set(i, []);
    groups.get(i).push(c);
  }
  const list = [...groups]
    .sort(([a], [b]) => a - b)
    .map(([i, entries]) => ({
      i,
      from: view[i].b,
      entries: entries.toSorted((a, b) => b.at - a.at),
      x: ((i + 0.5) / view.length) * width,
    }));
  return list.map((m, k) => ({
    ...m,
    left: Math.max(m.x - 14, k ? (m.x + list[k - 1].x) / 2 : 0),
    right: Math.min(
      m.x + 14,
      k < list.length - 1 ? (m.x + list[k + 1].x) / 2 : width,
    ),
  }));
});

const home = $derived(
  marks.some((m) => m.from === roving) ? roving : marks.at(-1)?.from,
);
const tip = $derived(marks.find((m) => m.from === shown));
const tipWidth = $derived(Math.min(280, width));

const sentence = (c) => `${actorName(c.actor)} ${lowerFirst(c.summary)}`;
const timeOf = (c) =>
  bucket >= DAY
    ? `${dayFmt.format(c.at)}, ${minuteFmt.format(c.at)}`
    : minuteFmt.format(c.at);
const countOf = (m) =>
  `${m.entries.length} ${m.entries.length === 1 ? "change" : "changes"}`;
const hrefOf = (m) =>
  pageHref(
    `/keys/${siteKey}/audit?from=${m.from}&to=${m.from + bucket}${m.entries.length === 1 ? `&entry=${encodeURIComponent(m.entries[0].id)}` : ""}`,
  );

const step = (e) => {
  if (e.key === "Escape" && shown != null) {
    e.preventDefault();
    e.stopPropagation();
    shown = null;
    return;
  }
  const at = marks.findIndex((m) => m.from === home);
  const next = {
    ArrowLeft: Math.max(0, at - 1),
    ArrowRight: Math.min(marks.length - 1, at + 1),
    Home: 0,
    End: marks.length - 1,
  }[e.key];
  if (next == null) return;
  e.preventDefault();
  e.currentTarget.querySelectorAll("a")[next]?.focus();
};
</script>

<svelte:window onpointerdown={(e) => {
  if (shown != null && !bar?.contains(e.target)) shown = null;
}} />

{#if marks.length}
  <div bind:this={bar} class="absolute inset-x-0 top-0 h-6" role="toolbar" tabindex="-1" aria-label="Changes to this key" onkeydown={step}>
    {#each marks as m (m.from)}
      <a
        href={hrefOf(m)}
        tabindex={m.from === home ? 0 : -1}
        aria-label="{countOf(m)}, {dayFmt.format(m.entries[0].at)}, {minuteFmt.format(m.entries[0].at)}: {m.entries.slice(0, 3).map(sentence).join('. ')}. Open in the audit log."
        class="group absolute inset-y-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style:left="{m.left}px"
        style:width="{m.right - m.left}px"
        onpointerdown={(e) => {
          byTouch = e.pointerType === "touch";
        }}
        onpointercancel={() => {
          byTouch = false;
        }}
        onpointerenter={(e) => {
          if (e.pointerType !== "touch") shown = m.from;
        }}
        onpointerleave={(e) => {
          if (e.pointerType !== "touch") shown = null;
        }}
        onfocus={() => {
          roving = m.from;
          if (!byTouch) shown = m.from;
        }}
        onblur={() => {
          shown = null;
        }}
        onclick={(e) => {
          const tapped = byTouch;
          byTouch = false;
          if (!tapped || shown === m.from) return;
          e.preventDefault();
          shown = m.from;
        }}
      >
        <span
          class="absolute top-0.5 h-[7px] w-0.5 rounded-full {shown === m.from ? 'bg-foreground' : 'bg-muted-foreground'}"
          style:left="{m.x - m.left - 1}px"
        ></span>
      </a>
    {/each}
    {#if tip}
      <div
        class="pointer-events-none absolute bottom-full z-20 mb-1.5 rounded-lg bg-popover p-2.5 text-xs text-popover-foreground shadow-overlay"
        style:width="{tipWidth}px"
        style:left="{tip.x - tipWidth - 16 >= 0 ? tip.x - tipWidth - 16 : Math.max(0, Math.min(tip.x + 16, width - tipWidth))}px"
        aria-hidden="true"
      >
        {#if tip.entries.length > 1}<p class="mb-2 font-medium text-muted-foreground">{countOf(tip)}</p>{/if}
        <ul class="flex flex-col gap-2">
          {#each tip.entries.slice(0, 4) as c (c.id)}
            <li class="flex flex-col gap-0.5">
              <span class="line-clamp-3 text-pretty [overflow-wrap:anywhere]"><span class="font-medium">{actorName(c.actor)}</span> {lowerFirst(c.summary)}</span>
              <span class="text-muted-foreground tabular-nums">{timeOf(c)}</span>
            </li>
          {/each}
        </ul>
        <p class="mt-2.5 border-t border-border pt-2.5 text-faint-foreground">
          {tip.entries.length > 4 ? `${tip.entries.length - 4} more. ` : ""}{byTouch ? "Tap again" : "Click"} to open the audit log
        </p>
      </div>
    {/if}
  </div>
{/if}
