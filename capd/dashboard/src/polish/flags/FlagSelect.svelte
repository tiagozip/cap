<script>
import { flagImage, flagName, flagSide } from "../../../../src/flags.js";
import { Icon } from "../../components/cap/index.js";

let { label, value, onopen, onready } = $props();
</script>

<button
  type="button"
  aria-haspopup="dialog"
  aria-label="{label}: {value ? flagName(value) : 'Default'}"
  class="field-control flex h-9 w-fit max-w-full cursor-pointer items-center gap-2 rounded-lg ps-2 pe-2.5 text-sm"
  onclick={onopen}
  onpointerenter={onready}
  onfocus={onready}
>
  <span class="h-5 w-7.5 shrink-0 rounded-[4px]" style:background={value ? `${flagImage(value)} ${flagSide(value)} / cover` : "var(--chart-plain)"}></span>
  {value ? flagName(value) : "Default"}
  <span class="text-muted-foreground"><Icon name="down" size={16} /></span>
</button>
