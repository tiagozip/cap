<script>
import { untrack } from "svelte";
import {
  Button,
  Empty,
  Icon,
  Menu,
  MenuItem,
  PageHeader,
  toast,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { canCreateKey, managesProject } from "../../lib/me.svelte.js";
import { app, loadKeys, navigate } from "../../lib/state.svelte.js";
import { confirm } from "../../lib/ui.svelte.js";

const project = $derived(app.projects.find((p) => p.id === app.route.id));
const creates = $derived(canCreateKey(project?.id));
const manages = $derived(managesProject(project?.id));
let busy = $state(false);

$effect(() => {
  const key = project?.keys[0]?.siteKey;
  if (key)
    untrack(() => navigate({ view: "key", siteKey: key, tab: "activity" }));
});

const create = () => {
  app.createKeyProject = project.id;
  app.createKeyOpen = true;
};

async function remove() {
  if (busy) return;
  const ok = await confirm({
    title: `Delete ${project.name}?`,
    message: "It has no site keys yet, so nothing else is removed.",
    confirmText: "Delete project",
    danger: true,
  });
  if (!ok) return;
  busy = true;
  const res = await api("DELETE", `/projects/${project.id}`);
  busy = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't delete the project", "error");
    return;
  }
  toast("Project deleted");
  await loadKeys();
  navigate({ view: "home" });
}
</script>

{#snippet actions()}
  <Menu width="w-52">
    {#snippet trigger(props)}
      <Button {...props} size="md" class="pe-3" disabled={busy}>
        Actions
        <Icon name="down" size={14} class="text-muted-foreground" />
      </Button>
    {/snippet}
    {#if creates}<MenuItem icon="plus" onselect={create}>Create site key</MenuItem>{/if}
    {#if manages}<MenuItem icon="trash" danger onselect={remove}>Delete project</MenuItem>{/if}
  </Menu>
{/snippet}

<PageHeader title={project?.name ?? "Project not found"} actions={project && (creates || manages) ? actions : undefined} />

<div class="grid flex-1 place-items-center px-4 pb-16">
  {#if project}
    <Empty art="keys" title="No site keys yet">
      {creates ? "Keys in this project share the same accounts and lists." : "Ask a project admin to add a site key."}
      {#snippet action()}
        {#if creates}<Button variant="primary" onclick={create}>
          <Icon name="plus" size={14} />
          Create site key
        </Button>{/if}
      {/snippet}
    </Empty>
  {:else}
    <Empty art="search" title="This project doesn't exist">
      It may have been deleted.
      {#snippet action()}
        <Button onclick={() => navigate({ view: "home" })}>Go to your keys</Button>
      {/snippet}
    </Empty>
  {/if}
</div>
