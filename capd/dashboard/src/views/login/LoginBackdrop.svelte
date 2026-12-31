<script>
import { onMount } from "svelte";
import { url } from "../../lib/api.js";

let { page, custom = $bindable(), photo = $bindable() } = $props();

const src =
  page?.mode === "image" &&
  url(`login-background?v=${encodeURIComponent(page.version)}`);

onMount(async () => {
  if (!src) return;
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    photo = true;
  } catch {
    custom = false;
  }
});
</script>

{#if photo}
  <div class="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
    <div class="absolute inset-0 bg-cover" style:background-image="url({JSON.stringify(src)})" style:background-position="{page.focus[0]}% {page.focus[1]}%"></div>
    <div class="scrim absolute inset-0"></div>
  </div>
{:else if page?.mode === "flag"}
  <div class="pointer-events-none fixed inset-0 -z-10" aria-hidden="true" style:background={page.picture}></div>
{:else if page?.mode === "color"}
  <div class="pointer-events-none fixed inset-0 -z-10" aria-hidden="true" style:background-color={page.color}></div>
{:else if !custom}
  {#await import("./Field.svelte") then { default: Field }}<Field />{:catch}{/await}
{/if}

<style>
  .scrim {
    background: radial-gradient(
      ellipse 42rem 36rem at 50% 46%,
      color-mix(in oklab, var(--sidebar) 60%, transparent),
      color-mix(in oklab, var(--sidebar) 16%, transparent)
    );
  }
</style>
