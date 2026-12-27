<script>
import { cn } from "../../../lib/utils.js";
import Button from "../button/Button.svelte";
import CopyCheck from "./CopyCheck.svelte";
import { writeClipboard } from "./clipboard.js";
import { createReceipt } from "./receipt.svelte.js";

let {
  text,
  label = "Copy",
  copiedLabel = "Copied",
  variant = "ghost",
  size = "icon-sm",
  onCopy,
  class: className,
  children,
  ...rest
} = $props();

const receipt = createReceipt();
</script>

<Button
  {variant}
  {size}
  class={cn(!children && variant === "ghost" && "text-muted-foreground [@media(hover:hover)]:hover:text-foreground", className)}
  aria-label={children ? undefined : receipt.copied ? copiedLabel : label}
  onclick={async () => {
    const value = typeof text === "function" ? await text() : text;
    if (value == null) return;
    try {
      await writeClipboard(value);
      receipt.mark();
      onCopy?.(value);
    } catch {}
  }}
  {...rest}
>
  <CopyCheck copied={receipt.copied} />
  {@render children?.(receipt.copied)}
</Button>
