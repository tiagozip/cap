<script>
import {
  Button,
  DurationItems,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuSub,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { api } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { navigate, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { DECISIONS, runHref } from "./agent.js";
import { forgetAnswers } from "./answers.js";
import { applyBlocks, DURATIONS, openBlock } from "./blocking.svelte.js";
import { clusterTargets } from "./clusters.js";
import { isFlagged, setFlag } from "./flags.svelte.js";
import { keep } from "./place.js";
import { downloadJson, drill, profilePath, RANGES } from "./profile.js";
import { rangeIn } from "./range.svelte.js";
import { forgetAll } from "./trust.js";

let {
  siteKey,
  kind,
  id,
  name,
  data,
  block,
  explore,
  decide = null,
  keys = false,
  href = null,
  onchange,
  onlist,
  onnetwork,
  onerased,
} = $props();

const KEYS = { allow: "S", challenge: "C", block: "B" };

let busy = $state(false);
let noting = false;
const cluster = $derived(kind === "cluster" && data);
const targets = $derived(
  cluster ? clusterTargets(cluster) : [{ kind, value: id }],
);
const called = $derived(
  cluster ? `all ${nf.format(cluster.size)} users` : name,
);
const verdict = $derived(data?.review?.verdict);
const safe = $derived(block ? block.action === "allow" : verdict === "legit");
const trusted = $derived(
  (data?.trust?.networks.length ?? 0) + (data?.trust?.browsers.length ?? 0),
);
const covers = $derived(
  decide?.count ? `All ${nf.format(decide.count)} users` : null,
);
const flagTargets = $derived.by(() => {
  if (decide?.count)
    return decide.users.map((value) => ({ kind: "user", value }));
  return cluster ? targets.filter((t) => t.kind === "user") : targets;
});
const seenUsers = $derived(
  new Map(
    (cluster ? cluster.nodes.users : (data?.accounts ?? [])).map((a) => [
      a.account,
      a,
    ]),
  ),
);
const flagged = $derived.by(() => {
  if (!cluster && !decide?.count) return isFlagged(siteKey, data, targets[0]);
  const seen = flagTargets.filter((t) => seenUsers.has(t.value));
  return (
    seen.length > 0 &&
    seen.every((t) => isFlagged(siteKey, seenUsers.get(t.value), t))
  );
});
const toggleFlag = () =>
  setFlag(
    siteKey,
    flagTargets,
    !flagged,
    decide?.count ? `${nf.format(decide.count)} users` : called,
    onchange,
  );
const editable = $derived(
  !cluster && block && block.action !== "allow" ? block : null,
);

const start = (action) =>
  openBlock({
    siteKey,
    action,
    targets,
    name: called,
    linked: !!cluster,
    block: editable?.action === action ? block : undefined,
    onapplied: onchange,
  });
const unblock = () =>
  applyBlocks(
    siteKey,
    { action: "unblock", targets },
    { name: called, onapplied: onchange },
  );

const refocus = (e) => {
  if (!noting) return;
  noting = false;
  e.preventDefault();
  decide?.startNote();
};

const buttons = $derived.by(() => {
  if (decide) {
    return [
      ["allow", "shieldCheck", "Mark safe"],
      ["challenge", "passcode", "Ask for a code"],
      ["block", "ban", "Block"],
    ].map(([action, icon, text]) => ({
      action,
      icon,
      text,
      run: () => decide.press(action),
    }));
  }
  return [
    {
      action: "allow",
      icon: safe ? "shieldOff" : "shieldCheck",
      text: safe ? "Remove safe mark" : "Mark safe",
      run: () => (safe ? unblock() : start("allow")),
    },
    block?.action === "challenge"
      ? {
          action: "challenge",
          icon: "passcode",
          text: "Stop asking for a code",
          run: unblock,
        }
      : {
          action: "challenge",
          icon: "passcode",
          text: "Ask for a code",
          run: () => start("challenge"),
        },
    block?.action === "block"
      ? { action: "block", icon: "unlock", text: "Unblock", run: unblock }
      : {
          action: "block",
          icon: "ban",
          text: "Block",
          run: () => start("block"),
        },
  ];
});

const exportData = async () => {
  const r = await api("GET", `${profilePath(kind, id)}/export`);
  if (!r?.success) return toast(r?.error || "Couldn't export it", "error");
  const { success, ...rest } = r;
  downloadJson(`cap-${siteKey}-account-${id}.json`, rest);
  toast("Exported this account's data");
};

const erase = async () => {
  const ok = await confirm({
    title: "Delete this account's data?",
    message: `Cap deletes its counters, trusted networks and browsers, profile and account events for ${name}. This can't be undone. The site's own user record isn't touched.`,
    confirmText: "Delete account data",
    danger: true,
  });
  if (!ok) return;
  const path = profilePath(kind, id);
  const r = await api("DELETE", path);
  if (!r?.success) return toast(r?.error || "Couldn't delete it", "error");
  forgetAnswers();
  for (const id of [...RANGES.map((r) => r.id), rangeIn(RANGES)])
    keep(`${path}|${id}`, null);
  toast(`Deleted ${compact(r.events)} events and Cap's data for ${name}`);
  if (onerased) onerased();
  else navigate({ view: "key", siteKey, tab: "accounts" });
};
</script>

<div class="flex max-w-full min-w-0 items-center justify-end gap-1.5 {decide?.agent ? 'flex-wrap @4xl:flex-nowrap' : keys ? '' : 'flex-wrap @max-2xl:w-[100cqw] @max-2xl:justify-start @max-lg:flex-nowrap'}">
  {#if covers}<span class="me-auto min-w-0 pe-1.5 truncate text-[13px] text-muted-foreground tabular-nums">{covers}</span>{/if}
  {#if decide?.agent}
    <p class="me-auto flex min-w-0 grow basis-full items-start gap-2 pb-1 text-[13px]/[1.15rem] @4xl:basis-0 @4xl:pe-3 @4xl:pb-0" title={decide.agent.reason}>
      <Icon name="bot" size={15} class="mt-px shrink-0 text-muted-foreground" />
      <span class="@4xl:line-clamp-2"><a href={pageHref(runHref(siteKey, decide.agent.run, id))} class="rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" title="Show the agent's log">{DECISIONS[decide.agent.decision].name}</a> <span class="text-muted-foreground">– {decide.agent.reason}</span></span>
    </p>
  {/if}
  <Button needs="accounts" size="sm" variant="ghost" icon data-flag disabled={!data} aria-pressed={flagged} aria-label="Flag" title={`${flagged ? "Remove flag" : "Flag"}${keys ? " (F)" : ""}`} aria-keyshortcuts={keys ? "f" : undefined} onclick={toggleFlag}><Icon name="flag" size={15} fill={flagged ? "currentColor" : "none"} class={flagged ? "text-warning-ink" : ""} /></Button>
  {#each buttons as { action, icon, text, run } (action)}
    <Button needs="accounts" size="sm" class="@max-lg:px-2! {action === 'block' && icon === 'ban' ? 'text-destructive!' : ''}" data-decision={action} title={keys ? `${text} (${KEYS[action]})` : undefined} aria-keyshortcuts={keys ? KEYS[action].toLowerCase() : undefined} aria-label={covers ? `${text}, ${covers.toLowerCase()}` : undefined} disabled={busy || decide?.busy || (!decide && !data)} onclick={run}><Icon name={icon} size={14} class="@max-lg:hidden" />{text}</Button>
  {/each}
  <Menu width="w-64" align="end" onCloseAutoFocus={refocus}>
    {#snippet trigger(props)}
      <Button {...props} size="sm" icon disabled={!data} aria-label="More actions" title="More actions"><Icon name="more" size={16} /></Button>
    {/snippet}
    {#if decide}
      <MenuSub icon="shieldCheck" label="Mark safe for" width="w-40">
        <DurationItems options={DURATIONS} title="Mark safe for" verb="Mark safe" onpick={(length) => decide.press("allow", length)} />
      </MenuSub>
    {/if}
    {#if decide}<MenuItem needs="accounts" icon="edit" hint="N" onselect={() => (noting = true)}>{decide.note ? "Edit note" : "Add note"}</MenuItem>{/if}
    {#if editable && !decide}<MenuItem needs="accounts" icon="edit" onselect={() => start(editable.action)}>Change {editable.action === "challenge" ? "code requirement" : "block"}</MenuItem>{/if}
    {#if decide || editable}<MenuSeparator />{/if}
    {#if href}<MenuItem icon="leadsTo" {href} hint={keys ? "O" : undefined}>Open full page</MenuItem>{/if}
    <MenuItem icon="activity" onselect={() => drill(explore)}>Show events</MenuItem>
    {#if data?.network?.asn}<MenuItem icon="network" onselect={onnetwork}>Investigate AS{data.network.asn}</MenuItem>{/if}
    {#if !cluster}
      <MenuSeparator />
      <MenuItem needs="rules" icon="list" onselect={onlist}>Add to list</MenuItem>
    {/if}
    {#if kind === "user"}
      <MenuItem icon="download" onselect={exportData}>Export data</MenuItem>
      <MenuSeparator />
      {#if trusted}<MenuItem needs="accounts" icon="shieldOff" onselect={async () => (await forgetAll(siteKey, id, name)) && onchange()}>Forget trusted networks and browsers</MenuItem>{/if}
      <MenuItem needs="accounts" icon="trash" danger onselect={erase}>Delete data</MenuItem>
    {/if}
  </Menu>
</div>
