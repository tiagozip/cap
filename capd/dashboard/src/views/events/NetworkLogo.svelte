<script module>
const missing = $state({});
</script>

<script>
import Icon from "../../components/Icon.svelte";

let { asn, title, size = 18 } = $props();
</script>

<span class="tile" class:blank={missing[asn]} style:--size="{size}px" {title}>
  {#if missing[asn]}
    <Icon name="globe" size={13} />
  {:else}
    <img
      src="https://tiagozip.github.io/asn-data/logos/{asn}.png"
      alt=""
      width={size - 4}
      height={size - 4}
      decoding="async"
      onerror={() => (missing[asn] = true)}
    />
  {/if}
</span>

<style>
  .tile {
    position: relative;
    display: flex;
    width: var(--size);
    height: var(--size);
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: 4px;
    background-color: #fff;
  }

  .tile::after {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.12);
    content: "";
    pointer-events: none;
  }

  .tile img {
    width: calc(var(--size) - 4px);
    height: calc(var(--size) - 4px);
    object-fit: contain;
  }

  .blank {
    background-color: transparent;
    color: var(--muted-foreground);
  }

  .blank::after {
    box-shadow: inset 0 0 0 1px var(--border);
  }
</style>
