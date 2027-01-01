<script>
import { untrack } from "svelte";
import {
  Button,
  Empty,
  Failed,
  PageHeader,
} from "../../components/cap/index.js";
import { canCreateKey, managesProject } from "../../lib/me.svelte.js";
import { app, navigate } from "../../lib/state.svelte.js";
import EmptyKeys from "./EmptyKeys.svelte";

let { section = null } = $props();

const project = $derived(app.projects.find((p) => p.id === app.route.id));
const settings = $derived(
  section === "settings" && managesProject(project?.id),
);

$effect(() => {
  const key = project?.keys[0]?.siteKey;
  if (key)
    untrack(() =>
      navigate({
        view: "key",
        siteKey: key,
        tab: section === "settings" ? "project" : "activity",
      }),
    );
});
</script>

{#if project && settings}
  {#await import("../config/EmptyProject.svelte") then { default: EmptyProject }}
    {#key project.id}<EmptyProject {project} />{/key}
  {:catch}
    <Failed what="project settings" />
  {/await}
{:else}
  <PageHeader title={project?.name ?? "Project not found"} bare />
  {#if project && canCreateKey(project.id)}
    <EmptyKeys {project} />
  {:else}
    <div class="grid flex-1 place-items-center px-4 pb-16">
      {#if project}
        <Empty art="keys" title="No site keys yet">Ask a project admin to add one.</Empty>
      {:else}
        <Empty art="search" title="This project doesn't exist">
          It may have been deleted.
          {#snippet action()}
            <Button onclick={() => navigate({ view: "home" })}>Go to your keys</Button>
          {/snippet}
        </Empty>
      {/if}
    </div>
  {/if}
{/if}
