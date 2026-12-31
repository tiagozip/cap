<script>
import {
  AREAS,
  areaValue,
  ROLES,
  roleName,
  withArea,
} from "../../lib/grants.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import Icon from "../Icon.svelte";
import Checkbox from "./Checkbox.svelte";
import Select from "./Select.svelte";

let { grant = $bindable(), name, label, keys = [], none = false } = $props();

let open = $state(false);
const uid = $props.id();

const limited = $derived(!!grant?.keys?.length);
const areas = $derived(
  limited ? AREAS.filter(([id]) => id !== "rules" && id !== "accounts") : AREAS,
);
const custom = $derived(
  !!Object.keys(grant?.areas ?? {}).length || !!grant?.keys?.length,
);
const adjustable = $derived(!!grant && grant.role !== "admin");

const toggleKey = (siteKey, on) => {
  const now = grant.keys?.length ? grant.keys : keys.map((k) => k.siteKey);
  const next = on ? [...now, siteKey] : now.filter((k) => k !== siteKey);
  if (!next.length) return;
  const { keys: _, ...rest } = grant;
  grant = next.length === keys.length ? rest : { ...rest, keys: next };
};
</script>

<div class="flex min-h-9 flex-wrap items-center gap-2">
  <span class="min-w-0 flex-1 truncate text-sm font-medium {label ? "min-w-fit" : "max-sm:basis-full"}" title={label ?? name}>{label ?? name}</span>
  {#if adjustable}
    <button type="button" class="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" aria-expanded={open} aria-controls="{uid}-areas" onclick={() => (open = !open)}>
      {custom ? "Customized" : "Customize"}
      <Icon name="down" size={14} class="motion-safe:transition-transform motion-safe:duration-150 {open ? 'rotate-180' : ''}" />
    </button>
  {/if}
  <Select
    aria-label="Role in {name}"
    size="sm"
    class="shrink-0"
    options={none ? [["", "No access"], ...ROLES] : ROLES}
    bind:value={() => grant?.role ?? "", (role) => (grant = role ? { role } : null)}
  />
</div>
<Unfold open={open && adjustable} id="{uid}-areas">
  <div class="my-2 flex flex-col gap-2 rounded-[calc(var(--radius-md)+0.75rem)] bg-muted/50 p-3" role="group" aria-label="What a {roleName(grant?.role)} can do in {name}">
    {#each areas as [id, label, levels] (id)}
      <div class="flex min-h-9 items-center justify-between gap-3 text-sm">
        <span>{label}</span>
        <Select aria-label={label} size="sm" options={levels} bind:value={() => areaValue(grant, id), (v) => (grant = withArea(grant, id, v))} />
      </div>
    {/each}
    {#if keys.length > 1}
      <div class="mt-1 flex flex-col gap-0.5 border-t border-border pt-2" role="group" aria-label="Site keys">
        <span class="pb-1 text-sm">Site keys</span>
        {#each keys as k (k.siteKey)}
          <div class="flex min-h-8 items-center gap-2.5 text-sm">
            <Checkbox id="{uid}-{k.siteKey}" checked={!limited || grant.keys.includes(k.siteKey)} onchange={(on) => toggleKey(k.siteKey, on)} />
            <label for="{uid}-{k.siteKey}" class="min-w-0 flex-1 cursor-pointer truncate">{k.name || k.siteKey}</label>
          </div>
        {/each}
      </div>
    {/if}
  </div>
</Unfold>
