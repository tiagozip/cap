<script>
import { pawName } from "../../../../src/policy/pawname.js";
import { More } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { countryName } from "../../lib/geo.js";
import { nf } from "../../lib/locale.js";
import { go, pageHref } from "../../lib/state.svelte.js";
import DeviceIcon from "./DeviceIcon.svelte";
import { entityHover } from "./entity/hover.svelte.js";
import {
  deviceName,
  foldAt,
  joinWords,
  topScore,
  userName,
} from "./profile.js";

let { cluster, siteKey, focus = null } = $props();

const LOW = "color-mix(in oklab, var(--foreground) 28%, var(--background))";
const ROWS = 10;
const MIN_PITCH = 5;
const MAX_PITCH = 16;
const FLAGGED = {
  datacenter: "datacenter",
  vpn: "VPN",
  tor: "Tor",
  proxy: "proxy",
};

let allRows = $state(false);

const hubs = $derived(
  [
    ...cluster.nodes.devices.map((d) => ({
      id: `device:${d.fp}`,
      kind: "device",
      device: d,
      value: d.fp,
      known: d,
      label: pawName(d.fp),
      sub: deviceName(d),
      href: pageHref(`/keys/${siteKey}/devices/${d.fp}`),
      accounts: d.accounts,
      block: d.block,
    })),
    ...cluster.nodes.ips.map((i) => {
      const kinds = [
        ...new Set([
          ...i.kinds,
          ...(i.hosting && !i.kinds.length ? ["datacenter"] : []),
        ]),
      ].map((k) => FLAGGED[k]);
      return {
        id: `ip:${i.ip}`,
        kind: "ip",
        value: i.ip,
        known: i,
        label: i.ip,
        sub: [
          i.org || (i.asn ? `AS${i.asn}` : null),
          i.country ? countryName(i.country) || i.country : null,
        ]
          .filter(Boolean)
          .join(", "),
        flagged: kinds.length
          ? kinds.join(", ").replace(/^./, (c) => c.toUpperCase())
          : null,
        href: pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(i.ip)}`),
        accounts: i.accounts,
        block: i.block,
      };
    }),
    ...cluster.nodes.emails.map((e) => ({
      id: `${e.kind}:${e.value}`,
      kind: "email",
      label: e.value,
      sub:
        e.kind === "pattern" ? "Same email pattern" : "Aliases of one mailbox",
      href: null,
      accounts: e.accounts,
    })),
  ].sort((a, b) => b.accounts - a.accounts),
);

const members = $derived.by(() => {
  const out = new Map();
  for (const e of cluster.edges ?? []) {
    const id = `${e.kind}:${e.value}`;
    if (!out.has(id)) out.set(id, new Set());
    out.get(id).add(e.account);
  }
  return out;
});
const accounts = $derived.by(() => {
  const keyed = cluster.nodes.users.map((u) => ({
    ...u,
    links: hubs.map((h) => (members.get(h.id)?.has(u.account) ? "0" : "1")),
  }));
  return keyed
    .map((u) => ({ ...u, order: u.links.join("") }))
    .sort((a, b) =>
      a.order === b.order
        ? (b.peak ?? 0) - (a.peak ?? 0)
        : a.order < b.order
          ? -1
          : 1,
    );
});
let width = $state(0);
let plot = $state(null);
let hover = $state(null);
const fits = $derived(Math.max(1, Math.floor(width / MIN_PITCH)));
const columns = $derived(accounts.slice(0, fits));
const pitch = $derived(
  Math.min(MAX_PITCH, width / Math.max(1, columns.length)),
);
const cell = $derived(Math.max(3, pitch - (pitch > 8 ? 3 : 1.5)));
const rows = $derived(
  allRows ? hubs : hubs.slice(0, foldAt(hubs.length, ROWS)),
);
const scoreOf = (u) => u.peak ?? topScore(u.scores)[1] ?? 0;
const colorOf = (u) => {
  const v = scoreOf(u);
  return v >= 70 ? "var(--destructive)" : v >= 40 ? "var(--warning)" : LOW;
};
const legend = $derived(
  [
    ["High risk", "var(--destructive)"],
    ["Elevated", "var(--warning)"],
    ["Low", LOW],
  ].filter(([, color]) => accounts.some((u) => colorOf(u) === color)),
);
let hubOver = $state(null);
let area = $state(null);
const rowEls = $state({});
const at = $derived.by(() => {
  if (hover != null) return hover;
  if (!focus?.account) return null;
  const i = columns.findIndex((u) => u.account === focus.account);
  return i < 0 ? null : i;
});
const active = $derived(at == null ? null : columns[at]);
const hubLit = $derived(active ? null : (hubOver ?? focus?.hub ?? null));
const hubSet = $derived(hubLit ? (members.get(hubLit) ?? null) : null);
const faint = (u, i) =>
  active ? i !== at : hubSet ? !hubSet.has(u.account) : false;
const trace = $derived.by(() => {
  if (!active || !plot || !area) return null;
  const last = rows.findLast((h) => members.get(h.id)?.has(active.account));
  const end = last && rowEls[last.id]?.querySelector(".plot");
  if (!end) return null;
  const box = area.getBoundingClientRect();
  const from = plot.getBoundingClientRect();
  const to = end.getBoundingClientRect();
  return {
    x: from.left - box.left + at * pitch + cell / 2,
    y: from.top - box.top + from.height / 2,
    length: to.top + to.height / 2 - from.top - from.height / 2,
  };
});
const linksOf = (u) => {
  const names = hubs.filter((_, i) => u.links[i] === "0").map((h) => h.label);
  return names.length
    ? joinWords(
        names.length > 3
          ? [...names.slice(0, 2), `${names.length - 2} more`]
          : names,
      )
    : "no shared links";
};
const nameOf = (u) => userName(u.label, u.account);
const readout = $derived(
  active
    ? `${nameOf(active)}, peak score ${scoreOf(active)}, linked by ${linksOf(active)}`
    : `${nf.format(accounts.length)} users. Use the arrow keys to read each one and Enter to open it.`,
);
const under = (e) => {
  const x = e.clientX - plot.getBoundingClientRect().left;
  const i = Math.floor(x / pitch);
  return x >= 0 && i < columns.length ? i : null;
};
const open = (u) => go(`/keys/${siteKey}/users/${u.account}`);
let touch = false;
const click = (e) => {
  if (e.target.closest("a") || !e.target.closest(".plot")) return;
  const i = under(e);
  hover = i;
  if (i != null && !touch) open(columns[i]);
};
const key = (e) => {
  if (e.key === "Enter" && active) {
    e.preventDefault();
    open(active);
    return;
  }
  const last = columns.length - 1;
  const next = {
    ArrowLeft: Math.max(0, (hover ?? last + 1) - 1),
    ArrowRight: Math.min(last, (hover ?? -1) + 1),
    Home: 0,
    End: last,
  }[e.key];
  if (next == null) return;
  e.preventDefault();
  hover = next;
};
</script>

{#snippet strip(has)}
  {@const bare = columns.map((u, i) => (has(u) ? "" : `M${i * pitch + cell / 2 - 1} 10a1 1 0 1 0 2 0a1 1 0 1 0-2 0`)).join("")}
  <svg {width} height="20" class="relative block max-w-full" aria-hidden="true">
    {#each columns as u, i (u.account)}
      {#if has(u)}
        <rect x={i * pitch} y="3" width={cell} height="14" rx={Math.min(3, cell / 2)} fill={colorOf(u)} class="cell" data-faint={faint(u, i) || undefined} />
      {/if}
    {/each}
    {#if bare}<path d={bare} fill="var(--foreground)" fill-opacity="0.18" />{/if}
  </svg>
{/snippet}

<div class="flex min-w-0 flex-col">
  <div bind:this={area} role="presentation" class="matrix relative flex min-w-0 flex-col" onpointermove={(e) => { if (e.pointerType === "touch") return; hover = under(e); hubOver = hover == null ? (e.target.closest("li[data-hub]")?.dataset.hub ?? null) : null; }} onpointerleave={(e) => { if (e.pointerType !== "touch") hover = hubOver = null; }} onpointerdown={(e) => { touch = e.pointerType === "touch"; }} onclick={click}>
    {#if trace}<span class="trace pointer-events-none absolute start-0 top-0 h-px w-[1.5px] bg-foreground/50" style:translate="{trace.x - 0.75}px {trace.y}px" style:scale="1 {trace.length}" aria-hidden="true"></span>{/if}
    <div class="row pb-2">
      <span class="text-[13px] font-medium">Users</span>
      <div bind:this={plot} bind:clientWidth={width} class="plot min-w-0 cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" role="slider" tabindex="0" aria-label="Users in this cluster and what links them" aria-valuemin={0} aria-valuemax={Math.max(0, columns.length - 1)} aria-valuenow={hover ?? 0} aria-valuetext={readout} onkeydown={key} onblur={() => { if (!touch) hover = null; }}>
        {@render strip(() => true)}
      </div>
      <span class="count">{nf.format(accounts.length)}</span>
    </div>
    <More more={hubs.length > rows.length} label="Show {nf.format(hubs.length - rows.length)} more" onmore={() => (allRows = true)}>
    <ul class="flex min-w-0 flex-col" aria-label="Devices, IPs and emails shared by these users">
      {#each rows as h (h.id)}
        {@const linked = members.get(h.id)}
        {@const lit = active && linked?.has(active.account)}
        <li bind:this={rowEls[h.id]} data-hub={h.id} class="row border-t border-border/60 py-2">
          <span class="hub flex min-w-0 items-center gap-2.5" data-faint={(active && !lit) || (hubLit && hubLit !== h.id) || undefined}>
            {#if h.kind === "device"}
              <DeviceIcon device={h.device} />
            {:else}
              <span class="grid size-6 shrink-0 place-items-center rounded-md bg-foreground/8 text-muted-foreground" aria-hidden="true"><Icon name={h.kind === "ip" ? "globe" : "inbox"} size={13} /></span>
            {/if}
            <span class="flex min-w-0 flex-col leading-tight">
              {#if h.href}
                <a href={h.href} class="truncate rounded-sm text-[13px] font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" {@attach entityHover(h.kind, h.value, { siteKey, known: h.known })}>{h.label}</a>
              {:else}
                <span class="truncate text-[13px] font-medium" title={h.label}>{h.label}</span>
              {/if}
              <span class="truncate text-xs text-muted-foreground" title={[h.flagged, h.sub].filter(Boolean).join(", ")}>{#if h.flagged}<span class="text-warning-ink">{h.flagged}</span>{#if h.sub}{", "}{/if}{/if}{h.sub}</span>
            </span>
          </span>
          <div class="plot min-w-0 cursor-pointer">{@render strip((u) => linked?.has(u.account))}</div>
          <span class="count {lit || hubLit === h.id ? 'font-medium text-foreground!' : ''}">{nf.format(h.accounts)}<span class="sr-only"> {h.accounts === 1 ? "user" : "users"}</span></span>
        </li>
      {/each}
    </ul>
    </More>
  </div>
  <div class="flex min-h-9 items-center gap-x-4 border-t border-border/60 pt-2 text-xs text-muted-foreground">
    {#if active}
      <p class="min-w-0 truncate"><a href={pageHref(`/keys/${siteKey}/users/${active.account}`)} class="font-medium text-foreground">{nameOf(active)}</a>, peak score {scoreOf(active)}, linked by {linksOf(active)}</p>
    {:else}
      {#each legend as [label, color] (label)}<span class="flex items-center gap-1.5 whitespace-nowrap"><span class="size-2 rounded-[2px]" style:background={color} aria-hidden="true"></span>{label}</span>{/each}
      {#if columns.length < accounts.length}<span class="ms-auto truncate tabular-nums">First {nf.format(columns.length)} of {nf.format(accounts.length)} users</span>{/if}
    {/if}
  </div>
</div>

<style>
  .row {
    display: grid;
    grid-template-columns: minmax(0, 13rem) minmax(0, 1fr) 2.5rem;
    align-items: center;
    column-gap: 1rem;
  }

  .count {
    text-align: end;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    color: var(--muted-foreground);
  }

  .cell,
  .hub {
    transition: opacity 100ms var(--ease-out);
  }

  .cell[data-faint] {
    opacity: 0.25;
  }

  .hub[data-faint] {
    opacity: 0.5;
  }

  .trace {
    transform-origin: top;
  }

  @media (prefers-reduced-motion: no-preference) {
    .trace {
      transition:
        translate 80ms var(--ease-out),
        scale 160ms var(--ease-out);
    }
  }

  @media (max-width: 40rem) {
    .row {
      grid-template-columns: minmax(0, 1fr) auto;
      row-gap: 0.5rem;
    }

    .plot {
      grid-column: 1 / -1;
      grid-row: 2;
    }
  }
</style>
