<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  Empty,
  Icon,
  LoadError,
  Menu,
  MenuItem,
  Tag,
} from "../../components/cap/index.js";
import { agentIconId } from "../../lib/agents.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt } from "../../lib/format.js";
import { samples } from "../../lib/samples.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { unfold } from "../../polish/settings-c/motion.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import Swap from "../../polish/settings-c/Swap.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import CreateApiKey from "./CreateApiKey.svelte";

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

const reach = ({ projects, siteKeys }) =>
  projects
    ? `${projects.length} project${projects.length === 1 ? "" : "s"}`
    : siteKeys
      ? `${siteKeys.length} site key${siteKeys.length === 1 ? "" : "s"}`
      : "All projects";

load();
$effect(() => {
  if (keys) remember("/settings/apikeys", $state.snapshot(keys));
});

let removing = $state(null);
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

<div class="flex min-h-8 items-center justify-between gap-3">
  <h3 class="text-sm font-medium">API keys</h3>
  {#if keys?.length}
    <Button size="sm" onclick={() => (creating = true)}><Icon name="plus" size={14} />Create API key</Button>
  {/if}
</div>
<Swap key={keys?.length === 0}>
<Ready data={keys} sample={samples.apiKeys} {error} empty={keys?.length === 0}>
  {#snippet errorMessage()}
    <LoadError message={error} onretry={load} />
  {/snippet}
  {#snippet emptyMessage()}
    <Empty art="keys" title="No API keys yet">
      Scripts and agents use these to call the capd API.
      {#snippet action()}
        <Button variant="primary" onclick={() => (creating = true)}><Icon name="plus" size={15} />Create API key</Button>
      {/snippet}
    </Empty>
  {/snippet}
  {#snippet children(list)}
    <div class="flex flex-col gap-2">
      <Unfold open={list.some((k) => k.outdated)}>
        <p class="text-sm text-pretty text-destructive" role="status">
          Keys marked "From an older release" no longer work. Create a new key for each script that used one, then delete the old one.
        </p>
      </Unfold>
      <ul class="@container flex flex-col divide-y divide-border" aria-label="API keys">
        {#each list as k (k.id)}
          <li class="grid" transition:unfold><div class="min-h-0 min-w-0"><div class="flex items-center gap-3 py-2.5">
            <div class="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-1 text-sm @2xl:flex-row @2xl:items-center">
              <p class="flex min-w-0 items-center gap-2 font-medium @2xl:flex-1"><span class="truncate" title={k.name}>{k.name}</span>{#if k.app}<span class="flex shrink-0" title="Made by {k.app.name}"><AgentIcon id={agentIconId(k.app.name)} size={14} /><span class="sr-only">Made by {k.app.name}</span></span>{/if}</p>
              <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-muted-foreground tabular-nums @2xl:flex-nowrap @2xl:gap-x-6" title="Created {fullFmt.format(new Date(k.created))}{k.app ? ` by ${k.app.name}${k.app.connected ? '' : ', which is no longer connected'}` : ''}">
                {#if k.outdated}
                  <Tag tone="danger">From an older release</Tag>
                {:else}
                  <span class="shrink-0 @2xl:w-20"><Tag>{k.readonly ? "Read-only" : "Full access"}</Tag></span>
                  <span class="truncate @2xl:w-28">{reach(k)}</span>
                  <span class="shrink-0 @2xl:w-24 @2xl:text-end">{#if k.lastUsed !== undefined}{k.lastUsed ? `Used ${ago(Date.parse(k.lastUsed))}` : "Never used"}{/if}</span>
                {/if}
              </div>
            </div>
            <Menu width="w-44">
              {#snippet trigger(props)}
                <Button {...props} variant="ghost" size="sm" icon class="-me-1.5 shrink-0" loading={removing === k.id} aria-label="More for {k.name}">
                  <Icon name="more" size={16} stroke={3} />
                </Button>
              {/snippet}
              <MenuItem icon="trash" danger onselect={() => remove(k)}>Delete API key</MenuItem>
            </Menu>
          </div></div></li>
        {/each}
      </ul>
    </div>
  {/snippet}
</Ready>
</Swap>

<CreateApiKey bind:open={creating} oncreated={load} />
