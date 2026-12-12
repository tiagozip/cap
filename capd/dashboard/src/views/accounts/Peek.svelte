<script module>
const cache = new Map();
</script>

<script>
import Icon from "../../components/Icon.svelte";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app } from "../../lib/state.svelte.js";
import Avatar from "./Avatar.svelte";
import {
  openIp,
  openUser,
  plural,
  scoreTone,
  userDetail,
  userName,
} from "./profile.js";

let { kind, value, children } = $props();

let open = $state(false);
let data = $state(null);
let failed = $state(null);

const KINDS = {
  datacenter: "Datacenter or hosting",
  vpn: "VPN",
  tor: "Tor exit node",
  proxy: "Proxy",
};

$effect(() => {
  if (!open || data) return;
  const sk = app.key?.siteKey;
  const path = `/keys/${sk}/${kind === "ip" ? "ips" : "users"}/${encodeURIComponent(value)}`;
  const id = path;
  if (!cache.has(id))
    cache.set(
      id,
      api("GET", `${path}${qs({ range: "30d", limit: 1 })}`).then((r) => {
        if (!r || r.error) cache.delete(id);
        return r;
      }),
    );
  cache.get(id).then((r) => {
    if (r && !r.error) data = r;
    else failed = / not found$/.test(r?.error ?? "") ? "missing" : "error";
  });
});

const place = $derived(
  data?.network
    ? [data.network.city, countryName(data.network.country)]
        .filter(Boolean)
        .join(", ")
    : "",
);

const facts = $derived.by(() => {
  if (!data) return [];
  const t = data.totals ?? {};
  if (kind === "ip") {
    const org =
      data.network.org || (data.network.asn ? `AS${data.network.asn}` : null);
    return [
      ["Network", org ?? "Unknown"],
      [
        "Type",
        data.intel.kinds.length
          ? data.intel.kinds.map((k) => KINDS[k] ?? k).join(", ")
          : data.intel.residential
            ? "Residential"
            : "Unknown",
      ],
      [
        "Seen",
        [
          plural(t.events ?? 0, "event"),
          t.accounts && plural(t.accounts, "user"),
          t.devices && plural(t.devices, "device"),
        ]
          .filter(Boolean)
          .join(", "),
      ],
      ["Bot score", data.scores?.bot?.latest, true],
    ];
  }
  return [
    ["Takeover", data.scores?.account_takeover?.latest, true],
    ["Abuse", data.scores?.account_abuse?.latest, true],
    [
      "Seen",
      [
        plural(t.events ?? 0, "event"),
        t.devices && plural(t.devices, "device"),
        t.ips && plural(t.ips, "IP"),
      ]
        .filter(Boolean)
        .join(", "),
    ],
    ["Last active", t.last ? ago(t.last) : "Unknown"],
  ];
});
</script>

<HoverCard bind:open>
  <HoverCardTrigger>
    {#snippet child({ props })}{@render children(props)}{/snippet}
  </HoverCardTrigger>
  <HoverCardContent class="flex w-72 flex-col gap-3 p-3" align="start">
    {#if data}
      <div class="flex min-w-0 items-center gap-2.5">
        {#if kind === "ip"}
          {#if data.network.country}
            <img src={flagUrl(data.network.country)} alt="" class="h-3.5 w-5 shrink-0 rounded-[2px] object-cover" />
          {:else}
            <Icon name="globe" size={16} class="shrink-0 text-muted-foreground" />
          {/if}
          <span class="flex min-w-0 flex-col">
            <span class="truncate font-medium tabular-nums">{data.ip}</span>
            {#if place}<span class="truncate text-xs text-muted-foreground">{place}</span>{/if}
          </span>
        {:else}
          {@const detail = userDetail(data.label, data.account, data.name)}
          <Avatar text={data.label} account={data.account} src={data.avatar} />
          <span class="flex min-w-0 flex-col">
            <span class="truncate font-medium">{userName(data.label, data.account, data.name)}</span>
            {#if detail}<span class="truncate text-xs text-muted-foreground">{detail}</span>{/if}
          </span>
        {/if}
      </div>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
        {#each facts as [label, v, score] (label)}
          <dt class="text-muted-foreground">{label}</dt>
          <dd class="min-w-0 truncate text-end tabular-nums {score ? scoreTone(v) : ''}">
            {score ? (v == null ? "No score yet" : v) : v}
          </dd>
        {/each}
      </dl>
      <button
        type="button"
        class="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border text-[13px] font-medium outline-none transition-[background-color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] [@media(hover:hover)]:hover:bg-foreground/5"
        onclick={() => {
          open = false;
          kind === "ip" ? openIp(value) : openUser(value);
        }}
      >
        {kind === "ip" ? "Open IP" : "Open profile"}
        <Icon name="right" size={14} class="-me-0.5" />
      </button>
    {:else if failed}
      <p class="py-2 text-center text-[13px] text-muted-foreground">
        {failed === "missing"
          ? `No activity from this ${kind === "ip" ? "IP" : "user"} in the past 30 days`
          : `Couldn't load this ${kind === "ip" ? "IP" : "user"}`}
      </p>
    {:else}
      <div class="flex flex-col gap-3" aria-busy="true">
        <div class="flex items-center gap-2.5">
          <span class="size-6 shrink-0 animate-pulse rounded-full bg-muted"></span>
          <span class="h-3.5 w-32 animate-pulse rounded bg-muted"></span>
        </div>
        <span class="h-3 w-full animate-pulse rounded bg-muted"></span>
        <span class="h-3 w-4/5 animate-pulse rounded bg-muted"></span>
        <span class="sr-only">Loading</span>
      </div>
    {/if}
  </HoverCardContent>
</HoverCard>
