<script>
import { Field, Input, Segmented, Switch } from "../components/cap/index.js";
import Unfold from "../polish/settings-c/Unfold.svelte";
import OriginList from "./config/OriginList.svelte";
import { normalizeOrigin } from "./config/origins.js";
import { PRESETS } from "./config/presets.js";

let { id, draft = {} } = $props();

let name = $state(draft.name ?? "");
let level = $state(draft.level ?? "balanced");
let corsOn = $state(draft.corsOn ?? false);
let origins = $state(draft.origins ?? []);
let originBad = $state({});
let error = $state("");
let nameInvalid = $state(false);

const preset = $derived(PRESETS.find((p) => p.id === level));
const hostOf = (origin) => {
  try {
    return new URL(origin.replace("://*.", "://")).host;
  } catch {
    return "";
  }
};
const suggested = $derived(
  hostOf((corsOn && origins.map(normalizeOrigin).find(Boolean)) || ""),
);

const clear = () => {
  error = "";
  nameInvalid = false;
};

export const focus = () => document.getElementById(`${id}Name`)?.focus();
export const fail = (message) => {
  error = message;
};
export const snapshot = () => ({
  name,
  level,
  corsOn,
  origins: $state.snapshot(origins),
});
export const read = () => {
  clear();
  const title = name.trim() || suggested;
  if (!title) {
    error = "Give this key a name so you can find it later.";
    nameInvalid = true;
    focus();
    return null;
  }
  const list = corsOn
    ? [...new Set(origins.map(normalizeOrigin).filter(Boolean))]
    : [];
  const bad = corsOn
    ? origins.findIndex((o) => o.trim() && !normalizeOrigin(o))
    : -1;
  if (corsOn && (bad >= 0 || !list.length)) {
    const at = Math.max(bad, 0);
    error = "Add a website, or turn this off.";
    originBad = { [at]: true };
    document.getElementById(`${id}Origin-${at}`)?.focus();
    return null;
  }
  const only =
    list.length === 1 ? hostOf(list[0]) || list[0] : `${list.length} websites`;
  return {
    body: {
      name: title,
      ...preset.config,
      ...(list.length && { corsOrigins: list }),
    },
    name: title,
    summary: `${preset.name} protection${list.length ? `, ${only} only` : ""}`,
  };
};
</script>

<Field label="Name" for="{id}Name" error={nameInvalid ? error : ""}>
  <Input
    id="{id}Name"
    type="text"
    maxlength="600"
    autocomplete="off"
    placeholder={suggested || "My website"}
    invalid={nameInvalid}
    aria-describedby={nameInvalid ? `${id}Name-error` : undefined}
    bind:value={name}
    oninput={clear}
  />
</Field>

<div class="flex flex-col gap-1.5">
  <p class="text-sm font-medium">Protection level</p>
  <Segmented
    label="Protection level"
    class="w-full"
    bind:value={level}
    options={PRESETS.map((p) => [p.id, p.name])}
  />
  <div class="grid">
    {#each PRESETS as p (p.id)}
      <p class="preset col-start-1 row-start-1 text-xs text-pretty text-muted-foreground" class:off={p.id !== level}>{p.text}</p>
    {/each}
  </div>
</div>

<div class="flex flex-col gap-3 border-t border-border pt-4">
  <div class="flex items-center justify-between gap-4">
    <label for="{id}CorsEnabled" class="min-w-0 flex-1 cursor-pointer py-1 text-sm font-medium">Only allow my websites</label>
    <span class="grid min-h-11 min-w-11 items-center justify-items-end"><Switch id="{id}CorsEnabled" bind:checked={corsOn} onchange={clear} /></span>
  </div>
  <Unfold open={corsOn}>
    <div oninput={() => { originBad = {}; clear(); }}>
      <OriginList id="{id}Origin" bind:values={() => origins, (v) => { origins = v; clear(); }} bind:bad={originBad} describedby="{id}Error" />
    </div>
  </Unfold>
</div>

{#if error && !nameInvalid}
  <p id="{id}Error" class="text-sm text-destructive" role="alert">{error}</p>
{/if}

<style>
  .preset.off {
    visibility: hidden;
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .preset {
      transition: opacity 180ms ease-out;
    }
  }
</style>
