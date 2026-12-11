<script>
import { Badge } from "../ui/badge/index.js";

let { tone = "neutral", class: className = "", children } = $props();

const TONES = {
  neutral: "neutral",
  brand: "blue",
  success: "green",
  warning: "amber",
  danger: "destructive",
  outline: "outline",
};
</script>

<Badge variant={TONES[tone]} size="sm" class={className}>
  {@render children()}
</Badge>
