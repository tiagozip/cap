<script>
import { untrack } from "svelte";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  CodeBlock,
  CopyText,
  Dialog,
  Icon,
  Row,
} from "../../components/cap/index.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import { createReceipt } from "../../components/ui/copy-check/receipt.svelte.js";
import { CopyCheck } from "../../components/ui/index.js";
import { url } from "../../lib/api.js";
import { provideCommands, toast } from "../../lib/ui.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import ConnectedApps from "./ConnectedApps.svelte";
import ToolsDialog from "./ToolsDialog.svelte";
import { loadTools } from "./tools.js";
import VsCodeIcon from "./VsCodeIcon.svelte";

const mcpUrl = url("mcp");

let client = $state("claude");
let browsing = $state(false);
let connecting = $state(false);
let connected = $state(0);
const promptCopied = createReceipt();

const CLIENTS = {
  claude: {
    filename: "Terminal",
    language: "bash",
    code: `claude mcp add --transport http capd ${mcpUrl}`,
  },
  codex: {
    filename: "Terminal",
    language: "bash",
    code: `codex mcp add capd --url ${mcpUrl}`,
  },
  gemini: {
    filename: "Terminal",
    language: "bash",
    code: `gemini mcp add -s user --transport http capd ${mcpUrl}`,
  },
  cursor: {
    filename: "~/.cursor/mcp.json",
    language: "json",
    code: JSON.stringify({ mcpServers: { capd: { url: mcpUrl } } }, null, 2),
  },
  vscode: {
    filename: ".vscode/mcp.json",
    language: "json",
    code: JSON.stringify(
      { servers: { capd: { type: "http", url: mcpUrl } } },
      null,
      2,
    ),
  },
};

const CLIENT_NAMES = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini CLI",
  cursor: "Cursor",
  vscode: "VS Code",
};
const PICKS = [...Object.entries(CLIENT_NAMES), ["other", "Other"]];
const OPENERS = {
  claude: (q) => `claude-cli://open?q=${q}`,
  cursor: (q) => `cursor://anysphere.cursor-deeplink/prompt?text=${q}`,
  codex: (q) => `codex://new?prompt=${q}`,
};
const setup = $derived(
  CLIENTS[client] ?? { filename: "Server URL", language: "text", code: mcpUrl },
);
const oneLine = $derived(setup.code.replace(/\s*\n\s*/g, " "));
const opener = $derived(OPENERS[client]);
const mcpPrompt = [
  "Add the Cap MCP server to your MCP client.",
  "",
  "- Name: capd",
  `- URL: ${mcpUrl}`,
  "- Transport: streamable HTTP",
  "- Auth: OAuth. The client shows a sign-in link the first time it connects. Pass that link to me so I can approve it. If the client can't do OAuth, send `Authorization: Bearer <api key>` instead, and ask me for a key from Instance settings > API in the Cap dashboard.",
  "",
  "Use the setup that matches the client you run in:",
  ...Object.entries(CLIENTS).map(
    ([id, c]) =>
      `- ${CLIENT_NAMES[id]}: ${c.language === "bash" ? `run \`${c.code}\`` : `add this to ${c.filename}: \`${JSON.stringify(JSON.parse(c.code))}\``}`,
  ),
  "",
  "Some clients only load a new server after a restart, so tell me if yours needs one. Once it's connected, list the capd tools to check that it works.",
].join("\n");

const copyText = async (text, done) => {
  try {
    await writeClipboard(text);
    toast(done);
  } catch {
    toast("Couldn't copy", "error");
  }
};
$effect(() =>
  untrack(() =>
    provideCommands(() => [
      {
        id: "copy-mcp-url",
        label: "Copy MCP server URL",
        icon: "copy",
        run: () => copyText(mcpUrl, "MCP server URL copied"),
      },
      {
        id: "copy-mcp-prompt",
        label: "Copy MCP prompt",
        icon: "copy",
        run: () => copyText(mcpPrompt, "MCP prompt copied"),
      },
      ...(CLIENTS[client]
        ? [
            {
              id: "copy-mcp-setup",
              label: `Copy ${CLIENT_NAMES[client]} setup`,
              icon: "code",
              run: () => copyText(setup.code, "Setup copied"),
            },
          ]
        : []),
      {
        id: "connect-agent",
        label: "Connect an agent",
        icon: "plus",
        run: () => {
          connecting = true;
        },
      },
      {
        id: "view-mcp-tools",
        label: "View MCP tools",
        icon: "list",
        run: () => {
          browsing = true;
        },
      },
    ]),
  ),
);

const copyPrompt = async () => {
  try {
    await writeClipboard(mcpPrompt);
    promptCopied.mark();
  } catch {
    toast("Couldn't copy", "error");
  }
};
</script>

{#snippet actions()}
  <Button size="sm" variant="ghost" onpointerenter={loadTools} onfocus={loadTools} onclick={() => (browsing = true)}>View tools</Button>
  {#if connected}
    <Button size="sm" class="ps-2" onclick={() => (connecting = true)}><Icon name="plus" size={14} />Connect an agent</Button>
  {/if}
{/snippet}

<Block title="MCP" action={actions}>
  <ConnectedApps bind:connected onconnect={() => (connecting = true)} />
  <Row label="Server URL">
    <div class="w-full @2xl/row:max-w-sm"><CopyText value={mcpUrl} label="Copy MCP server URL" /></div>
  </Row>
</Block>

<Dialog bind:open={connecting} title="Connect an agent" size="md">
  <fieldset class="picks grid gap-2">
    <legend class="sr-only">Agent to connect</legend>
    {#each PICKS as [id, name] (id)}
      <label class="pick relative flex min-w-0 cursor-pointer items-center gap-2 rounded-lg text-sm font-medium">
        <input type="radio" name="mcp-client" value={id} bind:group={client} class="sr-only" />
        {#if id === "vscode"}
          <VsCodeIcon size={18} />
        {:else if id === "other"}
          <Icon name="code" size={18} class="shrink-0 text-muted-foreground" />
        {:else}
          <AgentIcon {id} size={18} />
        {/if}
        <span class="truncate">{name}</span>
      </label>
    {/each}
  </fieldset>
  <CodeBlock class="min-w-0" filename={setup.filename} language={setup.language} lineNumbers={false} code={oneLine} copyText={setup.code} />
  {#snippet footer()}
    {#if opener}
      <Button onclick={() => (location.href = opener(encodeURIComponent(mcpPrompt)))}>Open in {CLIENT_NAMES[client]}</Button>
    {/if}
    <Button variant="primary" class="ps-3.5" onclick={copyPrompt}>
      <CopyCheck copied={promptCopied.copied} size={14} />
      <span class="grid text-center" aria-hidden="true">
        <span class="col-start-1 row-start-1 transition-opacity duration-150 {promptCopied.copied ? 'opacity-0' : ''}">Copy prompt</span>
        <span class="col-start-1 row-start-1 transition-opacity duration-150 {promptCopied.copied ? '' : 'opacity-0'}">Copied</span>
      </span>
      <span class="sr-only" aria-live="polite">{promptCopied.copied ? "Copied" : "Copy prompt"}</span>
    </Button>
  {/snippet}
</Dialog>

<ToolsDialog bind:open={browsing} />

<style>
  .picks {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .pick {
    height: 2.5rem;
    padding-inline: 0.625rem;
    border: 1px solid var(--color-border);
    color: var(--color-muted-foreground);
  }

  .pick:has(:checked) {
    border-color: var(--color-foreground);
    color: var(--color-foreground);
  }

  .pick:has(:focus-visible) {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  @media (min-width: 40rem) {
    .picks {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (hover: hover) {
    .pick:hover {
      color: var(--color-foreground);
    }
  }
</style>
