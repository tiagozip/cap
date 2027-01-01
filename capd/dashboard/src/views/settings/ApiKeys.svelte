<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  CopyText,
  Empty,
  Icon,
  LoadError,
  Menu,
  MenuItem,
  Row,
} from "../../components/cap/index.js";
import { agentIconId } from "../../lib/agents.js";
import { api, url } from "../../lib/api.js";
import { fullFmt } from "../../lib/format.js";
import { samples } from "../../lib/samples.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import Ready from "../../polish/settings-c/Ready.svelte";
import Swap from "../../polish/settings-c/Swap.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import AccessRow from "../api/AccessRow.svelte";
import CreateApiKey from "./CreateApiKey.svelte";

let { apiUrl, docs } = $props();

let keys = $state(recall("/settings/apikeys") ?? null);
let error = $state("");
let creating = $state(false);

const load = async () => {
  const r = await api("GET", "/settings/apikeys");
  if (!Array.isArray(r)) {
    error = r?.error || "Couldn't load API keys";
    return;
  }
  error = "";
  keys = r;
};

load();
$effect(() => {
  if (keys) remember("/settings/apikeys", $state.snapshot(keys));
});

let removing = $state(null);
const made = (k) => {
  const date = `Created ${fullFmt.format(new Date(k.created))}`;
  if (!k.app) return date;
  return `${date} by ${k.app.name}${k.app.connected ? "" : ", which is no longer connected"}`;
};

const remove = async (k) => {
  const ok = await confirm({
    title: `Delete the API key "${k.name}"?`,
    message: "Anything using it stops working right away.",
    confirmText: "Delete API key",
    danger: true,
  });
  if (!ok || removing) return;
  removing = k.id;
  const res = await api("DELETE", `/settings/apikeys/${k.id}`);
  removing = null;
  if (!res?.success) {
    toast(res?.error || `Couldn't delete ${k.name}. It still works.`, "error");
    return;
  }
  keys = keys.filter((x) => x.id !== k.id);
  toast(`${k.name} deleted`);
};
</script>

{#snippet actions()}
  {#if docs}
    <Button size="sm" variant="ghost" href={url("swagger")} target="_blank" rel="noopener"><Icon name="external" size={14} />API docs</Button>
  {/if}
  {#if keys?.length}
    <Button size="sm" class="ps-2" onclick={() => (creating = true)}><Icon name="plus" size={14} />Create API key</Button>
  {/if}
{/snippet}

<Block title="API keys" action={actions}>
<Swap key={keys?.length === 0}>
<Ready data={keys} sample={samples.apiKeys} {error} empty={keys?.length === 0}>
  {#snippet errorMessage()}
    <LoadError what="API keys" message={error} onretry={load} />
  {/snippet}
  {#snippet emptyMessage()}
    <Empty variant="panel" art="keys" title="No API keys yet">
      {#snippet action()}
        <Button variant="primary" class="ps-3" onclick={() => (creating = true)}><Icon name="plus" size={15} />Create API key</Button>
      {/snippet}
    </Empty>
  {/snippet}
  {#snippet children(list)}
    <Unfold open={list.some((k) => k.outdated)}>
      <p class="pb-2 text-sm text-pretty text-destructive" role="status">
        Keys marked "From an older release" no longer work. Create a new key for each script that used one, then delete the old one.
      </p>
    </Unfold>
    <ul class="@container flex flex-col divide-y divide-border" aria-label="API keys">
      {#each list as k (k.id)}
        <AccessRow
          item={k}
          readonly={k.readonly}
          used={k.lastUsed && Date.parse(k.lastUsed)}
          problem={k.outdated ? "From an older release" : ""}
          note={made(k)}
        >
          {#snippet icon()}
            {#if k.app}
              <span class="flex" title="Made by {k.app.name}"><AgentIcon id={agentIconId(k.app.name)} size={18} /></span>
            {:else}
              <Icon name="key" size={18} />
            {/if}
          {/snippet}
          {#snippet name()}
            <span class="truncate" title={k.name}>{k.name}</span>
            {#if k.app}<span class="sr-only">, made by {k.app.name}</span>{/if}
          {/snippet}
          {#snippet end()}
            <Menu width="w-44">
              {#snippet trigger(props)}
                <Button {...props} variant="ghost" size="sm" icon class="-me-1.5 shrink-0" loading={removing === k.id} aria-label="More for {k.name}">
                  <Icon name="more" size={16} stroke={3} />
                </Button>
              {/snippet}
              <MenuItem icon="trash" danger onselect={() => remove(k)}>Delete API key</MenuItem>
            </Menu>
          {/snippet}
        </AccessRow>
      {/each}
    </ul>
  {/snippet}
</Ready>
</Swap>
<Row label="Base URL">
  <div class="w-full @2xl/row:max-w-sm"><CopyText value={apiUrl} label="Copy API base URL" /></div>
</Row>
</Block>

<CreateApiKey bind:open={creating} oncreated={load} />
