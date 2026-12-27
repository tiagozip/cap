<script>
import Button from "./Button.svelte";

let { what = "this", class: className = "" } = $props();
</script>

<div class="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center {className}" role="alert">
  <p class="text-sm text-muted-foreground">Couldn't load {what}</p>
  <Button size="sm" variant="secondary" onclick={() => location.reload()}>Reload page</Button>
</div>
