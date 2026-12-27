<script>
import { Icon } from "../../components/cap/index.js";
import { ACTION_TEXT, byText, expiresText } from "./blocking.svelte.js";

let { block } = $props();

const MARK = {
  challenge: ["passcode", "text-warning-ink"],
  allow: ["check", "text-success-ink"],
};
const [icon, tone] = $derived(
  MARK[block?.action] ?? ["ban", "text-destructive"],
);
</script>

{#if block}
  <p class="flex min-w-0 items-start gap-1.5 text-[13px]" role="status">
    <Icon name={icon} size={13} class="mt-[3px] shrink-0 {tone}" />
    <span class="min-w-0 text-pretty">
      <span class="font-medium">{[`${ACTION_TEXT[block.action] ?? "Blocked"} in this project`, expiresText(block)].filter(Boolean).join(", ")}</span>{#if byText(block.by) || block.note}<span class="text-muted-foreground">. {[byText(block.by) && `Added by ${byText(block.by)}`, block.note].filter(Boolean).join(". ")}</span>{/if}
    </span>
  </p>
{/if}
