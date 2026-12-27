<script>
let { key, class: className = "", children } = $props();
</script>

<div class="w-full min-w-0">
  {#key key}
    <div class={className}>{@render children()}</div>
  {/key}
</div>
