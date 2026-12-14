<script>
import { CopyButton } from "../ui/index.js";

let { value, label = "Copy", secret = false, fit = false } = $props();
const scheme = $derived(
  secret ? "" : (String(value).match(/^[a-z][a-z0-9+.-]*:\/\//i)?.[0] ?? ""),
);
const rest = $derived(String(value).slice(scheme.length));
const fitSize = $derived(
  `clamp(10px, calc((100cqi - 3.25rem) / ${(String(value).length * 0.6).toFixed(1)}), 0.875rem)`,
);
</script>

<div class={fit ? "@container w-full min-w-0" : "contents"}>
  <div class="flex h-9 min-w-0 items-center gap-2 rounded-[10px] bg-muted pr-1 pl-3 {fit ? 'w-full @2xl/row:ms-auto @2xl/row:w-fit @2xl/row:max-w-full' : 'w-full'}">
    <code class="min-w-0 flex-1 overflow-x-auto font-mono text-sm whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden {secret ? 'blur-[3px] transition-[filter] duration-150 hover:blur-none focus-within:blur-none' : ''}" style:font-size={fit ? fitSize : null} title={secret ? null : value}>{#if scheme}<span class="text-muted-foreground">{scheme}</span>{/if}{rest}</code>
    <CopyButton text={value} {label} />
  </div>
</div>
