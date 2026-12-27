<script module>
const files = import.meta.glob("../../assets/connectors/*.{svg,png}", {
  eager: true,
  import: "default",
});
const BRANDS = { ipqs_email: "ipqs" };
const sources = Object.fromEntries(
  Object.entries(files).map(([path, src]) => [
    path.replace(/^.*\/|\.\w+$/g, ""),
    src,
  ]),
);

export const warmIcons = () => {
  for (const src of Object.values(sources)) new Image().src = src;
};
</script>

<script>
import Icon from "../../components/Icon.svelte";

const { id, size = 36 } = $props();
const src = $derived(sources[BRANDS[id] ?? id]);
</script>

<span
  class="grid shrink-0 place-items-center overflow-hidden rounded-lg {src ? 'bg-white outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8' : 'bg-muted text-muted-foreground'}"
  style="width: {size}px; height: {size}px"
  aria-hidden="true"
>
  {#if src}
    <img {src} alt="" width={Math.round(size * 0.6)} height={Math.round(size * 0.6)} class="object-contain" />
  {:else}
    <Icon name="webhook" size={Math.round(size * 0.45)} />
  {/if}
</span>
