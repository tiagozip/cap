<script>
import { botName } from "../../../../src/policy/bots.js";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Button, Icon } from "../../components/cap/index.js";
import { agentName } from "../../lib/catalog.svelte.js";
import { pageHref } from "../../lib/state.svelte.js";
import { entityHover } from "../../views/accounts/entity/hover.svelte.js";
import { guiseName } from "../../views/bots/bots.js";
import Creature from "../../views/bots/Creature.svelte";

let { event: e, bot = null, siteKey, onfilter } = $props();

const range = $derived(Date.now() - e.ts > 6 * 86_400_000 ? "range=90d&" : "");
</script>

{#if bot}
  <a
    href={pageHref(`/keys/${siteKey}/bots?${range}bot=${bot}`)}
    class="trail -mx-5 flex items-center gap-3.5 px-5 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [@media(hover:hover)]:hover:bg-nav-hover"
  >
    <Creature id={bot} size={44} />
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="truncate text-[15px] leading-5 font-semibold" {@attach entityHover("bot", bot, { siteKey })}>{botName(bot)}</span>
      <span class="truncate text-[13px] text-muted-foreground">Claimed to be {guiseName(e)}</span>
    </span>
    <Icon name="right" size={14} class="-me-1 text-muted-foreground" />
  </a>
{:else if e.agent}
  <div class="flex items-center gap-3.5 py-4">
    <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted"><AgentIcon id={e.agent} size={26} /></span>
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="flex items-center gap-2 text-[15px] leading-5 font-semibold"><span class="truncate" {@attach entityHover("agent", e.agent, { siteKey })}>{agentName(e.agent)}</span>{#if e.agent_verified}<Icon name="check" size={14} class="text-info" />{/if}</span>
      <span class="truncate text-[13px] text-muted-foreground">{e.agent_confidence ? `${e.agent_confidence.charAt(0).toUpperCase()}${e.agent_confidence.slice(1)} confidence` : "AI agent"}{e.agent_verified ? ", signature verified" : ""}</span>
    </span>
    <Button size="sm" variant="ghost" class="-me-2.5" onclick={() => onfilter(`agent:${e.agent}`)}>Show its events</Button>
  </div>
{/if}
