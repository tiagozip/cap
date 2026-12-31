<script>
import { pawName } from "../../../../src/policy/pawname.js";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { ruleNames } from "../../lib/catalog.svelte.js";
import { latency } from "../../lib/format.js";
import { app } from "../../lib/state.svelte.js";
import Avatar from "../accounts/Avatar.svelte";
import { entityHover } from "../accounts/entity/hover.svelte.js";
import { deviceName } from "../accounts/profile.js";
import {
  CHANGE_FLAGS,
  COLUMNS,
  isSignal,
  lowerLabel,
  signalName,
  valueLabel,
} from "../explore/fields.js";
import { SHORT_FIELDS } from "./columns.js";
import Value from "./Value.svelte";

let { id, event: e, account = null, onfilter, onmore } = $props();

const CARDS = { rule: "rule", agent: "agent", asn: "network" };

const names = (flags) =>
  flags
    .map((f, i) => (i ? lowerLabel(signalName(f)) : signalName(f)))
    .join(", ");
const flags = $derived(e.flags ?? []);
const field = $derived(COLUMNS[id]?.field);
</script>

{#snippet value(field, v, text, extra = "", card = [])}
  <Value plain={!!card.length} {@attach entityHover(...card)} {field} value={v} {text} {onfilter} {onmore} class={extra} />
{/snippet}

{#if id === "key"}
  {@const name = app.keys.find((k) => k.siteKey === e.site_key)?.name ?? e.site_key}
  <span class="block max-w-32 truncate" title={name}>{name}</span>
{:else if id === "user"}
  {#if account}
    {@const name = accountLabels[account] ?? "Unknown user"}
    <span class="flex min-w-0 items-center gap-2">
      <Avatar text={accountLabels[account]} {account} />
      {@render value("account", account, name, "max-w-36", ["user", account, { siteKey: e.site_key }])}
    </span>
  {/if}
{:else if id === "device"}
  {#if e.browser || e.fp}
    <span class="flex min-w-0">{@render value(e.browser ? "browser" : "fp", e.browser || e.fp, e.browser ? deviceName(e) : pawName(e.fp), "max-w-40", e.fp ? ["device", e.fp, { siteKey: e.site_key, known: e }] : [])}</span>
  {/if}
{:else if id === "lists"}
  {#if e.lists?.length}
    {@const all = e.lists.map((l) => l.name)}
    <span class="block max-w-40 truncate" title={all.length > 1 ? all.join(", ") : undefined} {@attach all.length === 1 && entityHover("list", e.lists[0].id, { siteKey: e.site_key })}>{all[0]}{all.length > 1 ? ` and ${all.length - 1} more` : ""}</span>
  {/if}
{:else if id === "changes"}
  {@const changed = flags.filter((f) => CHANGE_FLAGS.includes(f))}
  {#if changed.length}<span class="block max-w-40 truncate" title={names(changed)}>{names(changed)}</span>{/if}
{:else if id === "signals"}
  {@const list = flags.filter(isSignal)}
  {#if list.length}
    <span class="flex max-w-56 min-w-0 gap-1 whitespace-nowrap" title={names(list)}>
      {@render value("flag", list[0], signalName(list[0]))}
      {#if list.length > 1}<span class="shrink-0 text-muted-foreground">and {list.length - 1} more</span>{/if}
    </span>
  {/if}
{:else if id === "solve"}
  <span class="tabular-nums">{e.solve_ms ? latency(e.solve_ms) : ""}</span>
{:else if field && e[field] != null && e[field] !== ""}
  <span class="flex min-w-0 items-center gap-2">
    {#if field === "agent"}<AgentIcon id={e.agent} size={14} />{/if}
    {@render value(field, e[field], valueLabel(field, e[field], ruleNames.names), SHORT_FIELDS.has(id) ? "max-w-32" : "max-w-56", CARDS[field] ? [CARDS[field], e[field], { siteKey: e.site_key, known: { org: e.asn_org, country: e.country } }] : [])}
  </span>
{/if}
