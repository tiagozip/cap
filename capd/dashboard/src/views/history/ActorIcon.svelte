<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Icon } from "../../components/cap/index.js";
import { agentIconId } from "../../lib/agents.js";

let { actor } = $props();

const NAMES = { api: "key", feed: "download", sync: "refresh", cap: "bolt" };
const name = $derived(actor ? (NAMES[actor.type] ?? "user") : "bolt");
</script>

<span class="inline-flex shrink-0 text-muted-foreground" aria-hidden="true">
  {#if actor?.type === "mcp"}
    <AgentIcon id={agentIconId(actor.name)} size={14} />
  {:else}
    <Icon {name} size={14} />
  {/if}
</span>
