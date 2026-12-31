<script>
import {
  FACTOR_LABELS,
  METHOD_LABELS,
} from "../../../../src/policy/reasons.js";
import { CopyButton } from "../../components/cap/index.js";
import { reasonLabel, ruleLabel } from "../../lib/catalog.svelte.js";
import { fullFmt } from "../../lib/format.js";
import { app, ownSite } from "../../lib/state.svelte.js";
import { entityHover } from "../../views/accounts/entity/hover.svelte.js";
import SiteIcon from "../../views/activity/SiteIcon.svelte";
import { protocolName, verdictName } from "./outcome.js";
import { PICK } from "./styles.js";

let {
  event: e,
  siteKey,
  told = false,
  named = false,
  ip = null,
  onfilter,
} = $props();

const flagged = (prefix) => e.flags?.filter((f) => f.startsWith(prefix)) ?? [];
const labelled = (prefix, names) =>
  flagged(prefix)
    .map((f) => names[f.slice(prefix.length)] ?? f.slice(prefix.length))
    .join(", ");
const rows = $derived(
  [
    { label: "Time", text: fullFmt.format(new Date(e.ts)) },
    named && {
      label: "Key",
      text: app.keys.find((k) => k.siteKey === siteKey)?.name ?? siteKey,
    },
    {
      label: "Website",
      text: e.origin,
      site: true,
      filter: `origin:${e.origin}`,
    },
    { label: "Path", text: e.path, filter: `path:${e.path}` },
    e.ip !== ip && {
      label: e.type === "siteverify" ? "Your server" : "IP",
      text: e.ip,
      filter: `ip:${e.ip}`,
    },
    {
      label: "Method",
      text: labelled("method:", METHOD_LABELS),
      filter: `flag:${flagged("method:")[0]}`,
    },
    { label: "Confirmed with", text: labelled("factor:", FACTOR_LABELS) },
    {
      label: "Reason",
      text: e.reason && reasonLabel(e.reason),
      filter: `reason:${e.reason}`,
    },
    !told && {
      label: "Rule",
      text: e.rule && ruleLabel(e.rule),
      filter: `rule:${e.rule}`,
      hover: ["rule", e.rule],
    },
    !e.reason && {
      label: "Verdict",
      text: e.verdict && e.verdict !== "ok" && verdictName(e.verdict),
    },
    { label: "Protocol", text: e.protocol && protocolName(e.protocol) },
    { label: "Token", text: e.token_id, copy: true },
    { label: "Event ID", text: e.id, copy: true },
  ].filter((r) => r?.text),
);
</script>

<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
  {#each rows as { label, text, filter, copy, hover, site } (label)}
    <dt class="text-muted-foreground">{label}</dt>
    <dd class="flex min-w-0 items-start gap-1.5 tabular-nums" {@attach hover && entityHover(...hover, { siteKey })}>
      {#if site}<span class="mt-0.5"><SiteIcon host={text} trusted={ownSite(siteKey, text)} /></span>{/if}
      {#if filter}<button type="button" class="min-w-0 [overflow-wrap:anywhere] {PICK}" title="Show only events with this {label.toLowerCase()}. Alt-click to exclude them." onclick={(ev) => onfilter(`${ev.altKey ? "-" : ""}${filter}`)}>{text}</button>{:else}<span class="min-w-0 {copy ? 'truncate' : '[overflow-wrap:anywhere]'}" title={copy ? text : undefined}>{text}</span>{/if}
      {#if copy}<CopyButton {text} label="Copy {label === 'Event ID' ? label : label.toLowerCase()}" size="icon-xs" class="-my-0.5 text-muted-foreground" />{/if}
    </dd>
  {/each}
</dl>
