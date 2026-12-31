<script>
import { lock } from "../../lib/locked.js";

let { when = true, children } = $props();
lock(() => when);
</script>

{@render children()}
