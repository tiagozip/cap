<script>
import { Slider, Switch } from "../../components/cap/index.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { actionOf } from "./defaults.js";

let { id, form = $bindable() } = $props();
const action = $derived(actionOf(form, id));
</script>

{#snippet toggle(id, label, checked, set, hint)}
  <div class="flex min-h-10 items-center justify-between gap-6">
    <label for={id} class="min-w-0 text-sm" title={hint}>{label}</label>
    <Switch {id} {label} bind:checked={() => checked, set} />
  </div>
{/snippet}

{#if id === "behavior"}
  <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
    <span>{action === "block" ? "Block" : "Flag"} when Cap is this sure</span>
    <span class="flex w-full items-center gap-3 sm:w-56">
      <Slider bind:value={form.threshold} min={0.4} max={1} step={0.05} size="sm" thumbLabel="{action === 'block' ? 'Block' : 'Flag'} when Cap is this sure" />
      <output class="w-9 shrink-0 text-end tabular-nums">{Math.round(form.threshold * 100)}%</output>
    </span>
  </div>
  {@render toggle("defWeak", "Count weak signals", form.strict, (v) => (form.strict = v), "Can catch people using voice control")}
  <Unfold open={action === "block"}>{@render toggle("defPress", "Require a click or key press", form.requireInteraction, (v) => (form.requireInteraction = v), "Leave off for invisible widgets")}</Unfold>
{:else}
  <Unfold open={action === "block"}>{@render toggle("defAgentsAll", "Block unconfirmed agents too", form.agents === "all", (v) => (form.agents = v ? "all" : "identified"))}</Unfold>
  {@render toggle("defSigned", "Allow agents that sign their requests", form.signedAgents, (v) => (form.signedAgents = v))}
{/if}
