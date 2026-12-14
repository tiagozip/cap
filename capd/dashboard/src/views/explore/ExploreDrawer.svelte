<script>
import {
  Button,
  CopyButton,
  Drawer,
  Icon,
} from "../../components/cap/index.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { api } from "../../lib/api.js";
import { reasonLabel } from "../../lib/catalog.svelte.js";
import { ago, fullFmt, latency } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import Avatar from "../accounts/Avatar.svelte";
import {
  eventName,
  FIELD_LABELS,
  isSignal,
  POLICY,
  riskLevel,
  scoreTone,
  signalName,
  valueLabel,
} from "./fields.js";
import { hold } from "./hold.js";
import ValueMenu from "./ValueMenu.svelte";

let {
  open = $bindable(false),
  id,
  row = null,
  rules = {},
  siteKey,
  onfilter,
  onstep,
} = $props();

let res = $state(null);
let missing = $state(false);
let menu = $state(null);
let showRaw = $state(false);

$effect(() => {
  const want = id;
  if (!want || !open) return;
  res = null;
  missing = false;
  api("GET", `/keys/${siteKey}/events/${encodeURIComponent(want)}`).then(
    (r) => {
      if (want !== id) return;
      if (r?.event) {
        res = r.event;
        if (r.event.account) wantLabels(siteKey, [r.event.account]);
      } else missing = true;
    },
  );
});

const e = $derived(
  res ? { ...res, lists: row?.id === res.id ? row.lists : res.lists } : null,
);
const policy = $derived(
  e ? (POLICY[e.outcome] ?? [e.outcome, "text-foreground"]) : null,
);
const signals = $derived((e?.flags ?? []).filter(isSignal));
const user = $derived(
  e?.account ? (accountLabels[e.account] ?? "Unknown user") : null,
);
const scores = $derived(
  e
    ? [
        [
          "Takeover",
          e.risk_ato,
          "How likely this is someone taking over the account",
        ],
        [
          "Abuse",
          e.risk_abuse,
          "How likely this is fake or abusive account use",
        ],
        [
          "Bot",
          e.score == null ? null : Math.round(e.score * 100),
          "How likely this came from automation",
        ],
      ]
    : [],
);
const raw = $derived(
  e
    ? Object.entries(e).filter(
        ([k, v]) =>
          v != null &&
          v !== "" &&
          k !== "site_key" &&
          k !== "lists" &&
          k !== "flags",
      )
    : [],
);

const shortFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const pick = (ev, field, value) => onfilter?.(field, value, ev.altKey);

const more = (ev, field, value, text) => {
  ev.preventDefault();
  const el = ev.currentTarget;
  const at =
    ev.clientX || ev.clientY
      ? {
          getBoundingClientRect: () =>
            new DOMRect(ev.clientX, ev.clientY, 0, 0),
        }
      : null;
  menu = { el, at, field, value, text };
};

const keys = (ev) => {
  if (!open || !onstep || ev.target.closest("input, textarea, select")) return;
  if (ev.key === "j" || ev.key === "ArrowDown") onstep(1);
  else if (ev.key === "k" || ev.key === "ArrowUp") onstep(-1);
  else return;
  ev.preventDefault();
};
</script>

<svelte:window onkeydown={keys} />

{#snippet value(field, v, text, extra = "")}
  <button
    type="button"
    class="value min-w-0 cursor-pointer [-webkit-touch-callout:none] truncate text-start focus-visible:rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {extra}"
    title="Show only {text}. Alt-click to exclude it, right-click for more."
    onclick={(ev) => pick(ev, field, v)}
    oncontextmenu={(ev) => more(ev, field, v, text)}
    {@attach hold((ev) => more(ev, field, v, text))}
  >{text}</button>
{/snippet}

{#snippet item(label, body)}
  <div class="kv items-start py-1.5 text-[13px]">
    <dt class="text-muted-foreground">{label}</dt>
    <dd class="flex min-w-0 flex-col items-start leading-[18px]">{@render body()}</dd>
  </div>
{/snippet}

<Drawer bind:open docked title={e ? eventName(e) : "Event"} description={e ? `${shortFmt.format(new Date(e.ts))}, ${ago(e.ts)}` : ""} titleClass="text-pretty">
  {#snippet actions()}
    {#if onstep}
      <Button size="sm" icon variant="ghost" aria-label="Previous event" title="Previous event, K" onclick={() => onstep(-1)}><Icon name="up" size={15} /></Button>
      <Button size="sm" icon variant="ghost" aria-label="Next event" title="Next event, J" onclick={() => onstep(1)}><Icon name="down" size={15} /></Button>
    {/if}
  {/snippet}
  {#if missing}
    <p class="py-8 text-center text-sm text-muted-foreground">This event is past its retention period and was deleted.</p>
  {:else if !e}
    <div class="flex flex-col gap-3" aria-busy="true" aria-label="Loading event">
      {#each [0, 1, 2, 3] as i (i)}<div class="h-10 rounded-md bg-muted/60"></div>{/each}
    </div>
  {:else}
    <div class="flex flex-col gap-6">
      <section aria-label="Outcome and scores" class="flex flex-col gap-4">
        <div class="flex flex-col gap-1">
          <span class="text-base {policy[1]}">{policy[0]}</span>
          <span class="text-[13px] text-pretty text-muted-foreground">
            {#if e.rule}
              By the rule {@render value("rule", e.rule, rules[e.rule] ?? valueLabel("rule", e.rule), "text-foreground")}
            {:else if e.outcome === "pass"}
              No rule matched, so Cap allowed it by default.
            {:else}
              Cap's built-in checks decided this.
            {/if}
            {#if e.reason && e.outcome !== "pass" && !eventName(e).toLowerCase().includes(reasonLabel(e.reason).toLowerCase())}
              <span class="block">Because of {reasonLabel(e.reason).replace(/^\p{Lu}\p{Ll}/u, (c) => c.toLowerCase())}</span>
            {/if}
          </span>
        </div>
        <dl class="grid grid-cols-3 gap-3">
          {#each scores as [label, v, hint] (label)}
            <div class="flex flex-col gap-0.5" title={hint}>
              <dt class="text-xs text-muted-foreground">{label}</dt>
              <dd class="flex items-baseline gap-1.5">
                <span class="text-xl tabular-nums {scoreTone(v ?? null)}">{v ?? "None"}</span>
                {#if v != null}<span class="text-xs {riskLevel(v)[2]}">{riskLevel(v)[1]}</span>{/if}
              </dd>
            </div>
          {/each}
        </dl>
      </section>

      <section aria-labelledby="xd-signals">
        <div class="flex items-center gap-2 pb-1.5">
          <h3 id="xd-signals" class="text-sm font-semibold">Signals</h3>
          <span class="text-xs text-muted-foreground tabular-nums">{signals.length || ""}</span>
        </div>
        {#if signals.length}
          <ul class="flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
            {#each signals as f (f)}
              <li>{@render value(f.startsWith("signal:") ? "signal" : "flag", f.startsWith("signal:") ? f.slice(7) : f, signalName(f))}</li>
            {/each}
          </ul>
        {:else}
          <p class="text-[13px] text-muted-foreground">No risk signals fired on this event.</p>
        {/if}
      </section>

      <section aria-labelledby="xd-user">
        <div class="flex items-center gap-2 pb-1.5">
          <h3 id="xd-user" class="text-sm font-semibold">User</h3>
          {#if e.account}<a href={pageHref(`/keys/${siteKey}/users/${encodeURIComponent(e.account)}`)} class="ms-auto rounded-sm text-[13px] text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">Open user</a>{/if}
        </div>
        {#if e.account}
          <div class="flex items-center gap-2.5 py-1">
            <Avatar text={user} account={e.account} />
            <span class="flex min-w-0 flex-col leading-[18px]">
              {@render value("account", e.account, user, "text-[13px] font-medium")}
              <span class="text-xs text-muted-foreground tabular-nums">{e.account}</span>
            </span>
          </div>
        {:else}
          <p class="text-[13px] text-muted-foreground">No user was attached to this event.</p>
        {/if}
        <dl class="mt-1">
          {#snippet act()}{@render value("action", e.action, valueLabel("action", e.action))}{/snippet}
          {#if e.action}{@render item("Event", act)}{/if}
          {#if e.lists?.length}
            {#snippet lists()}<span>{e.lists.map((l) => l.name).join(", ")}</span>{/snippet}
            {@render item("Lists", lists)}
          {/if}
        </dl>
      </section>

      <section aria-labelledby="xd-device">
        <div class="flex items-center gap-2 pb-1.5">
          <h3 id="xd-device" class="text-sm font-semibold">Device</h3>
          {#if e.fp}<a href={pageHref(`/keys/${siteKey}/devices/${encodeURIComponent(e.fp)}`)} class="ms-auto rounded-sm text-[13px] text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">Open device</a>{/if}
        </div>
        <dl>
          {#snippet browser()}
            {#if e.browser}{@render value("browser", e.browser, `${e.browser}${e.os ? ` on ${e.os}` : ""}`)}{:else}<span class="text-muted-foreground">Unknown browser</span>{/if}
          {/snippet}
          {@render item("Browser", browser)}
          {#snippet fp()}{@render value("fp", e.fp, valueLabel("fp", e.fp))}{/snippet}
          {#if e.fp}{@render item("Pawprint", fp)}{/if}
          {#snippet platform()}{@render value("platform", e.platform, e.platform)}{/snippet}
          {#if e.platform}{@render item("Device type", platform)}{/if}
          {#snippet lang()}{@render value("lang", e.lang, valueLabel("lang", e.lang))}{/snippet}
          {#if e.lang}{@render item("Language", lang)}{/if}
          {#snippet ua()}<span class="text-xs break-all text-muted-foreground">{e.ua}</span>{/snippet}
          {#if e.ua}{@render item("User agent", ua)}{/if}
        </dl>
      </section>

      <section aria-labelledby="xd-network">
        <div class="flex items-center gap-2 pb-1.5">
          <h3 id="xd-network" class="text-sm font-semibold">Location and network</h3>
          {#if e.ip}<a href={pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(e.ip)}`)} class="ms-auto rounded-sm text-[13px] text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">Open IP</a>{/if}
        </div>
        <dl>
          {#snippet country()}
            <span class="flex items-center gap-2">
              {#if flagUrl(e.country)}<img src={flagUrl(e.country)} alt="" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" width="16" height="12" />{/if}
              {@render value("country", e.country, countryName(e.country) || e.country)}
              {#if e.city}<span class="text-muted-foreground">{e.city}</span>{/if}
            </span>
          {/snippet}
          {#if e.country}{@render item("Location", country)}{/if}
          {#snippet ip()}{@render value("ip", e.ip, e.ip, "tabular-nums")}{/snippet}
          {#if e.ip}{@render item("IP", ip)}{/if}
          {#snippet isp()}{@render value("asn_org", e.asn_org, e.asn_org)}{/snippet}
          {#if e.asn_org}{@render item("ISP", isp)}{/if}
          {#snippet asn()}{@render value("asn", e.asn, `AS${e.asn}`, "tabular-nums")}{/snippet}
          {#if e.asn}{@render item("ASN", asn)}{/if}
        </dl>
      </section>

      <section aria-labelledby="xd-raw">
        <div class="flex items-center gap-2 pb-1.5">
          <h3 id="xd-raw" class="text-sm font-semibold">Raw fields</h3>
          <span class="ms-auto flex items-center gap-1">
            <CopyButton text={JSON.stringify(e, null, 2)} label="Copy as JSON" />
            <Button size="sm" variant="ghost" aria-expanded={showRaw} onclick={() => (showRaw = !showRaw)}>{showRaw ? "Hide" : "Show"} {raw.length + 1} fields</Button>
          </span>
        </div>
        {#if showRaw}
          <dl class="flex flex-col">
            {#each raw as [k, v] (k)}
              <div class="kv border-b border-border/60 py-1.5 text-xs last:border-0">
                <dt class="truncate text-muted-foreground" title={FIELD_LABELS[k] ?? k}>{k}</dt>
                <dd class="break-all tabular-nums">{k === "ts" ? `${v}, ${fullFmt.format(new Date(v))}` : k === "solve_ms" ? latency(v) : String(v)}</dd>
              </div>
            {/each}
            <div class="kv py-1.5 text-xs">
              <dt class="text-muted-foreground">flags</dt>
              <dd class="flex flex-col break-all">
                {#each e.flags ?? [] as f (f)}<span>{f}</span>{:else}<span class="text-muted-foreground">None</span>{/each}
              </dd>
            </div>
          </dl>
        {/if}
      </section>
    </div>
  {/if}
</Drawer>

<ValueMenu
  bind:target={menu}
  {siteKey}
  onfilter={(field, v, neg) => onfilter?.(field, v, neg)}
/>

<style>
  .kv {
    display: grid;
    grid-template-columns: 7.5rem minmax(0, 1fr);
    gap: 0.75rem;
  }

  .value {
    padding-bottom: 2px;
    background-image: linear-gradient(
      to right,
      color-mix(in oklab, currentColor 40%, transparent) 50%,
      transparent 0
    );
    background-position: left bottom;
    background-repeat: repeat-x;
    background-size: 3px 1px;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }

  @media (hover: hover) {
    .value:hover {
      background-image: linear-gradient(
        color-mix(in oklab, currentColor 60%, transparent),
        color-mix(in oklab, currentColor 60%, transparent)
      );
    }
  }
</style>
