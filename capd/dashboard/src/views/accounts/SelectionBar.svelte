<script>
import { cubicOut } from "svelte/easing";
import { MediaQuery } from "svelte/reactivity";
import { fly } from "svelte/transition";
import {
  Button,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import { liftToasts } from "../../components/ui/toast.svelte.js";

let {
  label,
  busy = false,
  onblock,
  onchallenge,
  onallow,
  onunblock,
  unblockText = "Unblock",
  onflag,
  flagged = false,
  onadd,
  onexport,
  onclear,
  more,
  lead,
  children,
  region = "Selected rows",
} = $props();

const flagText = $derived(flagged ? "Remove flag" : "Flag");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sm = new MediaQuery("min-width: 640px");
const md = new MediaQuery("min-width: 768px");

let spacer = $state(null);
let box = $state({ left: 0, width: 0 });

$effect(() => {
  const host = spacer?.parentElement;
  if (!host) return;
  const measure = () => {
    const r = host.getBoundingClientRect();
    box = { left: r.left, width: r.width };
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(host);
  addEventListener("resize", measure);
  return () => {
    ro.disconnect();
    removeEventListener("resize", measure);
  };
});
</script>

<svelte:window
  onkeydown={(e) => {
    if (
      e.key !== "Escape" ||
      e.defaultPrevented ||
      e.target.closest?.("input, textarea, select, [contenteditable]") ||
      document.querySelector("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]")
    )
      return;
    onclear();
  }}
/>

<div bind:this={spacer} class="h-20 shrink-0" aria-hidden="true"></div>

<div
  class="pointer-events-none fixed bottom-4 z-40 flex justify-center px-3 pt-2"
  {@attach liftToasts}
  style:left="{box.left}px"
  style:width="{box.width}px"
>
<div
  class="pointer-events-auto flex min-w-0 items-center gap-1 rounded-xl bg-popover p-1.5 ps-4 text-[13px] text-popover-foreground shadow-overlay will-change-transform max-sm:w-full"
  role="region"
  aria-label={region}
  in:fly={{ y: 16, duration: still ? 0 : 180, easing: cubicOut }}
  out:fly={{ y: 8, duration: still ? 0 : 140, easing: cubicOut }}
>
  <span class="min-w-0 truncate font-medium tabular-nums" role="status">{label}</span>
  {@render lead?.()}
  <span class="ms-auto h-5 w-px shrink-0 bg-border sm:ms-2.5 sm:me-0.5" aria-hidden="true"></span>
  {#if children}
    {@render children()}
  {:else}
  <Button needs="accounts" size="sm" variant="ghost" class="ps-2" disabled={busy} onclick={onblock} title="Block (B)" aria-keyshortcuts="b"><Icon name="ban" size={14} />Block</Button>
  {#if sm.current}
    <Button needs="accounts" size="sm" variant="ghost" disabled={busy} onclick={onchallenge}>Ask for a code</Button>
    {#if onallow}<Button needs="accounts" size="sm" variant="ghost" class="ps-2" disabled={busy} onclick={onallow} title="Mark safe (S)" aria-keyshortcuts="s"><Icon name="shieldCheck" size={14} />Mark safe</Button>{/if}
  {/if}
  {#if md.current}
    {#if onunblock}<Button needs="accounts" size="sm" variant="ghost" disabled={busy} onclick={onunblock}>{unblockText}</Button>{/if}
    {#if onflag}<Button needs="accounts" size="sm" variant="ghost" disabled={busy} onclick={onflag} title="{flagText} (F)" aria-keyshortcuts="f">{flagText}</Button>{/if}
    <Button needs="rules" size="sm" variant="ghost" disabled={busy} onclick={onadd}>Add to list</Button>
    <Button size="sm" variant="ghost" disabled={busy} onclick={onexport}>Export</Button>
  {/if}
  {#if more || !md.current}
    <Menu side="top">
      {#snippet trigger(props)}
        <Button size="sm" variant="ghost" icon aria-label="More actions for the selection" disabled={busy} {...props}><Icon name="more" size={16} /></Button>
      {/snippet}
      {#if !sm.current}
        <MenuItem needs="accounts" icon="passcode" onselect={onchallenge}>Ask for a code</MenuItem>
        {#if onallow}<MenuItem needs="accounts" icon="shieldCheck" onselect={onallow}>Mark safe</MenuItem>{/if}
      {/if}
      {#if !md.current}
        {#if onunblock}<MenuItem needs="accounts" icon="unlock" onselect={onunblock}>{unblockText}</MenuItem>{/if}
        {#if onflag}<MenuItem needs="accounts" icon="flag" onselect={onflag}>{flagText}</MenuItem>{/if}
        <MenuItem needs="rules" icon="list" onselect={onadd}>Add to list</MenuItem>
        <MenuItem icon="download" onselect={onexport}>Export</MenuItem>
        {#if more}<MenuSeparator />{/if}
      {/if}
      {@render more?.()}
    </Menu>
  {/if}
  {/if}
  <span class="mx-0.5 h-5 w-px bg-border" aria-hidden="true"></span>
  <Button size="sm" variant="ghost" icon aria-label="Clear selection" title="Clear selection" onclick={onclear}><Icon name="x" size={15} /></Button>
</div>
</div>
