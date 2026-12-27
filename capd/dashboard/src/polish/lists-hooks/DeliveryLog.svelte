<script>
import { Button, Empty, Segmented, Table } from "../../components/cap/index.js";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { ago, fullFmt, latency } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { DELIVERY_LABELS } from "./conditions.js";

let { rows, testing = false, ontest, onevent, onresend } = $props();

let resending = $state(null);

let show = $state("all");

const failures = $derived(rows.filter((d) => !d.ok));
const visible = $derived(
  show === "failed" && failures.length ? failures : rows,
);
const keyOf = (d) => `${d.at}:${d.attempt}:${d.event}`;
</script>

{#if rows.length}
  <div class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-3">
      <p class="text-sm text-muted-foreground tabular-nums">
        {failures.length ? `${nf.format(failures.length)} of the last ${nf.format(rows.length)} failed` : `The last ${nf.format(rows.length)} all arrived`}
      </p>
      {#if failures.length}
        <Segmented
          size="sm"
          label="Show deliveries"
          bind:value={show}
          options={[["all", "All"], ["failed", `Failed ${nf.format(failures.length)}`]]}
        />
      {/if}
    </div>

    <div class="dl-wrap -mx-1 {rows.length > 8 ? 'h-[min(24rem,50dvh)]' : ''} max-h-[min(24rem,50dvh)] overflow-y-auto px-1">
      <Table class="cap-inline">
        <TableHeader>
          <TableRow>
            <TableHead class="w-24">When</TableHead>
            <TableHead>Result</TableHead>
            <TableHead class="w-44 max-sm:hidden">Event</TableHead>
            <TableHead class="w-28 text-end">Took</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {#each visible as d (keyOf(d))}
            <TableRow>
              <TableCell class="whitespace-nowrap text-muted-foreground tabular-nums" title={fullFmt.format(d.at)}>{Date.now() - d.at < 5000 ? "Just now" : ago(d.at)}</TableCell>
              <TableCell class="whitespace-nowrap" title={d.ok ? undefined : d.error || undefined}>
                <span class={d.ok ? "" : "font-medium text-destructive"}>{d.ok ? `${d.status}` : d.status ? `HTTP ${d.status}` : "No answer"}</span>
                {#if d.attempt > 0}<span class="ms-1.5 text-xs text-muted-foreground">retry {d.attempt}</span>{/if}
                {#if !d.ok && d.error}<span class="block max-w-64 text-xs whitespace-normal text-muted-foreground">{d.error}</span>{/if}
              </TableCell>
              <TableCell class="max-w-40 max-sm:hidden">
                {#if d.kind === "cap.test" || d.event === "test"}
                  <span class="text-xs text-muted-foreground">Test message</span>
                {:else if d.kind === "cap.digest"}
                  <span class="text-xs text-muted-foreground tabular-nums">Summary of {nf.format(d.count ?? 0)}</span>
                {:else if d.event}
                  <button
                    type="button"
                    class="block max-w-full cursor-pointer truncate rounded-sm font-mono text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline"
                    title="Open event {d.event}"
                    onclick={() => onevent(d.event)}
                  >{d.event}</button>
                {:else if DELIVERY_LABELS[d.kind]}
                  <span class="text-xs text-muted-foreground">{DELIVERY_LABELS[d.kind]}</span>
                {/if}
              </TableCell>
              <TableCell class="text-end">
                <span class="flex items-center justify-end gap-2">
                  {#if !d.ok && d.event && d.event !== "test"}
                    <button
                      type="button"
                      class="cursor-pointer rounded-sm text-xs text-muted-foreground underline decoration-border underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [@media(hover:hover)]:hover:text-foreground"
                      disabled={resending === d.event}
                      onclick={async () => {
                        resending = d.event;
                        await onresend(d.event);
                        resending = null;
                      }}
                    >{resending === d.event ? "Sending" : "Resend"}</button>
                  {/if}
                  <span class="w-12 tabular-nums">{latency(d.ms)}</span>
                </span>
              </TableCell>
            </TableRow>
          {/each}
        </TableBody>
      </Table>
    </div>
  </div>
{:else}
  <Empty art="webhooks" class="py-4" title="Nothing sent yet">
    Send a test to check that your server answers.
    {#snippet action()}
      <Button size="sm" disabled={testing} onclick={ontest}>
        Send test
      </Button>
    {/snippet}
  </Empty>
{/if}

<style>
  .dl-wrap :global([data-slot="table-header"]) {
    background: transparent;
  }

  .dl-wrap :global([data-slot="table-head"]) {
    height: 2rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
  }

  .dl-wrap :global([data-slot="table-cell"]) {
    height: 2.5rem;
  }
</style>
