<script>
import { CopyButton } from "../ui/index.js";

let { value, label = "Copy", secret = false, fit = false } = $props();
const scheme = $derived(
  secret ? "" : (String(value).match(/^[a-z][a-z0-9+.-]*:\/\//i)?.[0] ?? ""),
);
const rest = $derived(String(value).slice(scheme.length));
</script>

<div class="flex min-w-0 items-center gap-2 rounded-lg bg-muted pr-1 pl-3 {fit ? 'min-h-9 w-full @2xl/row:ms-auto @2xl/row:w-fit @2xl/row:max-w-full' : 'h-9 w-full'}">
  <code class="min-w-0 flex-1 font-mono text-sm {fit ? 'py-1.5 pe-3 wrap-anywhere' : 'overflow-x-auto whitespace-nowrap [scrollbar-width:none] mask-r-from-[calc(100%-1rem)] pe-3 [&::-webkit-scrollbar]:hidden'} {secret ? 'blur-[3px] transition-[filter] duration-150 hover:blur-none focus-within:blur-none' : ''}" title={secret ? null : value}>{#if scheme}<span class="text-muted-foreground">{scheme}</span>{/if}{rest}</code>
  <CopyButton text={value} {label} class="rounded-[calc(var(--radius)-4px)]" />
</div>
