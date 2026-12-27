<script>
import { untrack } from "svelte";
import { unfold } from "../../polish/settings-c/motion.js";

let {
  label,
  for: htmlFor,
  help,
  error,
  optional = false,
  children,
  class: className = "",
} = $props();

let root = $state(null);
let failing = untrack(() => !!error);

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

$effect(() => {
  const now = !!error;
  if (now === failing) return;
  failing = now;
  if (!now || calm()) return;
  const control = htmlFor && document.getElementById(htmlFor);
  if (!root?.contains(control)) return;
  (control.closest(".field-control") ?? control).animate(
    { translate: ["0", "-3px", "2px", "-1px", "0"] },
    { duration: 180, easing: "ease-out" },
  );
});
</script>

<div bind:this={root} class="flex flex-col gap-1.5 {className}">
  {#if label}
    <label for={htmlFor} class="text-sm font-medium">
      {label}{#if optional}<span class="font-normal text-muted-foreground">{" "}(optional)</span>{/if}
    </label>
  {/if}
  {@render children()}
  {#if error}
    <div class="grid" transition:unfold>
      <div class="min-h-0"><p class="text-sm text-destructive" id={htmlFor ? `${htmlFor}-error` : undefined} role="alert">{error}</p></div>
    </div>
  {:else if help}
    <div class="grid" transition:unfold>
      <div class="min-h-0"><p class="text-sm text-pretty text-muted-foreground">{help}</p></div>
    </div>
  {/if}
</div>
