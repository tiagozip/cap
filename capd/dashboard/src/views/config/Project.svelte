<script>
import { untrack } from "svelte";
import { CopyText, Input, Row, Switch } from "../../components/cap/index.js";
import { api, url } from "../../lib/api.js";
import { app, loadKeys } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { remembered } from "../../polish/config-general/remembered.js";
import Block from "../../polish/settings-c/Block.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { accountsOn } from "../keyTabs.js";
import AccountsOffDialog from "./AccountsOffDialog.svelte";
import { withChanges } from "./form.js";

let { project, name = $bindable(), error = "" } = $props();

const siteKey = untrack(() => (project.keys.length ? app.key.siteKey : null));
let turningOn = $state(false);
let turningOff = $state(false);
const protecting = $derived(turningOn || (siteKey && accountsOn(siteKey)));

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
</script>

<Block id="sec-project" title="Project">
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
  {#if supported && siteKey}
    <Row label="Account protection" for="cfgAccounts" tag="Beta">
      <Switch id="cfgAccounts" bind:checked={() => protecting, (on) => (on ? turnOn() : (turningOff = true))} />
    </Row>
  {/if}
  <div id="sec-agent" class="scroll-mt-20 max-md:scroll-mt-28">
    <Row label="MCP URL">
      <div class="w-full @2xl/row:max-w-sm"><CopyText value="{url('mcp')}?project={encodeURIComponent(project.id)}" label="Copy MCP URL" /></div>
    </Row>
  </div>
</Block>

{#if siteKey}<AccountsOffDialog bind:open={turningOff} {siteKey} />{/if}
