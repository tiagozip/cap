<script>
import Avatar from "../../components/Avatar.svelte";
import { Tag } from "../../components/cap/index.js";

let { person, admin, self, facts, photo, heading = "h2", children } = $props();

const name = $derived(person.name || person.email);
</script>

<div class="flex items-center gap-4">
  {#if photo}{@render photo()}{:else}<Avatar {person} size={56} />{/if}
  <div class="flex min-w-0 flex-1 flex-col">
    <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <svelte:element this={heading} class="truncate text-base font-semibold text-foreground" title={name}>{name}</svelte:element>
      {#if self}<Tag tone="brand">You</Tag>{/if}
      {#if admin}<Tag tone={self ? "neutral" : "brand"}>Instance admin</Tag>{/if}
      {#if person.disabled}<Tag>Turned off</Tag>{:else if person.joined === null}<Tag tone="warning">Invited</Tag>{/if}
    </div>
    {#if person.name}<span class="truncate text-sm text-muted-foreground" title={person.email}>{person.email}</span>{/if}
    {@render facts?.()}
  </div>
  {@render children?.()}
</div>
