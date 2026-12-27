<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Button } from "../../components/cap/index.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import { CopyCheck, createReceipt } from "../../components/ui/index.js";
import { loadSecret } from "../../views/config/secret.svelte.js";
import { promptText } from "./prompt.js";

let { prompt, secret = false, children } = $props();

let lead = $state(prompt.lead);
let task = $state(prompt.task);
let taskEl = $state();
const edited = $derived(lead !== prompt.lead || task !== prompt.task);

const AGENTS = [
  {
    id: "claude",
    name: "Claude Code",
    link: (q) => `claude-cli://open?q=${q}`,
  },
  {
    id: "cursor",
    name: "Cursor",
    link: (q) => `cursor://anysphere.cursor-deeplink/prompt?text=${q}`,
  },
  { id: "codex", name: "Codex", link: (q) => `codex://new?prompt=${q}` },
];

const full = async () => {
  const text = { lead: lead.trim() || prompt.lead, task: task.trim() };
  if (!secret) return promptText({ ...text, details: prompt.details });
  const value = await loadSecret();
  if (!value) return null;
  return promptText({
    ...text,
    details: prompt.details.map(([k, v]) => [
      k,
      k === "Secret key" ? value : v,
    ]),
  });
};

const copied = createReceipt(2000);
const copy = async () => {
  const value = await full();
  if (!value) return;
  try {
    await writeClipboard(value);
  } catch {
    return;
  }
  copied.mark();
};

const open = async (agent) => {
  const value = await full();
  if (value) location.href = agent.link(encodeURIComponent(value));
};
</script>

<div class="flex min-w-0 flex-col gap-3">
  <div class="rounded-xl border border-border bg-foreground/[0.03] px-4 py-3 text-sm leading-6 [overflow-wrap:anywhere] focus-within:ring-2 focus-within:ring-ring/50 focus-within:ring-inset">
    <div
      contenteditable="plaintext-only"
      role="textbox"
      tabindex="0"
      aria-label="Instruction for your coding agent"
      spellcheck="false"
      class="font-medium text-foreground outline-none"
      bind:textContent={lead}
      onkeydown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        taskEl?.focus();
      }}
    ></div>
    <div
      bind:this={taskEl}
      contenteditable="plaintext-only"
      role="textbox"
      tabindex="0"
      aria-multiline="true"
      aria-label="Details for your coding agent"
      spellcheck="false"
      class="text-muted-foreground outline-none"
      bind:textContent={task}
    ></div>
  </div>
  {#if edited}
    <button type="button" class="-mt-1 self-start cursor-pointer rounded-sm text-xs text-muted-foreground underline decoration-border underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onclick={() => { lead = prompt.lead; task = prompt.task; }}>Reset prompt</button>
  {/if}
  <div class="flex flex-wrap items-center gap-2">
    <Button variant="primary" class="max-sm:w-full" onclick={copy}>
      <CopyCheck copied={copied.copied} size={16} />
      Copy prompt
      <span class="sr-only" role="status">{copied.copied ? "Copied" : ""}</span>
    </Button>
    <span class="me-1 text-sm text-muted-foreground sm:hidden" aria-hidden="true">Open in</span>
    {#each AGENTS as agent}
      <Button class="group px-3" onclick={() => open(agent)}>
        <AgentIcon id={agent.id} size={16} />
        <span class="max-sm:sr-only">{agent.name}</span>
        <svg class="size-3.5 text-muted-foreground max-sm:hidden transition-[translate] duration-150 [@media(hover:hover)]:group-hover:translate-x-px [@media(hover:hover)]:group-hover:-translate-y-px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M8 7h9v9" /></svg>
      </Button>
    {/each}
    {@render children?.()}
  </div>
</div>
