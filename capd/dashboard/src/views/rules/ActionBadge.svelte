<script>
import Icon from "../../components/Icon.svelte";
import { Badge } from "../../components/ui/index.js";

let { action, children } = $props();

const LOOKS = {
  block: ["ban", "destructive"],
  challenge: ["shield", "amber"],
  harder: ["hourglass", "blue"],
  flag: ["flag", "amber"],
  allow: ["check", "green"],
};
const [icon, variant] = $derived(LOOKS[action] ?? ["list", "neutral"]);
</script>

<Badge {variant} size="sm"><Icon name={icon} />{@render children()}</Badge>
