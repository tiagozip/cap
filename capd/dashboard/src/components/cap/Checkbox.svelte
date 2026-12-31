<script>
import { lockState } from "../../lib/locked.js";
import { Checkbox } from "../ui/checkbox/index.js";

let {
  checked = $bindable(false),
  indeterminate = false,
  id,
  disabled = false,
  label,
  onchange,
} = $props();

const locked = lockState();
</script>

<Checkbox {id} disabled={disabled || locked()} {indeterminate} aria-label={label} class="cursor-pointer" bind:checked onCheckedChange={(v) => onchange?.(v)} />
