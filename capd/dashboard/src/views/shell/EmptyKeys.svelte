<script>
let { project = null } = $props();
</script>

{#await import("../../polish/first-run/EmptyScene.svelte") then { default: EmptyScene }}
  {#key project?.id}<EmptyScene {project} />{/key}
{/await}
