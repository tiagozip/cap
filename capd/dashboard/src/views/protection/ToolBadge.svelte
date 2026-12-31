<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Icon } from "../../components/cap/index.js";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../components/ui/index.js";
import { agentInfo, toolInfo } from "./known-tools.js";
import ToolIcon from "./ToolIcon.svelte";

let { name, agent, strong = false } = $props();
let open = $state(false);
let typed = false;
const info = $derived(agent ? agentInfo(agent) : toolInfo(name));
const size = $derived(
  strong
    ? "h-7 gap-2 ps-1.5 pe-2.5 rounded-lg text-sm font-medium text-foreground"
    : "h-[22px] gap-1.5 ps-1 pe-2 rounded-[7px] text-xs font-medium",
);
</script>

{#snippet picture(px)}
  {#if agent}<AgentIcon id={agent} size={px} />{:else}<ToolIcon {name} size={px} />{/if}
{/snippet}

{#snippet face()}
  <span class="flex shrink-0">{@render picture(strong ? 18 : 14)}</span><span class="truncate">{name}</span>
{/snippet}

{#if info}
  <Popover bind:open>
    <PopoverTrigger onkeydown={(e) => (typed = !open && ["Enter", " "].includes(e.key))} openOnHover openDelay={250} closeDelay={150} class="relative flex max-w-full min-w-0 cursor-pointer items-center bg-muted/60 inset-ring inset-ring-border outline-none transition-[background-color,color,box-shadow] duration-150 before:absolute before:-inset-x-0.5 before:-inset-y-0.5 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-foreground data-[state=open]:inset-ring-input [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:inset-ring-input {size}">{@render face()}</PopoverTrigger>
    <PopoverContent align="start" sideOffset={6} arrow={false} trapFocus={false} onOpenAutoFocus={(e) => {
        if (!typed) e.preventDefault();
        typed = false;
      }} aria-label={name} class="w-72 gap-0 overflow-hidden p-0 text-[13px]" data-tool-card>
      <div class="flex min-w-0 items-center gap-3 px-3.5 pt-3.5">
        <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-muted/60 inset-ring inset-ring-border">{@render picture(24)}</span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="text-sm font-medium [overflow-wrap:anywhere]">{name}</span>
          {#if info.maker && info.maker !== name}<span class="text-xs text-pretty text-muted-foreground">{info.maker}</span>{/if}
        </span>
      </div>
      <p class="px-3.5 pt-2.5 pb-3.5 text-pretty text-muted-foreground">{info.about}</p>
      {#if info.url}<a href={info.url} target="_blank" rel="noreferrer" class="flex h-10 items-center justify-between border-t border-border px-3.5 font-medium outline-none focus-visible:bg-accent [@media(hover:hover)]:hover:bg-accent">{info.link}<Icon name="external" size={14} class="text-muted-foreground" /></a>{/if}
    </PopoverContent>
  </Popover>
{:else}
  <span class="flex max-w-full min-w-0 items-center bg-muted/60 inset-ring inset-ring-border {size}">{@render face()}</span>
{/if}
