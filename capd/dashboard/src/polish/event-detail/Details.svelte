<script>
import { CopyButton, Icon } from "../../components/cap/index.js";
import { locale } from "../../lib/locale.js";
import { pageHref } from "../../lib/state.svelte.js";
import DeviceIcon from "../../views/accounts/DeviceIcon.svelte";
import { entityHover } from "../../views/accounts/entity/hover.svelte.js";
import { filterValueLabel } from "../../views/events/labels.js";
import { ruleDraft } from "../../views/rules/draft.svelte.js";
import Panel from "./Panel.svelte";
import { PICK } from "./styles.js";

let { event: e, who = e, siteKey, lists = [], rules = [], onfilter } = $props();

const ENTRY =
  "trail flex h-10 items-center gap-3 rounded-[calc(var(--radius)-4px)] px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/6";
const EFFECTS = {
  allow: "Allows it",
  block: "Blocks it",
  flag: "Flags it",
  harder: "Harder puzzle",
  challenge: "Asks for a code",
};

const clock = (zone) => {
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
    }).format(e.ts);
  } catch {
    return "";
  }
};
const VERSIONS = [
  /\bEdg(?:A|iOS)?\/(\d+)/,
  /\bOPR\/(\d+)/,
  /\bSamsungBrowser\/(\d+)/,
  /\b(?:Firefox|FxiOS)\/(\d+)/,
  /\b(?:Headless)?Chrome\/(\d+)|\bCriOS\/(\d+)/,
  /\bVersion\/(\d+)/,
];
const version = $derived.by(() => {
  for (const re of VERSIONS) {
    const m = re.exec(who.ua ?? "");
    if (m) return m[1] ?? m[2];
  }
  return "";
});
const browser = $derived(
  [
    who.browser && {
      label: "Language",
      icon: "language",
      text: who.lang && filterValueLabel("lang", who.lang),
      filter: `lang:${who.lang}`,
    },
    {
      label: "Timezone",
      icon: "globe",
      text: who.tz?.split("/").at(-1).replaceAll("_", " "),
      title: who.tz,
    },
    {
      label: "Local time",
      icon: "clock",
      text: who.tz && clock(who.tz),
    },
  ].filter((r) => r?.text),
);
</script>

{#if who.browser || who.ua}
  <Panel title="Browser">
    <div class="flex items-center gap-3">
      <span class="shrink-0" aria-hidden="true"><DeviceIcon device={who} size="lg" tip={false} /></span>
      <span class="min-w-0">
        <span class="block truncate text-base font-semibold tabular-nums">{who.browser ?? "Unknown browser"} {version}</span>
        <span class="block truncate text-muted-foreground">{[who.os, who.platform].filter(Boolean).join(", ")}</span>
      </span>
    </div>
    {#if browser.length}
      <dl class="mt-4 grid grid-cols-3 gap-4">
        {#each browser as { label, icon, text, title, filter } (label)}
          <div class="min-w-0">
            <dt class="flex items-center gap-1.5 text-muted-foreground"><Icon name={icon} size={14} />{label}</dt>
            <dd class="mt-0.5 font-medium text-pretty tabular-nums" {title}>{#if filter}<button type="button" class={PICK} onclick={(ev) => onfilter(`${ev.altKey ? "-" : ""}${filter}`)}>{text}</button>{:else}{text}{/if}</dd>
          </div>
        {/each}
      </dl>
    {/if}
    {#if who.ua}
      <div class="mt-4 flex items-start gap-2 rounded-md bg-muted p-2">
        <span class="min-w-0 flex-1 text-xs leading-5 [overflow-wrap:anywhere] text-muted-foreground">{who.ua}</span>
        <CopyButton text={who.ua} label="Copy user agent" size="icon-xs" class="text-muted-foreground" />
      </div>
    {/if}
  </Panel>
{/if}

{#if lists.length || rules.length}
  <Panel title={rules.length ? (lists.length ? "Rules and lists" : "Matching rules") : "Lists"} flush>
    <ul>
      {#each rules as r (r.id)}
        <li><a class={ENTRY} href={pageHref(`/keys/${siteKey}/protection`)} {@attach entityHover("rule", r.id, { siteKey })} onclick={() => (ruleDraft.edit = r.id)}>
          <span class="grid size-7 shrink-0 place-items-center"><span class="grid size-7 place-items-center rounded-full bg-muted text-muted-foreground"><Icon name="rules" size={14} /></span></span>
          <span class="min-w-0 flex-1 truncate">{r.name}</span>
          <span class="shrink-0 text-muted-foreground">{r.enabled ? (EFFECTS[r.action] ?? "On") : "Off"}</span>
        </a></li>
      {/each}
      {#each lists as l (l.id)}
        <li><a class={ENTRY} href={pageHref(`/keys/${siteKey}/lists/${encodeURIComponent(l.id)}`)} {@attach entityHover("list", l.id, { siteKey })}>
          <span class="grid size-7 shrink-0 place-items-center"><span class="grid size-7 place-items-center rounded-full bg-muted text-muted-foreground"><Icon name="list" size={14} /></span></span>
          <span class="min-w-0 flex-1 truncate">{l.name}</span>
          <span class="shrink-0 text-muted-foreground">On this list</span>
        </a></li>
      {/each}
    </ul>
  </Panel>
{/if}
