<script>
let { children } = $props();
</script>

<div class="sections flex w-full max-w-[52rem] min-w-0 flex-1 flex-col gap-10">
  {@render children()}
</div>

<style>
  .sections > :global(*) {
    transition: opacity 100ms ease-out;
  }

  .sections > :global(:is(:has(div[aria-busy="true"]), :has(div[aria-busy="true"]) ~ *)) {
    visibility: hidden;
    opacity: 0;
    transition: none;
  }
</style>
