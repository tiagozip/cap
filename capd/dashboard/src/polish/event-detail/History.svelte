<script>
import { Icon, Tip } from "../../components/cap/index.js";
import { OUTCOMES } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { pageHref } from "../../lib/state.svelte.js";
import { entityHover } from "../../views/accounts/entity/hover.svelte.js";

let { ctx = {}, siteKey, children } = $props();

const SEGMENTS = [
  ["solved", "allowed"],
  ["flagged", "flagged"],
  ["blocked", "block"],
  ["failed", "fail"],
  ["limited", "limit"],
].map(([k, id]) => [k, OUTCOMES[id].label, OUTCOMES[id].color]);

const parts = (x) => {
  const v = {
    solved: Math.max(0, (x.solved ?? 0) - (x.flagged ?? 0)),
    flagged: x.flagged ?? 0,
    failed: x.failed ?? 0,
    blocked: x.blocked ?? 0,
    limited: x.limited ?? 0,
  };
  const sum = Object.values(v).reduce((a, b) => a + b, 0);
  return {
    sum,
    segs: SEGMENTS.map(([k, label, tone]) => [k, label, tone, v[k]]),
  };
};

const pct = (n, d) => {
  const p = (n / d) * 100;
  return p > 0 && p < 1 ? "<1" : String(Math.round(p));
};

const headline = (x, sum) => {
  if (!sum) return null;
  const bad = (x.blocked ?? 0) + (x.limited ?? 0) + (x.failed ?? 0);
  if (bad / sum >= 0.5)
    return [`${pct(bad, sum)}% stopped`, "text-destructive"];
  if ((x.flagged ?? 0) / sum >= 0.25)
    return [`${pct(x.flagged, sum)}% flagged`, "text-warning-ink"];
  const flagged = x.flagged ? `, ${pct(x.flagged, sum)}% flagged` : "";
  return [
    `${pct(Math.max(0, (x.solved ?? 0) - (x.flagged ?? 0)), sum)}% allowed${flagged}`,
    "text-muted-foreground",
  ];
};

const days = (ms) => Math.max(1, Math.round(ms / 86_400_000));

const lists = $derived(
  (ctx.lists ?? []).filter((l) => !l.id.startsWith("blk_")),
);

const same = (a, b) =>
  a &&
  b &&
  a.total === b.total &&
  a.blocked === b.blocked &&
  a.solved === b.solved;

const rows = $derived.by(() => {
  const merged = same(ctx.ip, ctx.visitor);
  return [
    ctx.ip && [
      merged ? "This IP and visitor" : "This IP",
      ctx.ip,
      [
        `First seen ${ago(ctx.ip.first)}`,
        !merged &&
          ctx.ip.visitors > 1 &&
          `${compact(ctx.ip.visitors)} ${ctx.ip.visitors === 1 ? "visitor" : "visitors"}`,
        ctx.ip.keys > 1 && `Seen on ${ctx.ip.keys} keys`,
      ],
    ],
    ctx.visitor &&
      !merged && [
        "This visitor",
        ctx.visitor,
        [
          `First seen ${ago(ctx.visitor.first)}`,
          ctx.visitor.ips > 1 && `${compact(ctx.visitor.ips)} IPs`,
        ],
      ],
    ctx.network && [
      ctx.network.asn_org || `AS${ctx.network.asn}`,
      ctx.network,
      [
        ctx.network.share != null &&
          `${pct(ctx.network.share, 1)}% of all your traffic`,
      ],
    ],
  ].filter(Boolean);
});
const legend = $derived(
  SEGMENTS.filter(([k]) =>
    rows.some(([, x]) => parts(x).segs.some((s) => s[0] === k && s[3])),
  ),
);
</script>

<section class="-mx-5 flex flex-col border-t border-border px-5 py-4" aria-labelledby="ed-history">
  <h3 id="ed-history" class="pb-1.5 text-sm font-semibold">History</h3>
  <ul class="flex flex-col">
    {#each rows as [label, x, extra] (label)}
      {@const { sum, segs } = parts(x)}
      {@const head = headline(x, sum)}
      <li class="flex flex-col gap-1.5 py-2">
        <div class="flex items-baseline justify-between gap-3">
          <span class="min-w-0 truncate">{label}</span>
          <span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(sum || x.total)} {sum ? "attempt" : "event"}{(sum || x.total) === 1 ? "" : "s"} in {days(ctx.window.to - (x === ctx.network ? ctx.window.networkFrom : ctx.window.from))} days{#if head}, <span class="font-medium {head[1]}">{head[0]}</span>{/if}</span>
        </div>
        {#if sum}
          <Tip side="bottom" align="start">
            {#snippet content()}
              <div class="flex w-44 flex-col gap-1 py-0.5 text-xs">
                {#each segs.filter((s) => s[3]) as [k, name, tone, n] (k)}
                  <div class="flex items-center gap-2">
                    <span class="size-2 shrink-0 rounded-[2px]" style:background={tone} aria-hidden="true"></span>
                    <span class="flex-1">{name}</span>
                    <span class="tabular-nums opacity-70">{compact(n)}</span>
                  </div>
                {/each}
                {#each extra.filter(Boolean) as t (t)}<span class="opacity-70">{t}</span>{/each}
              </div>
            {/snippet}
            {#snippet children(props)}
              <div
                {...props}
                class="flex h-1.5 w-full cursor-default gap-px overflow-hidden rounded-full"
                role="img"
                aria-label={segs.filter((s) => s[3]).map(([, name, , n]) => `${name} ${n}`).join(", ")}
              >
                {#each segs.filter((s) => s[3]) as [k, , tone, n] (k)}
                  <span class="h-full" style="flex-grow: {n}; flex-basis: 0; min-width: 3px; background: {tone}"></span>
                {/each}
              </div>
            {/snippet}
          </Tip>
        {/if}
      </li>
    {/each}
  </ul>
  {#if legend.length}
    <ul class="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground" aria-hidden="true">
      {#each legend as [k, name, tone] (k)}
        <li class="flex items-center gap-1.5"><span class="size-2 shrink-0 rounded-[2px]" style:background={tone}></span>{name}</li>
      {/each}
    </ul>
  {/if}
  {#if children}{@render children()}{/if}
  {#if lists.length || ctx.rules?.length}
    <ul class="flex flex-wrap gap-1.5 pt-2">
      {#each lists as l (`${l.id}:${l.kind}:${l.value}`)}
        <li>
          <a
            href={pageHref(`/keys/${siteKey}/lists/${encodeURIComponent(l.id)}`)}
            {@attach entityHover("list", l.id, { siteKey })}
            class="trail flex h-7 items-center gap-1.5 rounded-md border border-border px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
          >
            <Icon name="list" size={12} class="text-muted-foreground" />
            <span class="text-muted-foreground">On</span>{l.name}
          </a>
        </li>
      {/each}
      {#each ctx.rules ?? [] as r (r.id)}
        <li>
          <a
            href={pageHref(`/keys/${siteKey}/protection`)}
            {@attach entityHover("rule", r.id, { siteKey })}
            class="trail flex h-7 items-center gap-1.5 rounded-md border border-border px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted {r.enabled ? '' : 'opacity-60'}"
          >
            <Icon name={r.action === "block" ? "ban" : r.action === "allow" ? "check" : "flag"} size={12} class={r.action === "block" ? "text-destructive" : r.action === "allow" ? "text-success-ink" : "text-warning-ink"} />
            <span class="text-muted-foreground">Matches</span>{r.name}{r.enabled ? "" : ", off"}
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</section>
