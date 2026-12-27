<script>
import { pawName } from "../../../../src/policy/pawname.js";
import Icon from "../../components/Icon.svelte";
import { nf } from "../../lib/locale.js";
import { joinWords, userName } from "./profile.js";

let { cluster, detail = null, ghost = false, onneed, onopen } = $props();

const WIDTH = 384;
const HEIGHT = 112;
const FIELD = 200;
const MAX_PITCH = 18;
const MIN_PITCH = 9;
const KINDS = [
  ["device", "monitor", "device", "devices"],
  ["ip", "globe", "IP", "IPs"],
  ["email", "inbox", "mailbox", "mailboxes"],
  ["pattern", "inbox", "email pattern", "email patterns"],
];

const hubs = $derived.by(() => {
  const found = KINDS.filter(([key]) => cluster.links?.[key]);
  const gap = Math.min(40, HEIGHT / Math.max(1, found.length));
  return found.map(([key, icon, one, many], i) => ({
    key,
    icon,
    many,
    text: `${nf.format(cluster.links[key])} ${cluster.links[key] === 1 ? one : many}`,
    y: HEIGHT / 2 + (i - (found.length - 1) / 2) * gap,
  }));
});
const layout = $derived.by(() => {
  for (let pitch = MAX_PITCH; pitch >= MIN_PITCH; pitch--) {
    const lanes = Math.floor(HEIGHT / pitch);
    const columns = Math.floor((WIDTH - FIELD) / pitch);
    if (cluster.size <= lanes * columns || pitch === MIN_PITCH) {
      const shown = Math.min(cluster.size, lanes * columns);
      return {
        pitch,
        shown,
        lanes: Math.min(lanes, Math.max(2, Math.ceil(Math.sqrt(shown / 1.6)))),
      };
    }
  }
});
const pitch = $derived(layout.pitch);
const shown = $derived(layout.shown);
const lanes = $derived(
  Math.max(
    layout.lanes,
    Math.ceil(shown / Math.floor((WIDTH - FIELD) / layout.pitch)),
  ),
);
const dot = $derived(pitch * 0.58);
const top = $derived((HEIGHT - (lanes - 1) * pitch) / 2);
const risky = $derived(
  Math.round((cluster.risky / Math.max(1, cluster.size)) * shown),
);
const wire = (y, lane) => {
  const end = top + lane * pitch;
  return `M146 ${y}C172 ${y} 168 ${end} ${FIELD - 6} ${end}`;
};
const wires = $derived(
  hubs.flatMap((h) =>
    Array.from({ length: Math.min(lanes, shown) }, (_, lane) => ({
      hub: h.key,
      lane,
      d: wire(h.y, lane),
    })),
  ),
);

let point = $state(null);
const nameOfNode = (kind, value) =>
  kind === "device" ? pawName(value) : value;
const users = $derived(
  (detail?.nodes.users ?? []).toSorted((a, b) => (b.peak ?? 0) - (a.peak ?? 0)),
);
const links = $derived.by(() => {
  const out = new Map();
  for (const e of detail?.edges ?? []) {
    if (!out.has(e.account)) out.set(e.account, []);
    out.get(e.account).push(e);
  }
  return out;
});
const wiredKinds = $derived(new Set((detail?.edges ?? []).map((e) => e.kind)));
const user = $derived(point?.dot != null ? users[point.dot] : null);
const held = $derived(user ? (links.get(user.account) ?? []) : []);
const heldKinds = $derived(new Set(held.map((e) => e.kind)));
const lane = $derived(user ? point.dot % lanes : null);
const spotX = (i) => FIELD + dot / 2 + Math.floor(i / lanes) * pitch;
const litDot = (i) => {
  if (user) return i === point.dot;
  if (!point?.hub || !wiredKinds.has(point.hub) || !users[i]) return true;
  return links.get(users[i].account)?.some((e) => e.kind === point.hub);
};
const few = (names) =>
  joinWords(
    names.length > 3
      ? [...names.slice(0, 2), `${nf.format(names.length - 2)} more`]
      : names,
  );
const caption = $derived.by(() => {
  if (user) {
    const parts = hubs
      .filter((h) => heldKinds.has(h.key))
      .map((h) => {
        const names = held
          .filter((e) => e.kind === h.key)
          .map((e) => nameOfNode(e.kind, e.value));
        return names.length > 1
          ? `${nf.format(names.length)} ${h.many}`
          : names[0];
      });
    return {
      x: spotX(point.dot),
      y: top + lane * pitch - dot / 2,
      title: userName(user.label, user.account),
      text: joinWords(parts),
    };
  }
  const hub = hubs.find((h) => h.key === point?.hub);
  if (!hub || !detail) return null;
  const names =
    hub.key === "device"
      ? detail.nodes.devices.map((d) => pawName(d.fp))
      : hub.key === "ip"
        ? detail.nodes.ips.map((i) => i.ip)
        : detail.nodes.emails
            .filter((e) => e.kind === hub.key)
            .map((e) => e.value);
  return names.length
    ? { x: 132, y: hub.y - 14, title: few(names), text: "" }
    : null;
});

const track = (e) => {
  if (ghost || e.pointerType === "touch") return;
  onneed?.();
  const box = e.currentTarget.getBoundingClientRect();
  const x = e.clientX - box.left;
  const y = e.clientY - box.top;
  if (x < FIELD - 6) {
    const near = hubs.find((h) => Math.abs(h.y - y) <= 16);
    point = near ? { hub: near.key } : null;
    return;
  }
  const column = Math.floor((x - FIELD + (pitch - dot) / 2) / pitch);
  const row = Math.round((y - top) / pitch);
  const i = column * lanes + row;
  point =
    column >= 0 && row >= 0 && row < lanes && i < shown ? { dot: i } : null;
};
</script>

<div
  class="glyph relative z-1 shrink-0 {ghost ? 'pointer-events-none' : 'cursor-pointer'}"
  data-tracing={(user && held.length) || point?.hub ? "" : undefined}
  style:width="{WIDTH}px"
  style:height="{HEIGHT}px"
  aria-hidden="true"
  onpointermove={track}
  onpointerleave={() => (point = null)}
  onclick={(e) => onopen?.(e, user)}
>
  <svg viewBox="0 0 {WIDTH} {HEIGHT}" width={WIDTH} height={HEIGHT} class="absolute inset-0">
    {#each wires as w (`${w.hub}${w.lane}`)}
      <path d={w.d} fill="none" stroke="var(--foreground)" class="wire" data-lit={(user ? w.lane === lane && heldKinds.has(w.hub) : w.hub === point?.hub) || undefined} />
    {/each}
    {#if user && held.length}<path d="M{FIELD - 6} {top + lane * pitch}H{spotX(point.dot)}" stroke="var(--foreground)" stroke-opacity="0.6" />{/if}
    {#each Array(shown) as _, i (i)}
      <circle cx={spotX(i)} cy={top + (i % lanes) * pitch} r={dot / 2} class="dot {i < risky ? 'fill-destructive' : 'fill-dot'}" data-dim={!litDot(i) || undefined} />
    {/each}
    {#if user}<circle cx={spotX(point.dot)} cy={top + lane * pitch} r={dot / 2 + 2} fill="none" stroke="var(--foreground)" stroke-width="1.5" />{/if}
  </svg>
  {#each hubs as h (h.key)}
    {@const lit = point?.hub === h.key || heldKinds.has(h.key)}
    <span class="hub absolute start-0 flex w-[146px] -translate-y-1/2 items-center justify-end gap-2 text-xs whitespace-nowrap tabular-nums {lit ? 'text-foreground' : 'text-muted-foreground'}" style:top="{h.y}px">
      {#if !ghost}<span class="@max-[480px]:hidden">{h.text}</span>{/if}<span class="grid size-7 shrink-0 place-items-center rounded-md text-foreground {lit ? 'bg-foreground/14' : 'bg-muted'}"><Icon name={h.icon} size={14} /></span>
    </span>
  {/each}
  {#if caption}
    <span class="caption pointer-events-none absolute start-0 top-0 z-2 flex w-max max-w-80 flex-col rounded-md bg-popover px-2.5 py-1.5 text-xs shadow-overlay" style:translate="calc({caption.x}px - 50%) calc({caption.y}px - 100% - 8px)">
      <span class="truncate font-medium tabular-nums">{caption.title}</span>
      {#if caption.text}<span class="truncate text-muted-foreground">Linked by {caption.text}</span>{/if}
    </span>
  {/if}
</div>

<style>
  .wire {
    stroke-opacity: 0.14;
    transition: stroke-opacity 120ms var(--ease-out);
  }

  .fill-dot {
    fill: var(--foreground);
    fill-opacity: 0.22;
  }

  .dot {
    transition: opacity 120ms var(--ease-out);
  }

  .dot[data-dim] {
    opacity: 0.28;
  }

  @media (hover: hover) {
    :global(.group\/cluster:hover) .wire {
      stroke-opacity: 0.3;
    }
  }

  .glyph[data-tracing] .wire {
    stroke-opacity: 0.08;
  }

  .glyph[data-tracing] .wire[data-lit] {
    stroke-opacity: 0.6;
  }

  @media (prefers-reduced-motion: no-preference) {
    .caption {
      transition: translate 100ms var(--ease-out);
    }
  }
</style>
