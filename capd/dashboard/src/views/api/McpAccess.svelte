<script>
import { untrack } from "svelte";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  CodeBlock,
  CopyText,
  Row,
  Segmented,
} from "../../components/cap/index.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import { CopyCheck } from "../../components/ui/index.js";
import { url } from "../../lib/api.js";
import { provideCommands, toast } from "../../lib/ui.svelte.js";
import Swap from "../../polish/settings-c/Swap.svelte";
import Disclosure from "../settings/Disclosure.svelte";
import ConnectedApps from "./ConnectedApps.svelte";
import ToolList from "./ToolList.svelte";
import { loadTools } from "./tools.js";

const mcpUrl = url("mcp");

let client = $state("claude");
let promptCopied = $state(false);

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
  "- Auth: OAuth. The client shows a sign-in link the first time it connects. Pass that link to me so I can approve it. If the client can't do OAuth, send `Authorization: Bearer <api key>` instead, and ask me for a key from Instance settings > API and MCP in the Cap dashboard.",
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
      {
        id: "copy-mcp-setup",
        label: `Copy ${CLIENT_NAMES[client]} setup`,
        icon: "code",
        run: () => copyText(setup.code, "Setup copied"),
      },
    ]),
  ),
);

const copyPrompt = async () => {
  try {
    await writeClipboard(mcpPrompt);
    promptCopied = true;
    setTimeout(() => {
      promptCopied = false;
    }, 1600);
  } catch {
    toast("Couldn't copy", "error");
  }
};
</script>

<div class="flex flex-col pt-4">
  <h3 class="text-sm font-medium">Connected apps</h3>
  <ConnectedApps />
</div>
<Row label="Agent setup">
  <div class="flex flex-wrap items-center gap-2">
    <div class="flex items-center gap-1.5">
      {#each OPENERS as o (o.id)}
        <Button icon aria-label="Open in {o.name}" title="Open in {o.name}" onclick={() => (location.href = o.link(encodeURIComponent(mcpPrompt)))}>
          <AgentIcon id={o.id} size={16} />
        </Button>
      {/each}
    </div>
    <Button variant="primary" class="ps-3.5" onclick={copyPrompt}>
      <CopyCheck copied={promptCopied} size={14} />
      <span class="grid text-center" aria-hidden="true">
        <span class="col-start-1 row-start-1 transition-opacity duration-150 {promptCopied ? 'opacity-0' : ''}">Copy MCP prompt</span>
        <span class="col-start-1 row-start-1 transition-opacity duration-150 {promptCopied ? '' : 'opacity-0'}">Copied</span>
      </span>
      <span class="sr-only" aria-live="polite">{promptCopied ? "Copied" : "Copy MCP prompt"}</span>
    </Button>
  </div>
</Row>
<Row label="Server URL">
  <CopyText value={mcpUrl} label="Copy MCP server URL" fit />
</Row>
<Disclosure id="mcp-manual" label="Manual setup">
  <div class="flex flex-col gap-3">
    <div class="-m-1 overflow-x-auto p-1 [scrollbar-width:none] max-sm:pe-6 max-sm:[mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)] [&::-webkit-scrollbar]:hidden">
      <Segmented
        class="w-max"
        label="MCP client"
        bind:value={client}
        options={Object.entries(CLIENT_NAMES)}
      />
    </div>
    <Swap key={client}>
      <CodeBlock class="min-w-0" filename={setup.filename} language={setup.language} download={false} lineNumbers={setup.language !== "bash"} code={setup.code} />
    </Swap>
  </div>
</Disclosure>
<Disclosure id="mcp-tools" label="Tools" onintent={loadTools}><ToolList /></Disclosure>
