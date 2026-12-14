<script>
import { untrack } from "svelte";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  CodeBlock,
  CopyText,
  Group,
  Icon,
  PageHeader,
  Row,
  Segmented,
} from "../../components/cap/index.js";
import {
  Collapsible,
  CollapsibleContent,
  CopyCheck,
} from "../../components/ui/index.js";
import { api, url } from "../../lib/api.js";
import { provideCommands, toast } from "../../lib/ui.svelte.js";
import ApiKeys from "../settings/ApiKeys.svelte";
import ConnectedApps from "./ConnectedApps.svelte";
import ToolList from "./ToolList.svelte";

const mcpUrl = url("mcp");
const apiUrl = url("server").replace(/\/$/, "");

let client = $state("claude");
let runtime = $state(null);
let promptCopied = $state(false);
let manual = $state(false);

api("GET", "/about").then((r) => {
  if (r?.runtime) runtime = r.runtime;
});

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
const setup = $derived(CLIENTS[client]);
const OPENERS = [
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
const mcpPrompt = [
  "Add the Cap MCP server to your MCP client.",
  "",
  "- Name: capd",
  `- URL: ${mcpUrl}`,
  "- Transport: streamable HTTP",
  "- Auth: OAuth. The client shows a sign-in link the first time it connects. Pass that link to me so I can approve it. If the client can't do OAuth, send `Authorization: Bearer <api key>` instead, and ask me for a key from API and MCP in the Cap dashboard.",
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
    await navigator.clipboard.writeText(text);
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
      {
        id: "copy-mcp-setup",
        label: `Copy ${CLIENT_NAMES[client]} setup`,
        icon: "code",
        run: () => copyText(setup.code, "Setup copied"),
      },
      {
        id: "copy-api-url",
        label: "Copy API base URL",
        icon: "copy",
        run: () => copyText(apiUrl, "API base URL copied"),
      },
      ...(runtime === "workers"
        ? []
        : [
            {
              id: "open-api-docs",
              label: "Open API docs",
              icon: "book",
              run: () => window.open(url("swagger"), "_blank", "noopener"),
            },
          ]),
    ]),
  ),
);

const copyPrompt = async () => {
  try {
    await navigator.clipboard.writeText(mcpPrompt);
    promptCopied = true;
    setTimeout(() => {
      promptCopied = false;
    }, 1600);
  } catch {
    toast("Couldn't copy", "error");
  }
};
</script>

<PageHeader title="API and MCP" />

<div class="grid max-w-7xl min-w-0 items-start gap-6 px-4 pt-5 pb-12 md:px-5 xl:grid-cols-2">
  <Group id="rest-title" title="API">
    <div class="py-3">
      <Row dense label="Base URL">
        <CopyText value={apiUrl} label="Copy API base URL" fit />
      </Row>
      {#if runtime !== "workers"}
        <Row dense label="API docs">
          <Button href={url("swagger")} target="_blank" rel="noopener">
            <Icon name="external" size={14} />
            Open API docs
          </Button>
        </Row>
      {/if}
      <div class="flex flex-col gap-1 pt-5">
        <p class="text-sm font-medium">API keys</p>
        <ApiKeys />
      </div>
    </div>
  </Group>

  <Group id="mcp-title" title="MCP">
    <div class="py-3">
      <Row dense label="Agent setup">
        <div class="flex items-center gap-1.5">
          {#each OPENERS as o}
            <Button icon aria-label="Open in {o.name}" title="Open in {o.name}" onclick={() => (location.href = o.link(encodeURIComponent(mcpPrompt)))}>
              <AgentIcon id={o.id} size={16} />
            </Button>
          {/each}
        <Button variant="primary" onclick={copyPrompt}>
          <CopyCheck copied={promptCopied} size={14} />
          <span class="grid text-center" aria-hidden="true">
            <span class="col-start-1 row-start-1 transition-opacity duration-150 {promptCopied ? 'opacity-0' : ''}">Copy MCP prompt</span>
            <span class="col-start-1 row-start-1 transition-opacity duration-150 {promptCopied ? '' : 'opacity-0'}">Copied</span>
          </span>
          <span class="sr-only" aria-live="polite">{promptCopied ? "Copied" : "Copy MCP prompt"}</span>
        </Button>
        </div>
      </Row>
      <Row dense label="Server URL">
        <CopyText value={mcpUrl} label="Copy MCP server URL" fit />
      </Row>
      <button type="button" class="group -mx-1 my-2 flex min-h-9 w-fit cursor-pointer items-center gap-1.5 rounded-md px-1 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-expanded={manual} aria-controls="mcp-manual" onclick={() => (manual = !manual)}>
        <Icon name="down" size={14} class="text-muted-foreground transition-[transform] duration-200 [@media(hover:hover)]:group-hover:text-foreground {manual ? '' : '-rotate-90'}" />
        Manual setup
      </button>
      <Collapsible open={manual}>
        <CollapsibleContent id="mcp-manual">
          <div class="flex flex-col gap-3 pt-2 pb-2">
            <div class="-mx-1 -my-1 overflow-x-auto px-1 py-1 [scrollbar-width:none] max-sm:pe-6 max-sm:[mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)] [&::-webkit-scrollbar]:hidden">
              <Segmented
                class="w-max"
                label="MCP client"
                bind:value={client}
                options={Object.entries(CLIENT_NAMES)}
              />
            </div>
            <CodeBlock class="min-w-0" filename={setup.filename} language={setup.language} download={false} lineNumbers={setup.language !== "bash"} code={setup.code} />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
    <ToolList />
    <div class="flex flex-col gap-1 pt-5">
      <p class="text-sm font-medium">Connected apps</p>
      <ConnectedApps />
    </div>
  </Group>
</div>
