<script>
import {
  CopyText,
  Group,
  Input,
  Row,
  Switch,
} from "../../components/cap/index.js";
import { api, url } from "../../lib/api.js";
import { app, loadKeys } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { remembered } from "../../polish/config-general/remembered.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { accountsOn } from "../keyTabs.js";
import AccountsOffDialog from "./AccountsOffDialog.svelte";
import { withChanges } from "./form.js";

let { project, name = $bindable(), error = "" } = $props();

const { siteKey } = app.key;
let turningOn = $state(false);
let turningOff = $state(false);
const protecting = $derived(turningOn || accountsOn(siteKey));

async function turnOn() {
  turningOn = true;
  const account = { enabled: true };
  const res = await api("PUT", `/keys/${siteKey}/config`, { account });
  if (res?.success) {
    if (app.key?.siteKey === siteKey)
      app.key.config = withChanges(app.key.config, { account });
    await loadKeys();
  } else toast(res?.error || "Couldn't turn on account protection", "error");
  turningOn = false;
}

let supported = $state(remembered.get("accounts") ?? true);
api("GET", "/about").then((r) => {
  supported = r?.runtime !== "cloudflare-workers";
  remembered.set("accounts", supported);
});

const mcpUrl = $derived(
  `${url("mcp")}?project=${encodeURIComponent(project.id)}`,
);
</script>

<Group id="cfgProject" title="Project">
  <div class="py-2 sm:py-3">
    <Row label="Project name" for="cfgProjectName">
      <div class="flex w-full flex-col @2xl/row:max-w-sm">
        <Input
          id="cfgProjectName"
          type="text"
          maxlength="600"
          autocomplete="off"
          invalid={!!error}
          aria-describedby={error ? "cfgProjectName-error" : undefined}
          bind:value={name}
        />
        <Unfold open={!!error}><p id="cfgProjectName-error" class="pt-1.5 text-sm text-destructive">{error}</p></Unfold>
      </div>
    </Row>
  </div>
  {#if supported}
    <Row label="Account protection" for="cfgAccounts" tag="Beta">
      <Switch id="cfgAccounts" bind:checked={() => protecting, (on) => (on ? turnOn() : (turningOff = true))} />
    </Row>
  {/if}
  <div class="flex flex-col gap-3 py-4 sm:py-5">
    <p class="text-sm font-medium">Connect an agent to this project</p>
    <CopyText value={mcpUrl} label="Copy MCP URL" />
  </div>
</Group>

<AccountsOffDialog bind:open={turningOff} {siteKey} />
