<script>
import { lockState } from "../../lib/locked.js";
import { Switch } from "../ui/switch/index.js";

let {
  checked = $bindable(false),
  id,
  disabled = false,
  label,
  onchange,
} = $props();

const locked = lockState();
</script>

<Switch {id} disabled={disabled || locked()} aria-label={label} class="cursor-pointer" bind:checked onCheckedChange={(v) => onchange?.(v)} />
