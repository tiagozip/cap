<script>
import { api } from "../../lib/api.js";
import { compact } from "../../lib/format.js";

let {
  rule,
  siteKey,
  ready = true,
  ahead = [],
  behind = [],
  edits = 0,
} = $props();

const VERBS = {
  block: "Would have blocked",
  allow: "Would have allowed",
  challenge: "Would have asked for a code on",
  flag: "Would have flagged",
};
let data = $state(null);
let failed = $state("");
let loading = $state(false);
let seq = 0;

const focusId = $derived(rule.id ?? "draft-rule");
const payload = $derived(
  ready
    ? JSON.stringify({
        range: "7d",
        rules: [
          ...ahead,
          { ...rule, id: focusId, name: "This rule" },
          ...behind,
        ].map(({ stage, ...r }) => r),
      })
    : "",
);

$effect(() => {
  edits;
  const body = payload;
  if (!body) return;
  const mine = ++seq;
  loading = true;
  const timer = setTimeout(async () => {
    const res = await api(
      "POST",
      `/keys/${siteKey}/rules/backtest`,
      JSON.parse(body),
    );
    if (mine !== seq) return;
    loading = false;
    if (!res || res.error || res.success === false) {
      failed = res?.error || "Couldn't replay past account events.";
      return;
    }
    failed = "";
    data = res;
  }, 150);
  return () => clearTimeout(timer);
});

const focus = $derived(data?.rules.find((r) => r.id === focusId));
const skipped = $derived(
  [...new Set((focus?.skipped ?? []).map((s) => s.label.toLowerCase()))].join(
    " and ",
  ),
);
</script>

<section aria-label="What this rule would have done" aria-live="polite" aria-busy={loading}>
  <p class="rounded-lg border border-border bg-foreground/[0.03] px-3.5 py-2.5 text-sm text-pretty {ready ? '' : 'invisible'}">
    {#if failed}
      <span class="text-muted-foreground">{failed}</span>
    {:else if !data}
      &nbsp;
    {:else if !data.events}
      <span class="text-muted-foreground">No account events in the last 7 days.</span>
    {:else if !focus?.replayed}
      <span class="text-muted-foreground">Account events don't record {skipped || "these conditions"}.</span>
    {:else}
      {focus.enabled ? VERBS[focus.action] : "Would match"}
      <span class="font-medium tabular-nums">{compact(focus.enabled ? focus.decided : focus.matched)}</span>
      of {compact(data.events)} account events in the last 7 days{#if focus.enabled && focus.matched && !focus.decided}, but other rules decide first{/if}{#if skipped}, leaving out {skipped}{/if}
    {/if}
  </p>
</section>
