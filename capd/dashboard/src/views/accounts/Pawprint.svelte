<script>
import { pawName } from "../../../../src/policy/pawname.js";
import DeviceIcon from "./DeviceIcon.svelte";
import { entityHover } from "./entity/hover.svelte.js";

let {
  device,
  fp = device?.fp,
  href = null,
  siteKey,
  class: cls = "",
} = $props();
</script>

<svelte:element this={href ? "a" : "span"} {href} class="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md bg-muted py-0.5 ps-0.5 pe-2 align-middle tabular-nums {href ? 'outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-accent' : ''} {cls}" {@attach entityHover("device", fp, { siteKey, known: device })}>
  <DeviceIcon {device} size="xs" tip={false} />
  <span class="truncate">{pawName(fp)}</span>
</svelte:element>
