<script>
import { Button, Dialog, Input, Row } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { locale } from "../../lib/locale.js";
import { app, loadKeys, navigate, projectOf } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";

let { empty = null } = $props();

const project = $derived(
  empty ??
    projectOf(app.key.siteKey) ?? {
      id: app.key.siteKey,
      name: app.key.name,
      keys: [{ siteKey: app.key.siteKey, name: app.key.name }],
    },
);

let open = $state(false);
let typed = $state("");
let busy = $state(false);
let counts = $state({});
let counting = null;

const accounts = $derived(counts[project.id] ?? null);
const matches = $derived(typed.trim() === project.name.trim());
const plural = (n, one, many) =>
  `${n.toLocaleString(locale)} ${n === 1 ? one : many}`;
const description = $derived(
  empty
    ? "It has no site keys, so no site stops working. You can't undo this."
    : `This deletes ${plural(project.keys.length, "key", "keys")}${accounts === null ? "" : ` and ${plural(accounts, "account", "accounts")}`} with their stats, rules, lists and webhooks. Sites using these keys stop working. You can't undo this.`,
);

function count() {
  const { id } = project;
  if (counting === id) return;
  counting = id;
  api("GET", `/projects/${id}`).then((res) => {
    if (counting === id) counting = null;
    if (res?.success) counts[id] = res.accounts;
  });
}

function start() {
  typed = "";
  open = true;
  if (accounts === null) count();
}

async function remove() {
  if (!matches || busy) return;
  busy = true;
  const res = await api("DELETE", `/projects/${project.id}`);
  busy = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't delete the project", "error");
    return;
  }
  open = false;
  toast("Project deleted");
  await loadKeys();
  const next = app.projects[0]?.keys[0]?.siteKey;
  if (next) {
    navigate({ view: "key", siteKey: next, tab: "activity" });
    return;
  }
  navigate({ view: "home" });
  app.key = null;
}
</script>

<Block id="sec-danger" title="Danger zone">
  <Row label="Delete project">
    <Button size="sm" class="self-start text-destructive @2xl/row:self-auto" onpointerenter={count} onfocus={count} aria-label="Delete project" onclick={start}>Delete</Button>
  </Row>
</Block>

<Dialog bind:open title="Delete {project.name}?" {description}>
  <form
    class="flex flex-col gap-1.5"
    onsubmit={(e) => {
      e.preventDefault();
      remove();
    }}
  >
    <label for="cfgDeleteProjectName" class="text-sm">Type <span class="font-medium select-all">{project.name}</span> to confirm</label>
    <Input id="cfgDeleteProjectName" autocomplete="off" spellcheck="false" bind:value={typed} />
  </form>
  {#snippet footer()}
    <Button disabled={busy} onclick={() => (open = false)}>Cancel</Button>
    <Button variant="danger" disabled={!matches} loading={busy} onclick={remove}>
      Delete project
    </Button>
  {/snippet}
</Dialog>
