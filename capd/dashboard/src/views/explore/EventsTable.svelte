<script>
import { pawName } from "../../../../src/policy/pawname.js";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Checkbox, Table } from "../../components/cap/index.js";
import ScoreRing from "../../components/cap/ScoreRing.svelte";
import Icon from "../../components/Icon.svelte";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { fullFmt, latency } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import Avatar from "../accounts/Avatar.svelte";
import Peek from "../accounts/Peek.svelte";
import { deviceName } from "../accounts/profile.js";
import { accountsOn } from "../keyTabs.js";
import {
  CHANGE_FLAGS,
  COLUMNS,
  eventName,
  isSignal,
  POLICY,
  scoreTone,
  signalName,
  valueLabel,
} from "./fields.js";
import { hold } from "./hold.js";
import ValueMenu from "./ValueMenu.svelte";

let {
  rows,
  columns,
  siteKey,
  rules = {},
  busy = false,
  onfilter,
  onopen,
  picked,
  pageState = "none",
  onpick,
  onpickpage,
} = $props();

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const day = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const dayFmt = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const dayOf = (ts) => new Date(ts).toDateString();
const ACTION_ICONS = {
  login: "login",
  signup: "user",
  transaction: "package",
  logout: "logout",
  otp_request: "inbox",
  password_change: "lock",
  email_change: "lock",
  phone_change: "lock",
  mfa_change: "lock",
  recovery: "lock",
  oauth_link: "link",
  challenge: "radar",
  redeem: "check",
  siteverify: "key",
};
const tile = (e) => {
  if (e.outcome === "block") return ["ban", "text-destructive"];
  if (e.outcome === "challenge") return ["shield", "text-warning-ink"];
  if (e.outcome === "limit") return ["hourglass", "text-violet"];
  const kind = e.type === "account" ? (e.action ?? "").split(":")[0] : e.type;
  return [
    ACTION_ICONS[kind] ?? "events",
    e.outcome === "fail" ? "text-faint-foreground" : "text-muted-foreground",
  ];
};

let menu = $state(null);

const pick = (ev, field, value) => onfilter(field, value, ev.altKey);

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

const openRow = (ev, id) => {
  if (
    ev.target.closest("button, a, input, [data-pick]") ||
    getSelection()?.toString()
  )
    return;
  onopen(id);
};

const lowerFirst = (s) =>
  /^\p{Lu}\p{Ll}/u.test(s) ? `${s[0].toLowerCase()}${s.slice(1)}` : s;

const WIDE = new Set(["event", "ua"]);
const filled = (id, e) => {
  if (id === "location") return !!e.country;
  if (id === "signals")
    return (e.flags ?? []).some(
      (f) =>
        isSignal(f) &&
        !(columns.includes("changes") && CHANGE_FLAGS.includes(f)),
    );
  if (id === "changes")
    return (e.flags ?? []).some((f) => CHANGE_FLAGS.includes(f));
  if (id === "lists") return !!e.lists?.length;
  return true;
};
const shown = $derived(
  columns.filter(
    (id) => id === "event" || !rows.length || rows.some((e) => filled(id, e)),
  ),
);
const has = (id) => shown.includes(id);
const foldDevice = $derived(has("user") && has("device"));
const foldConn = $derived(has("location") && has("connection"));
const foldPhone = $derived(has("event"));
const PHONE_HIDE = new Set([
  "time",
  "policy",
  "scores",
  "user",
  "location",
  "connection",
  "device",
  "signals",
  "changes",
  "lists",
]);
const dense = $derived(shown.length > 7);
const colClass = (id) =>
  [
    WIDE.has(id) ? "" : "w-px",
    id === "device" && foldDevice
      ? dense
        ? "@max-[1279px]:hidden"
        : "@max-[1099px]:hidden"
      : "",
    id === "connection" && foldConn
      ? dense
        ? "@max-[1279px]:hidden"
        : "@max-[1099px]:hidden"
      : "",
    foldPhone && PHONE_HIDE.has(id)
      ? id === "scores"
        ? "@max-[479px]:hidden"
        : "@max-[639px]:hidden"
      : "",
    id === "event" && foldPhone ? "@max-[639px]:ps-5!" : "",
    id === "signals" && dense ? "@max-[1099px]:hidden" : "",
    id === "location" && foldPhone ? "@max-[759px]:hidden" : "",
  ].join(" ");
const risk = (e) =>
  [
    ["Takeover", e.risk_ato],
    ["Abuse", e.risk_abuse],
    ["Bot", e.score == null ? null : Math.round(e.score * 100)],
  ]
    .filter(([, v]) => v != null)
    .reduce((a, b) => (b[1] > a[1] ? b : a), ["", null]);
let anchor = null;
let shift = false;
const pickFrom = (i, on) => {
  const from = shift && anchor != null && rows[anchor] ? anchor : i;
  const [lo, hi] = from < i ? [from, i] : [i, from];
  for (const row of rows.slice(lo, hi + 1)) onpick(((row) => row.id)(row), on);
  anchor = i;
  shift = false;
};
</script>

{#snippet filterable(field, value, text, extra = "", props = {})}
  <button
    {...props}
    type="button"
    class="value min-w-0 cursor-pointer [-webkit-touch-callout:none] truncate text-start focus-visible:rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {extra}"
    title={props["data-slot"] ? undefined : `Show only ${text}. Alt-click to exclude it, right-click for more.`}
    onclick={(ev) => pick(ev, field, value)}
    oncontextmenu={(ev) => more(ev, field, value, text)}
    {@attach hold((ev) => more(ev, field, value, text))}
  >{text}</button>
{/snippet}

{#snippet peek(kind, field, value, text, extra)}
  {#if accountsOn(siteKey)}
    <Peek {kind} {value}>
      {#snippet children(props)}{@render filterable(field, value, text, extra, props)}{/snippet}
    </Peek>
  {:else}
    {@render filterable(field, value, text, extra)}
  {/if}
{/snippet}

{#snippet ipLink(e)}{@render peek("ip", "ip", e.ip, e.ip, "max-w-40 tabular-nums")}{/snippet}

{#snippet stack(top, bottom)}
  <span class="flex min-w-0 flex-col items-start leading-[18px]">
    {@render top()}
    {#if bottom}<span class="flex max-w-full text-xs leading-4 text-muted-foreground">{@render bottom()}</span>{/if}
  </span>
{/snippet}

{#snippet cell(id, e)}
  {#if id === "time"}
    <span class="whitespace-nowrap text-muted-foreground tabular-nums" title={fullFmt.format(new Date(e.ts))}>{clock.format(new Date(e.ts))}</span>
  {:else if id === "policy"}
    {@const p = POLICY[e.outcome] ?? [e.outcome, "text-foreground"]}
    {#snippet top()}{@render filterable("outcome", e.outcome, p[0], p[1])}{/snippet}
    {#snippet bottom()}
      {#if e.rule}
        {@render filterable("rule", e.rule, rules[e.rule] ?? valueLabel("rule", e.rule), "max-w-24 @min-[1100px]:max-w-48")}
      {:else}
        <span title="No rule matched. Cap's built-in checks decided this.">Built-in checks</span>
      {/if}
    {/snippet}
    {@render stack(top, e.rule || (e.type === "account" && e.outcome !== "pass") ? bottom : null)}
  {:else if id === "scores"}
    {@const [top, v] = risk(e)}
    {#if v != null}
      <span class="flex" title="Takeover {e.risk_ato ?? 'none'}, abuse {e.risk_abuse ?? 'none'}, bot {e.score == null ? 'none' : Math.round(e.score * 100)}"><ScoreRing value={v} label={top} size="sm" /></span>
    {/if}
  {:else if id === "event"}
    {@const [icon, tone] = tile(e)}
    {@const sigs = has("signals") && dense ? (e.flags ?? []).filter((f) => isSignal(f) && !(has("changes") && CHANGE_FLAGS.includes(f))) : []}
    <span class="flex min-w-0 items-center gap-2">
    <span class="flex size-4 shrink-0 items-center justify-center max-sm:hidden {tone}" aria-hidden="true"><Icon name={icon} size={14} stroke={2.25} /></span>
    <span class="flex min-w-0 flex-1 flex-col">
    <button
      type="button"
      class="line-clamp-2 w-full min-w-0 cursor-pointer rounded-sm text-start leading-[18px] text-pretty outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline"
      title={eventName(e)}
      onclick={() => onopen(e.id)}
    >{eventName(e)}</button>
    {#if sigs.length}
      <span class="hidden min-w-0 text-xs leading-4 text-muted-foreground @max-[1099px]:flex @max-[639px]:hidden" title={sigs.map(signalName).join(", ")}>
        <span class="truncate">{sigs.map((f, i) => (i ? lowerFirst(signalName(f)) : signalName(f))).join(", ")}</span>
      </span>
    {/if}
    {#if foldPhone}
      {@const p = POLICY[e.outcome] ?? [e.outcome, ""]}
      {@const line = [e.account ? (accountLabels[e.account] ?? "Unknown user") : null, clock.format(new Date(e.ts))].filter(Boolean).join(", ")}
      <span class="hidden min-w-0 text-xs leading-4 text-muted-foreground tabular-nums @max-[639px]:flex" title="{p[0]}, {line}">
        <span class="truncate"><span class={p[1]}>{p[0]}</span>, {line}</span>
      </span>
    {/if}
    </span>
    </span>
  {:else if id === "user"}
    {#if e.account}
      {@const name = accountLabels[e.account] ?? "Unknown user"}
      <span class="flex min-w-0 items-center gap-2">
        <Avatar text={accountLabels[e.account]} account={e.account} />
        <span class="flex min-w-0 flex-col items-start leading-[18px]">
          {@render peek("user", "account", e.account, name, "max-w-48")}
          {#if foldDevice && (e.browser || e.fp)}
            <span class="hidden max-w-48 text-xs leading-4 text-muted-foreground {dense ? '@max-[1279px]:flex' : '@max-[1099px]:flex'}">{@render filterable(e.browser ? "browser" : "fp", e.browser || e.fp, e.browser ? deviceName(e) : pawName(e.fp))}</span>
          {/if}
        </span>
      </span>
    {:else if foldDevice && (e.browser || e.fp)}
      <span class="hidden min-w-0 {dense ? '@max-[1279px]:flex' : '@max-[1099px]:flex'}">{@render filterable(e.browser ? "browser" : "fp", e.browser || e.fp, e.browser ? deviceName(e) : pawName(e.fp), "max-w-40")}</span>
    {/if}
  {:else if id === "location"}
    {#if e.country}
      <span class="flex min-w-0 items-start gap-2.5">
        {#if flagUrl(e.country)}
          <img src={flagUrl(e.country)} alt="" class="mt-px size-5 shrink-0 rounded-full object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" width="20" height="20" />
        {/if}
        {#snippet top()}{@render filterable("country", e.country, countryName(e.country) || e.country, "max-w-32")}{/snippet}
        {#snippet bottom()}
          {#if e.city}<span class="flex min-w-0 {foldConn && e.ip ? (dense ? "@max-[1279px]:hidden" : "@max-[1099px]:hidden") : ''}">{@render filterable("city", e.city, e.city, "max-w-32")}</span>{/if}
          {#if foldConn && e.ip}<span class="hidden min-w-0 {dense ? '@max-[1279px]:flex' : '@max-[1099px]:flex'}">{@render ipLink(e)}</span>{/if}
        {/snippet}
        {@render stack(top, e.city || (foldConn && e.ip) ? bottom : null)}
      </span>
    {:else if foldConn && e.ip}
      <span class="hidden min-w-0 {dense ? '@max-[1279px]:flex' : '@max-[1099px]:flex'}">{@render ipLink(e)}</span>
    {/if}
  {:else if id === "connection"}
    {#if e.asn_org || e.ip}
      {#snippet ip()}{@render ipLink(e)}{/snippet}
      {#snippet top()}
        {#if e.asn_org}{@render filterable("asn_org", e.asn_org, e.asn_org, "max-w-40")}{:else}{@render ipLink(e)}{/if}
      {/snippet}
      {@render stack(top, e.asn_org && e.ip ? ip : null)}
    {/if}
  {:else if id === "device"}
    {#if e.browser || e.fp}
      {#snippet top()}
        {#if e.browser}
          {@render filterable("browser", e.browser, deviceName(e), "max-w-40")}
        {:else}
          <span class="text-muted-foreground">Unknown browser</span>
        {/if}
      {/snippet}
      {#snippet bottom()}{@render filterable("fp", e.fp, pawName(e.fp))}{/snippet}
      {@render stack(top, e.fp ? bottom : null)}
    {/if}
  {:else if id === "lists"}
    {#if e.lists?.length}
      {@const names = e.lists.map((l) => l.name)}
      {#snippet top()}<span class="max-w-32 truncate" title={names.join(", ")}>{names[0]}</span>{/snippet}
      {#snippet bottom()}<span title={names.join(", ")}>and {names.length - 1} more</span>{/snippet}
      {@render stack(top, names.length > 1 ? bottom : null)}
    {/if}
  {:else if id === "changes"}
    {@const changed = (e.flags ?? []).filter((f) => CHANGE_FLAGS.includes(f))}
    {#if changed.length}
      <span class="block max-w-40 truncate" title={changed.map(signalName).join(", ")}>{changed.map((f, i) => (i ? lowerFirst(signalName(f)) : signalName(f))).join(", ")}</span>
    {/if}
  {:else if id === "signals"}
    {@const list = (e.flags ?? []).filter((f) => isSignal(f) && !(columns.includes("changes") && CHANGE_FLAGS.includes(f)))}
    {#if list.length}
      {@const all = list.map(signalName).join(", ")}
      {@const field = (f) => (f.startsWith("signal:") ? "signal" : "flag")}
      {@const raw = (f) => (f.startsWith("signal:") ? f.slice(7) : f)}
      {#snippet top()}
        <span class="flex max-w-40 min-w-0" title={all}>{@render filterable(field(list[0]), raw(list[0]), signalName(list[0]))}</span>
      {/snippet}
      {#snippet bottom()}
        {@const fits = list.length === 2 || signalName(list[1]).length + `${list.length - 2}`.length <= 17}
        <span class="flex max-w-40 min-w-0 gap-1 whitespace-nowrap" title={all}>
          {#if fits}
            {@render filterable(field(list[1]), raw(list[1]), lowerFirst(signalName(list[1])))}
            {#if list.length > 2}<span class="shrink-0">and {list.length - 2} more</span>{/if}
          {:else}
            <span class="shrink-0">and {list.length - 1} more</span>
          {/if}
        </span>
      {/snippet}
      {@render stack(top, list.length > 1 ? bottom : null)}
    {/if}
  {:else if id === "solve"}
    <span class="tabular-nums">{e.solve_ms ? latency(e.solve_ms) : ""}</span>
  {:else if COLUMNS[id]?.field}
    {@const f = COLUMNS[id].field}
    {#if f === "agent" && e.agent}
      <span class="flex min-w-0 items-center gap-2"><AgentIcon id={e.agent} size={14} />{@render filterable(f, e[f], valueLabel(f, e[f]), "max-w-64")}</span>
    {:else if e[f] != null && e[f] !== ""}
      {@render filterable(f, e[f], valueLabel(f, e[f]), "max-w-64")}
    {/if}
  {/if}
{/snippet}

<Table class="ex-table transition-opacity duration-200 {busy ? 'opacity-60' : ''}">
  <TableHeader class="max-sm:hidden">
    <TableRow>
      {#if onpick}
        <TableHead class="w-px pe-0 max-sm:hidden">
          <Checkbox label="Select every event on this page" disabled={!rows.length} checked={pageState === "all"} indeterminate={pageState === "some"} onchange={onpickpage} />
        </TableHead>
      {/if}
      {#each shown as id (id)}
        <TableHead class="{WIDE.has(id) ? 'w-full' : ''} {colClass(id)}" title={COLUMNS[id]?.title}>
          {#if id === "scores"}<span title="The highest of the takeover, abuse and bot scores">Risk</span>{:else}{COLUMNS[id]?.label ?? id}{/if}
        </TableHead>
      {/each}
    </TableRow>
  </TableHeader>
  <TableBody aria-busy={busy}>
    {#each rows as e, i (e.id)}
      {#if !i || dayOf(rows[i - 1].ts) !== dayOf(e.ts)}
        <TableRow class="ex-day bg-muted/50 [@media(hover:hover)]:hover:bg-muted/50"><TableCell colspan={shown.length + (onpick ? 1 : 0)} class="text-xs font-medium text-muted-foreground">{dayFmt.format(new Date(e.ts))}</TableCell></TableRow>
      {/if}
      <TableRow class="cursor-pointer {onpick && picked(e.id) ? 'bg-nav-active' : ''}" onclick={(ev) => openRow(ev, e.id)}>
        {#if onpick}
          <TableCell class="pe-0 max-sm:hidden" data-pick onclickcapture={(ev) => (shift = ev.shiftKey)}>
            <Checkbox label="Select {eventName(e)}" checked={picked(e.id)} onchange={(on) => pickFrom(i, on)} />
          </TableCell>
        {/if}
        {#each shown as id (id)}
          <TableCell class="{WIDE.has(id) ? 'max-w-0 min-w-36' : ''} {colClass(id)}">{@render cell(id, e)}</TableCell>
        {/each}
      </TableRow>
    {/each}
  </TableBody>
</Table>

<ValueMenu bind:target={menu} {siteKey} {onfilter} />

<style>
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
