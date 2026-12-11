<script>
import { pawName } from "../../../../src/policy/pawname.js";
import DeviceIcon from "./DeviceIcon.svelte";
import { deviceName } from "./profile.js";

let { device, fp = device?.fp, href = null, class: cls = "" } = $props();
</script>

<svelte:element this={href ? "a" : "span"} {href} class="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md bg-muted py-0.5 ps-0.5 pe-2 align-middle tabular-nums {href ? 'outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-accent' : ''} {cls}" title="{deviceName(device)}, pawprint {fp}">
  <DeviceIcon {device} size="xs" />
  <span class="truncate">{pawName(fp)}</span>
</svelte:element>
