<script>
import { Icon, Tag } from "../../components/cap/index.js";
import { fullFmt, until } from "../../lib/format.js";

let { at } = $props();
</script>

<span class="inline-flex shrink-0 whitespace-nowrap tabular-nums" title="Until {fullFmt.format(at)}"><Tag><Icon name="clock" size={12} />{until(at)} left</Tag></span>
