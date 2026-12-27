<script>
import { highlight } from "../../../lib/highlight.js";
import { cn } from "../../../lib/utils.js";
import CopyCheck from "../copy-check/CopyCheck.svelte";
import { writeClipboard } from "../copy-check/clipboard.js";
import { createReceipt } from "../copy-check/receipt.svelte.js";
import Icon from "../icon/Icon.svelte";
import Tooltip from "../tooltip/Tooltip.svelte";
import TooltipContent from "../tooltip/TooltipContent.svelte";
import TooltipTrigger from "../tooltip/TooltipTrigger.svelte";

let {
  code = "",
  html,
  filename,
  language = "ts",
  lineNumbers = true,
  wrap = false,
  copyText,
  actions,
  class: className,
} = $props();

const action =
  "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-ring outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";
const copied = createReceipt();
const source = $derived(code.replace(/\n$/, ""));
const shown = $derived(html ?? highlight(source));
const lineCount = $derived(
  (html ?? source).replace(/\n$/, "").split("\n").length,
);

const copy = async () => {
  const text = typeof copyText === "function" ? await copyText() : copyText;
  if (text === null) return;
  try {
    await writeClipboard(text ?? code);
  } catch {
    return;
  }
  copied.mark();
};
</script>

<figure data-slot="code-block" class={cn("overflow-hidden rounded-xl border bg-card text-card-foreground", className)}>
  <figcaption class="flex items-center gap-2 border-b px-3 py-1.5">
    <Icon name={language === "sh" || language === "bash" ? "terminal" : "code"} size={15} stroke={1.8} class="shrink-0 text-muted-foreground" />
    <span dir="auto" class="truncate text-xs font-medium text-foreground">{filename}</span>
    <div class="ms-auto flex shrink-0 items-center gap-0.5">
      {@render actions?.(action)}
      <Tooltip>
        <TooltipTrigger class={action} aria-label={filename ? `Copy ${filename}` : "Copy this code"} onclick={copy}>
          <CopyCheck copied={copied.copied} size={16} />
        </TooltipTrigger>
        <TooltipContent>{copied.copied ? "Copied" : "Copy"}</TooltipContent>
      </Tooltip>
    </div>
  </figcaption>
  <div dir="ltr" class="flex">
    {#if lineNumbers && lineCount > 1}
      <div
        aria-hidden="true"
        class="box-content min-w-[2ch] shrink-0 py-2.5 pr-3 pl-3 text-right font-code text-[13px] leading-6 text-faint-foreground whitespace-pre select-none"
      >{Array.from({ length: lineCount }, (_, index) => index + 1).join("\n")}</div>
    {/if}
    <pre data-code-scroll={wrap ? undefined : ""} class="min-w-0 flex-1 {wrap ? 'wrap-anywhere whitespace-pre-wrap' : 'overflow-x-auto'} py-2.5 pr-4 font-code text-[13px] leading-6 {lineNumbers && lineCount > 1 ? 'pl-1' : 'pl-3'}"><code class="block font-code {wrap ? '' : 'w-max'}"
        >{@html shown}</code
      ></pre>
  </div>
</figure>

<style>
  @property --code-fade-start {
    syntax: "<length>";
    inherits: false;
    initial-value: 0px;
  }

  @property --code-fade-end {
    syntax: "<length>";
    inherits: false;
    initial-value: 0px;
  }

  @supports (animation-timeline: scroll()) {
    [data-code-scroll] {
      mask-image: linear-gradient(
        to right,
        transparent,
        #000 var(--code-fade-start),
        #000 calc(100% - var(--code-fade-end)),
        transparent
      );
      animation: code-edges linear both;
      animation-timeline: scroll(self inline);
    }
  }

  @keyframes code-edges {
    from {
      --code-fade-start: 0px;
      --code-fade-end: 32px;
    }
    8% {
      --code-fade-start: 32px;
    }
    92% {
      --code-fade-end: 32px;
    }
    to {
      --code-fade-start: 32px;
      --code-fade-end: 0px;
    }
  }
</style>
