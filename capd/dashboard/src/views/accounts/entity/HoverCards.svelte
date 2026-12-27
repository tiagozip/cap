<script>
import { botName } from "../../../../../src/policy/bots.js";
import { pawName } from "../../../../../src/policy/pawname.js";
import AgentIcon from "../../../components/cap/AgentIcon.svelte";
import { ScoreRing, Tag } from "../../../components/cap/index.js";
import Icon from "../../../components/Icon.svelte";
import { HoverCard, HoverCardContent } from "../../../components/ui/index.js";
import {
  accountLabels,
  accountPeople,
} from "../../../lib/account-labels.svelte.js";
import { agentName } from "../../../lib/catalog.svelte.js";
import { ago, compact } from "../../../lib/format.js";
import { countryName, flagUrl } from "../../../lib/geo.js";
import { nf } from "../../../lib/locale.js";
import Creature from "../../bots/Creature.svelte";
import NetworkLogo from "../../events/NetworkLogo.svelte";
import ActionBadge from "../../rules/ActionBadge.svelte";
import { ACTION_LABELS, groupText } from "../../rules/rules.js";
import Avatar from "../Avatar.svelte";
import { blockOf } from "../blocking.svelte.js";
import DeviceIcon from "../DeviceIcon.svelte";
import { count, ENTRY_NOUNS, LIST_ICONS } from "../list-kinds.js";
import { deviceName, topScore, userDetail, userName } from "../profile.js";
import { answersFor, itemFor, keyOf } from "./facts.svelte.js";
import { card, hideCard } from "./hover.svelte.js";

const HELD = { block: "Blocked", challenge: "Asked for a code", allow: "Safe" };
const TYPES = {
  datacenter: "Datacenter",
  vpn: "VPN",
  tor: "Tor exit",
  proxy: "Proxy",
};
const RULES_SHOWN = 3;
const ROWS = { user: 4, device: 4, ip: 5, network: 5 };

const spec = $derived(card.spec);
const kind = $derived(spec?.kind);
const value = $derived(spec?.value);
const answers = $derived(spec ? answersFor(spec) : []);
const data = $derived(answers[0]?.data);
const waiting = $derived(answers.length > 0 && !answers[0]);
const missing = $derived(answers[0]?.missing && !data);
const item = $derived(spec ? itemFor(spec) : null);

const fetched = $derived.by(() => {
  if (!data?.totals) return {};
  const { totals: t, scores: s } = data;
  return {
    label: data.label,
    name: data.name,
    avatar: data.avatar,
    scores: s && {
      ato: s.account_takeover?.latest,
      abuse: s.account_abuse?.latest,
      bot: s.bot?.latest,
    },
    last: t.last,
    users: t.accounts,
    devices: t.devices,
    ips: t.ips,
    failed: t.failed ?? 0,
    blocked: t.blocked,
    ...(data.device ?? {}),
    ...(data.network ?? {}),
    ...(data.networks?.[0] && kind === "network"
      ? { org: data.networks[0].label, country: data.networks[0].country }
      : {}),
    kinds: data.intel?.kinds,
    residential: data.intel?.residential,
    block: data.block,
    review: data.review,
    lists: data.lists,
  };
});
const e = $derived({
  ...spec?.known,
  ...Object.fromEntries(Object.entries(fetched).filter(([, v]) => v != null)),
});

const held = $derived(
  spec && ["user", "device", "ip"].includes(kind)
    ? (blockOf(keyOf(spec), e)?.action ??
        (e.review?.decision === "allow" ? "allow" : null))
    : null,
);

const type = $derived(
  e.kinds?.length
    ? e.kinds.map((k) => TYPES[k] ?? k).join(", ")
    : e.residential
      ? "Residential"
      : null,
);
const seen = $derived(e.last ? ago(e.last) : null);
const number = (n) => (n == null ? null : compact(n));

const facts = $derived.by(() => {
  if (missing) return [];
  const rows = {
    user: () => [
      ["Top score", "score"],
      ["Last seen", seen],
      ["Devices", number(e.devices)],
      ["IPs", number(e.ips)],
    ],
    device: () => [
      ["Top score", "score"],
      ["Last seen", seen],
      ["Users", number(e.users)],
      ["IPs", number(e.ips)],
    ],
    ip: () => [
      ["Network", e.org ?? null],
      ["AS number", e.asn ? `AS${e.asn}` : null],
      ["Type", type],
      ["Users", number(e.users)],
      ["Failed", number(e.failed)],
    ],
    network: () => [
      ["Users", number(e.users)],
      ["IPs", number(e.ips)],
      ["Failed", number(e.failed)],
      ["Blocked", number(e.blocked)],
      ["Last seen", seen],
    ],
    rule: () => [
      [
        "Matches in 7 days",
        number(answers[2] && (answers[2].data?.rules?.[item?.id]?.hits ?? 0)),
      ],
    ],
    bot: () => [
      ["Attempts in 7 days", number(item?.n)],
      ["Let in", number(item?.passed)],
      ["IPs", number(item?.ips)],
      ["Last seen", item ? ago(item.last) : null],
    ],
    agent: () => [
      ["Events in 7 days", number(item?.n)],
      ["Blocked", number(item?.blocked)],
    ],
  }[kind]?.();
  return (rows ?? []).filter(
    ([, v]) => answers.length || (v === "score" ? e.scores : v != null),
  );
});

const top = $derived(topScore(e.scores));
const place = $derived(
  [e.city, e.country && countryName(e.country)].filter(Boolean).join(", "),
);

const title = $derived(
  {
    user: () => userName(e.label ?? accountLabels[value], value, e.name),
    device: () => pawName(value),
    ip: () => value,
    network: () => e.org ?? `AS${value}`,
    rule: () => item?.name,
    list: () => item?.name,
    bot: () => item?.name ?? botName(value),
    agent: () => agentName(value),
  }[kind]?.() ?? "",
);
const under = $derived(
  {
    user: () => userDetail(e.label ?? accountLabels[value], value, e.name),
    device: () => (e.browser || e.os ? deviceName(e) : null),
    ip: () => place,
    network: () =>
      [e.org && `AS${value}`, e.country && countryName(e.country)]
        .filter(Boolean)
        .join(", "),
    list: () => {
      const kinds = Object.entries(item?.counts ?? {});
      return !kinds.length
        ? "No entries"
        : [
            ...kinds
              .slice(0, 2)
              .map(([k, n]) =>
                count(n, ENTRY_NOUNS[k] ?? ["entry", "entries"]),
              ),
            ...(kinds.length > 2
              ? [
                  `${nf.format(kinds.slice(2).reduce((a, [, n]) => a + n, 0))} more`,
                ]
              : []),
          ].join(", ");
    },
  }[kind]?.() ?? "",
);
const flag = $derived(flagUrl(e.country));
</script>

{#snippet lead()}
  {#if kind === "user"}
    <Avatar text={e.label ?? accountPeople[value.slice(0, 16)]?.label} account={value} src={e.avatar} />
  {:else if kind === "device"}
    <DeviceIcon device={e} tip={false} />
  {:else if kind === "ip"}
    {#if flag}<img src={flag} alt="" width="20" height="14" class="h-3.5 w-5 rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8" />{:else}<Icon name="globe" size={16} class="text-muted-foreground" />{/if}
  {:else if kind === "network"}
    <NetworkLogo asn={value} />
  {:else if kind === "bot"}
    <Creature id={value} size={24} blocked={!!item?.block} />
  {:else if kind === "agent"}
    <AgentIcon id={value} size={18} />
  {:else if kind === "list"}
    <Icon name={LIST_ICONS[item?.holds] ?? "list"} size={16} class="text-muted-foreground" />
  {/if}
{/snippet}

<HoverCard bind:open={() => card.open, (open) => !open && hideCard()}>
  <HoverCardContent
    customAnchor={card.anchor}
    side={spec?.side ?? "bottom"}
    align="start"
    sideOffset={6}
    arrow={false}
    class="pointer-events-none w-72 p-3 text-[13px]"
    aria-label={title}
  >
    {#if spec}
      <div class="flex min-h-9 min-w-0 items-center gap-2.5">
        {#if kind !== "rule"}<span class="grid size-6 shrink-0 place-items-center">{@render lead()}</span>{/if}
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="{kind === 'rule' ? 'line-clamp-2 text-pretty break-words' : 'truncate'} text-sm font-medium tabular-nums">{title}</span>
          {#if under}<span class="truncate text-xs text-muted-foreground tabular-nums">{under}</span>{/if}
        </span>
        {#if held}<ActionBadge action={held}>{HELD[held]}</ActionBadge>
        {:else if kind === "rule" && item}
          {#if item.enabled === false}<Tag>Off</Tag>{:else}<ActionBadge action={item.action}>{ACTION_LABELS[item.action]}</ActionBadge>{/if}
        {:else if kind === "bot" && item?.block}<ActionBadge action="block">Blocked</ActionBadge>{/if}
      </div>
      {#if kind === "rule" && item}
        <p class="mt-1 line-clamp-3 text-pretty break-words text-muted-foreground first-letter:uppercase">{groupText(item, answers[1]?.data ?? []).replaceAll(" from 0 to 100", "")}</p>
      {/if}
      {#if missing}
        <p class="mt-2 text-muted-foreground" style:min-height="{ROWS[kind] * 24}px">No account events in 30 days</p>
      {:else if facts.length}
        <dl class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4" aria-busy={waiting}>
          {#each facts as [label, text] (label)}
            <dt class="flex h-6 items-center text-muted-foreground">{label}</dt>
            <dd class="flex h-6 min-w-0 items-center justify-end gap-2 tabular-nums">
              {#if text === "score"}
                {#if top[1] != null}{#if top[1] >= 40}<span>{top[0]}</span>{/if}<ScoreRing value={top[1]} label={top[0]} size="xs" />{:else if !waiting}<span class="text-muted-foreground">None</span>{/if}
              {:else if text != null}
                {#if label === "Network" && e.asn}<NetworkLogo asn={e.asn} />{/if}
                <span class="truncate">{text}</span>
              {:else if !waiting}<span class="text-muted-foreground">Unknown</span>{/if}
            </dd>
          {/each}
        </dl>
      {/if}
      {#if kind === "list" && item?.rules.length}
        <ul class="mt-2 flex flex-col gap-1.5" aria-label="Rules using it">
          {#each item.rules.slice(0, RULES_SHOWN) as r (r.id)}
            <li class="flex min-w-0 items-center gap-2"><span class="min-w-0 flex-1 truncate">{r.name}</span>{#if r.enabled}<ActionBadge action={r.action}>{ACTION_LABELS[r.action]}</ActionBadge>{:else}<Tag>Off</Tag>{/if}</li>
          {/each}
          {#if item.rules.length > RULES_SHOWN}<li class="text-muted-foreground">{nf.format(item.rules.length - RULES_SHOWN)} more</li>{/if}
        </ul>
      {:else if kind === "list" && item && !(item.blocklist || item.challengelist || item.allowlist || item.otherKeys)}
        <p class="mt-2 text-muted-foreground">No rule uses it</p>
      {/if}
    {/if}
  </HoverCardContent>
</HoverCard>

<style>
  :global(
      [data-bits-floating-content-wrapper]:has(
          > [data-slot="hover-card-content"]
        )
    ),
  :global([data-slot="hover-card-content"]) {
    pointer-events: none !important;
  }
</style>
