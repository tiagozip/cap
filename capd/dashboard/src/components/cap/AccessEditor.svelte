<script>
import { app } from "../../lib/state.svelte.js";
import Swap from "../../polish/settings-c/Swap.svelte";
import GrantEditor from "./GrantEditor.svelte";
import Select from "./Select.svelte";

let {
  admin = $bindable(false),
  access = $bindable(),
  everything = true,
  instance = true,
  projects = app.projects,
} = $props();

const reach = $derived(admin ? "admin" : access.all ? "all" : "some");
const setReach = (next) => {
  admin = next === "admin";
  if (next === "admin") return;
  access = {
    all: next === "all" ? (access.all ?? { role: "viewer" }) : null,
    projects: access.projects,
  };
};
const uid = $props.id();
</script>

{#if everything}
  <div class="flex items-center justify-between gap-3">
    <label for="{uid}-reach" class="text-sm font-medium">Access</label>
    <Select
      id="{uid}-reach"
      aria-label="Access"
      options={[
        ["some", "Some projects"],
        ["all", "All projects"],
        ...(instance ? [["admin", "Instance admin"]] : []),
      ]}
      bind:value={() => reach, setReach}
    />
  </div>
{/if}
<Swap key={reach}>
  {#if reach === "admin"}
    <p class="text-sm text-pretty text-muted-foreground">Can do everything, including users, sign-in, updates and backups.</p>
  {:else if reach === "all"}
    <GrantEditor name="All projects" bind:grant={() => access.all, (all) => (access = { ...access, all })} />
  {:else}
    <div class="flex max-h-[min(24rem,50vh)] flex-col gap-1 overflow-y-auto">
      {#each projects as p (p.id)}
        <GrantEditor
          name={p.name}
          keys={p.keys}
          none
          bind:grant={
            () => access.projects[p.id] ?? null,
            (grant) => {
              const { [p.id]: _, ...rest } = access.projects;
              access = { ...access, projects: grant ? { ...rest, [p.id]: grant } : rest };
            }
          }
        />
      {:else}
        <p class="text-sm text-muted-foreground">Create a project first.</p>
      {/each}
    </div>
  {/if}
</Swap>
