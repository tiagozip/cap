<script>
import { untrack } from "svelte";
import { Button, Slider, Switch } from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { toast } from "../../lib/ui.svelte.js";

let { siteKey, signal, range, rangeLong, onsaved } = $props();

const nf = new Intl.NumberFormat();
const path = $derived(
  `/keys/${siteKey}/signals/${encodeURIComponent(signal.id)}`,
);

let takeover = $state(
  untrack(() => signal.override?.takeover ?? signal.weights.takeover),
);
let abuse = $state(
  untrack(() => signal.override?.abuse ?? signal.weights.abuse),
);
let bot = $state(untrack(() => signal.override?.bot ?? signal.weights.bot));
let on = $state(untrack(() => !signal.override?.off));
let preview = $state(null);
let previewing = $state(false);
let saving = $state(false);
let seq = 0;

const saved = $derived({
  takeover: signal.override?.takeover ?? signal.weights.takeover,
  abuse: signal.override?.abuse ?? signal.weights.abuse,
  bot: signal.override?.bot ?? signal.weights.bot,
  on: !signal.override?.off,
});
const botTunable = $derived(!!signal.defaults.bot);
const dirty = $derived(
  takeover !== saved.takeover ||
    abuse !== saved.abuse ||
    bot !== saved.bot ||
    on !== saved.on,
);
const custom = $derived(
  on &&
    (takeover !== signal.defaults.takeover ||
      abuse !== signal.defaults.abuse ||
      (botTunable && bot !== signal.defaults.bot)),
);

$effect(() => {
  const params = { range, takeover, abuse, off: on ? undefined : "true" };
  const my = ++seq;
  previewing = true;
  const timer = setTimeout(async () => {
    const res = await api("GET", `${path}/backtest${qs(params)}`);
    if (my !== seq) return;
    previewing = false;
    preview = res?.risky ? res : null;
  }, 300);
  return () => clearTimeout(timer);
});

async function save() {
  saving = true;
  const res = await api("PUT", `/keys/${siteKey}/signal-weights/${signal.id}`, {
    takeover,
    abuse,
    ...(botTunable && { bot }),
    ...(!on && { off: true }),
  });
  saving = false;
  if (!res?.success)
    return toast(res?.error || "Couldn't save the weights", "error");
  toast(on ? "Weights saved" : "Signal turned off for this key");
  onsaved?.();
}

async function reset() {
  saving = true;
  const res = await api(
    "DELETE",
    `/keys/${siteKey}/signal-weights/${signal.id}`,
  );
  saving = false;
  if (!res?.success)
    return toast(res?.error || "Couldn't reset the weights", "error");
  takeover = signal.defaults.takeover;
  abuse = signal.defaults.abuse;
  bot = signal.defaults.bot;
  on = true;
  toast("Back on the default weights");
  onsaved?.();
}
</script>

<div class="flex flex-col gap-4">
  <label class="flex items-center justify-between gap-3 text-[13px]">
    <span>Use this signal on this key</span>
    <Switch bind:checked={on} label="Use this signal on this key" />
  </label>

  {#snippet weight(label, value, set, base, hint)}
    <div class="flex flex-col gap-2 transition-opacity duration-150 {on ? '' : 'pointer-events-none opacity-40'}">
      <div class="flex items-baseline justify-between gap-3 text-[13px]">
        <span>{label}</span>
        <span class="tabular-nums">
          <span class="font-medium">+{value}</span>
          {#if value !== base}<span class="text-xs text-muted-foreground">{" "}(default {base})</span>{/if}
        </span>
      </div>
      <Slider {value} onValueChange={set} min={0} max={100} step={5} size="sm" disabled={!on} thumbLabel={hint ?? `Points it adds to the ${label.toLowerCase()} score`} />
    </div>
  {/snippet}
  {@render weight("Takeover", takeover, (v) => (takeover = v), signal.defaults.takeover)}
  {@render weight("Abuse", abuse, (v) => (abuse = v), signal.defaults.abuse)}
  {#if botTunable}
    {@render weight("Bot", bot, (v) => (bot = v), signal.defaults.bot, "How much it raises the bot score, on top of the widget's own reading")}
  {/if}

  <dl class="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-border pt-3 text-[13px] transition-opacity duration-150 {previewing ? 'opacity-60' : ''}" role="status">
    {#if preview}
      <dt class="text-muted-foreground">Accounts it fired on</dt>
      <dd class="text-end tabular-nums">{nf.format(preview.accounts)}</dd>
      {#if preview.accounts}
        <dt class="text-muted-foreground" title="Accounts that reached a takeover or abuse score of {preview.threshold} in {rangeLong}">Scored {preview.threshold} or more</dt>
        <dd class="text-end tabular-nums">
          {#if dirty}
            <span class="text-muted-foreground" title="With saved weights">{nf.format(preview.risky.before)}</span>
            <span class="mx-1 text-muted-foreground" aria-label="changes to">→</span>
            <span class="font-medium {preview.risky.after > preview.risky.before ? 'text-destructive' : preview.risky.after < preview.risky.before ? 'text-success-ink' : ''}" title="With these weights">{nf.format(preview.risky.after)}</span>
          {:else}
            {nf.format(preview.risky.before)}
          {/if}
        </dd>
      {/if}
    {:else if !previewing}
      <dt class="col-span-2 text-muted-foreground">Couldn't backtest these weights</dt>
    {/if}
  </dl>

  {#if dirty || signal.override}
    <div class="flex flex-wrap gap-2">
      {#if dirty}<Button size="sm" variant="primary" loading={saving} onclick={save}>{on ? "Save weights" : "Turn off for this key"}</Button>{/if}
      {#if dirty}
        <Button size="sm" variant="ghost" disabled={saving} onclick={() => { takeover = saved.takeover; abuse = saved.abuse; bot = saved.bot; on = saved.on; }}>Cancel</Button>
      {:else if signal.override}
        <Button size="sm" variant="ghost" disabled={saving} onclick={reset}>Reset to defaults</Button>
      {/if}
    </div>
  {/if}
  {#if !dirty && (custom || !on)}
    <p class="text-xs text-muted-foreground">{on ? "Changed for this key." : "Off for this key."} Past events keep their scores.</p>
  {/if}
</div>
