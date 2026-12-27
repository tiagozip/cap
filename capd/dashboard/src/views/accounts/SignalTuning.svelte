<script>
import { untrack } from "svelte";
import { Button, Slider, Switch } from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { nf } from "../../lib/locale.js";
import { toast } from "../../lib/ui.svelte.js";

let {
  siteKey,
  signal,
  range,
  rangeLong,
  without,
  tested,
  facts = [],
  onsaved,
} = $props();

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
let found = $state();
let saving = $state(false);
let resetting = $state(false);
let wanted = "";
let asking = false;

const saved = $derived({
  takeover: signal.override?.takeover ?? signal.weights.takeover,
  abuse: signal.override?.abuse ?? signal.weights.abuse,
  bot: signal.override?.bot ?? signal.weights.bot,
  on: !signal.override?.off,
});
const botTunable = $derived(!!signal.defaults.bot);
const dirty = $derived(
  !resetting &&
    (takeover !== saved.takeover ||
      abuse !== saved.abuse ||
      bot !== saved.bot ||
      on !== saved.on),
);

const trying = $derived(
  dirty &&
    on &&
    (!saved.on || takeover !== saved.takeover || abuse !== saved.abuse),
);
const preview = $derived(trying && found !== undefined ? found : without);

const tried = new Map();
let triedFor = null;
$effect(() => {
  if (triedFor !== signal) {
    tried.clear();
    triedFor = signal;
  }
  if (!trying) {
    found = undefined;
    wanted = "";
    return;
  }
  const key = qs({ range, takeover, abuse });
  if (tried.has(key)) {
    found = tried.get(key);
    wanted = "";
    return;
  }
  wanted = key;
  if (asking) return;
  const timer = setTimeout(ask, 120);
  return () => clearTimeout(timer);
});

async function ask() {
  if (asking) return;
  asking = true;
  try {
    while (wanted && !tried.has(wanted)) {
      const key = wanted;
      const source = signal;
      const res = await api("GET", `${path}/backtest${key}`);
      if (source !== signal) continue;
      if (res?.risky) tried.set(key, res);
      if (key !== wanted) continue;
      found = res?.risky ? res : null;
      wanted = "";
    }
  } finally {
    asking = false;
  }
}

const before = $derived(preview?.risky.before ?? 0);
const after = $derived(
  dirty && (!on || found) ? (preview?.risky.after ?? before) : before,
);
const part = (n) => (preview?.accounts ? (n / preview.accounts) * 100 : 0);

async function save() {
  saving = true;
  const res = await api("PUT", `/keys/${siteKey}/signal-weights/${signal.id}`, {
    takeover,
    abuse,
    ...(botTunable && { bot }),
    ...(!on && { off: true }),
  });
  if (!res?.success) {
    saving = false;
    return toast(res?.error || "Couldn't save the weights", "error");
  }
  toast(on ? "Weights saved" : "Signal turned off for this project");
  await onsaved?.();
  saving = false;
}

async function reset() {
  saving = true;
  const res = await api(
    "DELETE",
    `/keys/${siteKey}/signal-weights/${signal.id}`,
  );
  if (!res?.success) {
    saving = false;
    return toast(res?.error || "Couldn't reset the weights", "error");
  }
  resetting = true;
  takeover = signal.defaults.takeover;
  abuse = signal.defaults.abuse;
  bot = signal.defaults.bot;
  on = true;
  toast("Back on the default weights");
  await onsaved?.();
  resetting = false;
  saving = false;
}
</script>

<div class="flex flex-col gap-4">
  <label class="flex items-center justify-between gap-3 text-[13px]">
    <span>Use this signal in this project</span>
    <Switch bind:checked={on} label="Use this signal in this project" />
  </label>

  {#snippet weight(label, value, set, base, hint)}
    <div class="flex flex-col gap-2 {on ? '' : 'pointer-events-none opacity-40'}">
      <div class="flex items-baseline justify-between gap-3 text-[13px]">
        <span>{label}</span>
        <span class="flex items-baseline gap-1 tabular-nums">
          <button type="button" class="back -my-1 cursor-pointer rounded-md px-1.5 py-1 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" class:shown={value !== base} inert={value === base} aria-label="Reset {label.toLowerCase()} to the default, {base}" onclick={() => set(base)}>Reset to {base}</button>
          <span class="min-w-8 text-end font-medium">+{value}</span>
        </span>
      </div>
      <span class="relative">
      <span class="mark" class:shown={value !== base} style:--at={base / 100} aria-hidden="true"></span>
      <Slider {value} onValueChange={set} min={0} max={100} step={5} size="sm" disabled={!on} thumbLabel={hint ?? `Points it adds to the ${label.toLowerCase()} score`} />
      </span>
    </div>
  {/snippet}
  {@render weight("Takeover", takeover, (v) => (takeover = v), signal.defaults.takeover)}
  {@render weight("Abuse", abuse, (v) => (abuse = v), signal.defaults.abuse)}
  {#if botTunable}
    {@render weight("Bot", bot, (v) => (bot = v), signal.defaults.bot, "How much it raises the bot score, on top of the widget's own reading")}
  {/if}

  <dl class="grid min-h-[4.75rem] content-start grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-border pt-3 text-[13px]" role="status">
    {#if preview}
      <dt class="text-muted-foreground">Accounts it fired on</dt>
      <dd class="text-end tabular-nums">{nf.format(preview.accounts)}</dd>
      {#if preview.accounts}
        <dt class="text-muted-foreground" title="Accounts that reached a takeover or abuse score of {preview.threshold} in {rangeLong}">Scored {preview.threshold} or more</dt>
        <dd class="text-end tabular-nums">
          {#if dirty}
            <span class="text-muted-foreground" title="With saved weights">{nf.format(before)}</span>
            <span class="mx-1 text-muted-foreground" role="img" aria-label="changes to">→</span>
          {/if}
          <span class="{after === before ? '' : after > before ? 'font-medium text-destructive' : 'font-medium text-success-ink'}" title={dirty ? "With these weights" : undefined}>{nf.format(after)}</span>
        </dd>
        <dd class="reach col-span-2 my-1.5" aria-hidden="true">
          <span class={after > before ? "bg-destructive" : "bg-success"} style:translate="{part(Math.max(before, after)) - 100}% 0"></span>
          <span class="base" style:translate="{part(Math.min(before, after)) - 100}% 0"></span>
        </dd>
      {/if}
    {:else if tested || found === null}
      <dt class="col-span-2 text-muted-foreground">Couldn't backtest these weights</dt>
    {/if}
    {#each facts as [label, value, title] (label)}
      <dt class="text-muted-foreground" {title}>{label}</dt>
      <dd class="text-end tabular-nums">{value}</dd>
    {/each}
  </dl>

  {#if dirty || signal.override}
  <div class="flex min-h-8 flex-wrap items-center gap-2">
    {#if dirty}
      <Button size="sm" variant="primary" disabled={saving} onclick={save}>{on ? "Save weights" : "Turn off for this project"}</Button>
      <Button size="sm" variant="ghost" disabled={saving} onclick={() => { takeover = saved.takeover; abuse = saved.abuse; bot = saved.bot; on = saved.on; }}>Cancel</Button>
    {:else if signal.override}
      <Button size="sm" variant="ghost" class="-ms-2" disabled={saving} title="Past events keep their scores" onclick={reset}>Reset to defaults</Button>
      <span class="text-xs text-muted-foreground">{on ? "Changed for this project" : "Off for this project"}</span>
    {/if}
  </div>
  {/if}
</div>

<style>
  .back {
    opacity: 0;
    transition: opacity 120ms var(--ease-out);
  }

  .back.shown {
    opacity: 1;
  }

  .mark {
    position: absolute;
    --thumb: 18px;
    top: calc(50% + 7px);
    left: calc(
      var(--thumb) / 2 + var(--at) *
      (100% - var(--thumb)) - 1px
    );
    width: 2px;
    height: 5px;
    border-radius: 1px;
    background: var(--muted-foreground);
    opacity: 0;
    pointer-events: none;
    transition: opacity 120ms var(--ease-out);
  }

  .mark.shown {
    opacity: 1;
  }

  @media (pointer: coarse) {
    .mark {
      --thumb: 24px;
    }
  }

  .reach {
    position: relative;
    height: 6px;
    overflow: hidden;
    border-radius: 3px;
    background: color-mix(in oklab, var(--foreground) 7%, transparent);
  }

  .reach > span {
    position: absolute;
    inset: 0;
    border-radius: inherit;
  }

  .base {
    background: color-mix(in oklab, var(--foreground) 45%, var(--background));
  }

  @media (prefers-reduced-motion: no-preference) {
    .back {
      translate: 6px 0;
      transition:
        opacity 120ms var(--ease-out),
        translate 180ms var(--ease-out);
    }

    .back.shown {
      translate: 0 0;
    }
  }
</style>
