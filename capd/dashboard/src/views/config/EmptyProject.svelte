<script>
import { untrack } from "svelte";
import { PageHeader } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { loadKeys } from "../../lib/state.svelte.js";
import SaveBar from "../../polish/key-settings/SaveBar.svelte";
import OnePage from "../../polish/settings-c/OnePage.svelte";
import Users from "../settings/Users.svelte";
import DeleteProject from "./DeleteProject.svelte";
import Project from "./Project.svelte";

let { project } = $props();

let bar = $state(null);
let name = $state(untrack(() => project.name));
let error = $state("");
let failure = $state("");
let saving = $state(false);
let undo = $state(null);

const dirty = $derived(name.trim() !== project.name);
const items = $derived(
  dirty
    ? [
        {
          key: "projectName",
          label: "Project name",
          from: project.name,
          to: name.trim() || "Empty",
        },
      ]
    : [],
);
$effect(() => {
  name;
  untrack(() => {
    error = "";
    failure = "";
  });
});

const save = async () => {
  if (saving || !dirty) return;
  const to = name.trim();
  if (!to) {
    error = "Give this project a name.";
    document.getElementById("cfgProjectName")?.focus();
    return;
  }
  const before = project.name;
  saving = true;
  const res = await api("PATCH", `/projects/${project.id}`, { name: to });
  if (!res || res.error) failure = res?.error || "Couldn't rename the project";
  else {
    await loadKeys();
    name = project.name;
    undo = () => (name = before);
  }
  saving = false;
};
</script>

<PageHeader title="Project settings" />

<OnePage>
  <form
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <Project {project} bind:name {error} />
  </form>
  <Users {project} id="sec-users" />
  <DeleteProject empty={project} />
</OnePage>

<svelte:window
  onbeforeunload={(e) => {
    if (dirty) e.preventDefault();
  }}
/>

<SaveBar bind:bar bind:undo {dirty} {items} invalid={!!error} error={failure} {saving} onsave={save} ondiscard={() => {
  const kept = name;
  name = project.name;
  return () => (name = kept);
}} />
