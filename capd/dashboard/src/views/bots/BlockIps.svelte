<script>
import {
  Button,
  Checkbox,
  Dialog,
  DurationPicker,
  toast,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { nf } from "../../lib/locale.js";
import { DURATIONS, expiresText } from "../accounts/blocking.svelte.js";
import { refresh } from "./BotSources.svelte";
import { isCarrier } from "./bots.js";
import { forget, read, scopeOf, sourcesPath } from "./sources.js";

let { bot, siteKey, range, custom, long, onclose } = $props();

const MOST = 1000;
const BLOCK_CAP = 10_000;
const base = `/keys/${siteKey}/bots/${bot.id}`;
const scope = scopeOf({ by: "ip", range, custom });
const checkbox = $props.id();

let open = $state(true);
let duration = $state("forever");
let skip = $state(true);
let found = $state.raw(null);
let busy = $state(false);
let error = $state("");

$effect(() => {
  if (open) return;
  const timer = setTimeout(onclose, 150);
  return () => clearTimeout(timer);
});

const readTop = async (by) => {
  const page = await read(sourcesPath(base, { ...scope, by, limit: MOST }));
  if (!Array.isArray(page?.rows)) throw new Error(page?.error);
  return page;
};

const load = async () => {
  error = "";
  try {
    const [ips, networks] = await Promise.all([
      readTop("ip"),
      readTop("network"),
    ]);
    const carriers = networks.rows
      .filter((r) => isCarrier({ asn: r.value, org: r.org }))
      .map((r) => r.org || `AS${r.value}`);
    const orgs = new Set(carriers);
    const fresh = ips.rows.filter((r) => !r.blocked);
    const onCarrier = (r) => orgs.has(r.org) || isCarrier(r);
    found = {
      carriers,
      complete: ips.rows.length >= ips.total,
      total: ips.total,
      blocked: ips.rows.length - fresh.length,
      shared: fresh.filter(onCarrier).map((r) => r.value),
      others: fresh.filter((r) => !onCarrier(r)).map((r) => r.value),
    };
  } catch (e) {
    error = e.message || "Couldn't load the IPs";
  }
};
load();

const skippable = $derived(
  !!found?.carriers.length && (!found.complete || found.shared.length > 0),
);
const skipping = $derived(skip && skippable);
const everything = $derived(!!found && !found.complete && !skipping);
const values = $derived(
  found ? [...found.others, ...(skipping ? [] : found.shared)] : [],
);
const count = $derived(
  everything ? Math.min(found.total - found.blocked, BLOCK_CAP) : values.length,
);
const amount = (n) => `${nf.format(n)} ${n === 1 ? "IP" : "IPs"}`;
const summary = $derived.by(() => {
  if (!found) return "";
  const parts = [`It used ${amount(found.total)} ${long}`];
  if (found.blocked) parts.push(`${nf.format(found.blocked)} already blocked`);
  return `${parts.join(", ")}.${!found.complete && skipping ? ` This blocks the busiest ${nf.format(values.length)}.` : ""}`;
});

const undo = async (changed) => {
  const fresh = changed.filter((c) => !c.previous).map((c) => c.value);
  const restore = changed.filter((c) => c.previous);
  const res = await api("POST", `${base}/blocks`, {
    by: "ip",
    action: "unblock",
    ...(fresh.length && { values: fresh }),
    ...(restore.length && { restore }),
  });
  forget();
  refresh();
  if (res?.success) toast.success("Block undone");
  else toast.error(res?.error || "Couldn't undo that, try again");
};

const block = async () => {
  if (busy || !count) return;
  busy = true;
  error = "";
  const seconds = Number(duration) || null;
  const res = await api("POST", `${base}/blocks`, {
    ...scope,
    action: "block",
    expires: seconds,
    ...(!everything && { values }),
  });
  busy = false;
  if (!res?.success) {
    error = res?.error || "Couldn't block them, try again";
    return;
  }
  forget();
  refresh();
  toast.success(`Blocked ${amount(res.applied)}`, {
    ...(seconds && {
      description: `Lasts ${expiresText({ expiresAt: Date.now() + seconds * 1000 })}`,
    }),
    ...(res.changed.length && {
      action: { label: "Undo", run: () => undo(res.changed) },
    }),
  });
  open = false;
};
</script>

<Dialog bind:open title="Block the IPs {bot.name} used">
  <p class="min-h-5 text-sm text-pretty text-muted-foreground tabular-nums" role="status">{summary}</p>
  {#if skippable}
    <label class="flex cursor-pointer items-start gap-2.5 text-sm" for={checkbox}>
      <span class="flex h-5 items-center"><Checkbox id={checkbox} bind:checked={skip} /></span>
      <span class="flex min-w-0 flex-col gap-0.5">
        <span>{found.complete ? `Skip ${amount(found.shared.length)} on mobile networks` : "Skip IPs on mobile networks"}</span>
        <span class="text-[13px] text-pretty text-muted-foreground">Many phones share each {found.carriers.slice(0, 3).join(" / ")} IP.</span>
      </span>
    </label>
  {/if}
  <div class="flex flex-col gap-1.5">
    <span class="text-sm font-medium">For</span>
    <DurationPicker as="segmented" label="How long" size="sm" class="w-full" bind:value={duration} options={DURATIONS} />
  </div>
  {#if error}<p class="text-sm text-destructive" role="alert">{error}</p>{/if}
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>Cancel</Button>
    {#if error && !found}
      <Button variant="primary" onclick={load}>Try again</Button>
    {:else}
      <Button variant="danger" aria-busy={busy || !found} disabled={!count} onclick={block}>{!found ? "Block IPs" : count ? `Block ${everything && count < BLOCK_CAP ? "up to " : ""}${amount(count)}` : "Nothing to block"}</Button>
    {/if}
  {/snippet}
</Dialog>
