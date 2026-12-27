<script>
import {
  Button,
  Checkbox,
  CopyText,
  Dialog,
  Field,
  Group,
  Icon,
  Input,
  LoadError,
  Menu,
  MenuItem,
  MenuSeparator,
  Switch,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { loadPanels, panelsOf } from "../panels/panels.svelte.js";

let { siteKey } = $props();

const PLACES = [
  ["profile", "User pages"],
  ["review", "Review"],
];

let panels = $derived(panelsOf(siteKey));
let failed = $state("");
let form = $state(null);
let open = $state(false);
let saving = $state(false);
let secret = $state(null);

const path = (id = "") => `/keys/${siteKey}/panels${id && `/${id}`}`;

async function load() {
  const res = await loadPanels(siteKey);
  failed = res?.panels ? "" : res?.error || "Couldn't load panels";
}
$effect(() => {
  load();
});

function edit(panel) {
  form = {
    id: panel?.id,
    name: panel?.name ?? "",
    url: panel?.url ?? "",
    places: Object.fromEntries(
      PLACES.map(([id]) => [id, panel?.places.includes(id) ?? true]),
    ),
    error: "",
    field: "",
  };
  open = true;
}

const fail = (field, error) => {
  form.error = error;
  form.field = field;
  document.getElementById(field)?.focus();
};

async function save(e) {
  e.preventDefault();
  if (!form.name.trim()) return fail("panelName", "Give the panel a name");
  if (!/^https?:\/\//i.test(form.url.trim()))
    return fail("panelUrl", "Enter the panel's URL, starting with https://");
  saving = true;
  const { id, name, url, places } = $state.snapshot(form);
  const res = await api(id ? "PUT" : "POST", path(id), {
    name,
    url: url.trim(),
    places: PLACES.map(([p]) => p).filter((p) => places[p]),
  });
  saving = false;
  if (!res?.success) {
    fail("", res?.error || "Couldn't save the panel");
    return;
  }
  open = false;
  if (res.secret) secret = { value: res.secret, title: "Panel added" };
  load();
}

async function toggle(panel, enabled) {
  panels = panels.map((p) => (p.id === panel.id ? { ...p, enabled } : p));
  const res = await api("PUT", path(panel.id), { enabled });
  if (!res?.success) toast(res?.error || "Couldn't change the panel", "error");
  load();
}

async function renew(panel) {
  const yes = await confirm({
    title: "Replace the signing secret?",
    message:
      "Cap signs with a new secret from now on, so update your server right after.",
    confirmText: "Replace secret",
  });
  if (!yes) return;
  const res = await api("PUT", path(panel.id), { newSecret: true });
  if (res?.secret) secret = { value: res.secret, title: "New signing secret" };
  else toast(res?.error || "Couldn't replace the secret", "error");
}

async function remove(panel) {
  const yes = await confirm({
    title: `Delete ${panel.name}?`,
    message: "It disappears from user pages and Review right away.",
    confirmText: "Delete panel",
    danger: true,
  });
  if (!yes) return;
  const place = panels.findIndex((p) => p.id === panel.id);
  panels = panels.filter((p) => p.id !== panel.id);
  const res = await api("DELETE", path(panel.id));
  if (res?.success) return load();
  if (!panels.some((p) => p.id === panel.id))
    panels = panels.toSpliced(place, 0, panel);
  toast(res?.error || "Couldn't delete the panel", "error");
}
</script>

<Group id="cfgPanels" title="Panels" description={panels && !panels.length ? "Show data from your own server, such as a user's posts, on their page and in Review." : undefined}>
  {#snippet action()}
    <Button size="sm" onclick={() => edit()}><Icon name="plus" size={14} />Add panel</Button>
  {/snippet}
  {#if failed && !panels}
    <LoadError class="py-4" message={failed} onretry={load} />
  {:else if !panels}
    <div aria-busy="true"></div>
  {:else if !panels.length}
    <p class="py-4 text-sm text-muted-foreground">No panels yet, <a class="text-foreground underline underline-offset-2" href="https://trycap.dev/guide/capd/account-panels" target="_blank" rel="noopener">read how to build one</a></p>
  {:else}
    {#each panels as panel (panel.id)}
      <div class="flex min-h-13 items-center gap-0.5 py-2">
        <div class="me-3 flex min-w-0 flex-1 flex-col text-sm sm:flex-row">
          <span class="truncate font-medium sm:w-[32%] sm:pe-4">{panel.name}</span>
          <span class="min-w-0 truncate text-muted-foreground" title={panel.url}>{panel.url.replace(/^https?:\/\//, "")}</span>
        </div>
        <Switch label="Show {panel.name}" checked={panel.enabled} onchange={(v) => toggle(panel, v)} />
        <Menu>
          {#snippet trigger(props)}<Button size="sm" variant="ghost" icon class="-me-2" aria-label="More for {panel.name}" {...props}><Icon name="more" size={16} stroke={3} /></Button>{/snippet}
          <MenuItem icon="edit" onselect={() => edit(panel)}>Edit</MenuItem>
          <MenuItem icon="key" onselect={() => renew(panel)}>Replace secret</MenuItem>
          <MenuSeparator />
          <MenuItem icon="trash" danger onselect={() => remove(panel)}>Delete</MenuItem>
        </Menu>
      </div>
    {/each}
  {/if}
</Group>

{#if form}
  <Dialog bind:open title={form.id ? "Edit panel" : "Add panel"}>
    <form id="panelForm" class="flex flex-col gap-4 pb-1" novalidate onsubmit={save}>
      <Field label="Name" for="panelName" error={form.field === "panelName" ? form.error : ""}>
        <Input id="panelName" invalid={form.field === "panelName"} aria-describedby={form.field === "panelName" ? "panelName-error" : undefined} oninput={() => (form.field = form.error = "")} maxlength="60" autocomplete="off" placeholder="Posts" bind:value={form.name} />
      </Field>
      <Field label="URL" for="panelUrl" help="Cap sends the user's ID here and shows what comes back." error={form.field === "panelUrl" ? form.error : ""}>
        <Input id="panelUrl" invalid={form.field === "panelUrl"} aria-describedby={form.field === "panelUrl" ? "panelUrl-error" : undefined} oninput={() => (form.field = form.error = "")} type="url" inputmode="url" autocomplete="off" placeholder="https://example.com/cap/posts" bind:value={form.url} />
      </Field>
      <fieldset class="flex flex-col gap-2.5">
        <legend class="mb-2 text-sm font-medium">Show on</legend>
        {#each PLACES as [id, label] (id)}
          <label class="flex w-fit cursor-pointer items-center gap-2 text-sm"><Checkbox {label} bind:checked={form.places[id]} />{label}</label>
        {/each}
      </fieldset>
      {#if form.error && !form.field}<p class="text-sm text-destructive" role="alert">{form.error}</p>{/if}
    </form>
    {#snippet footer()}
      <Button onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" form="panelForm" variant="primary" loading={saving}>{form.id ? "Save panel" : "Add panel"}</Button>
    {/snippet}
  </Dialog>
{/if}

{#if secret}
  <Dialog guard title={secret.title} description="Copy the signing secret now, Cap won't show it again. Your server uses it to check that a request came from Cap." onclose={() => (secret = null)}>
    <CopyText fit value={secret.value} label="Copy secret" />
    {#snippet footer()}<Button variant="primary" onclick={() => (secret = null)}>Done</Button>{/snippet}
  </Dialog>
{/if}
