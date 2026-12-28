<script>
import { Button, Dialog, Row, Select } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app, loadKeys, projectOf } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";

const NEW = "new";
const siteKey = app.key.siteKey;

let open = $state(false);
let to = $state("");
let busy = $state(false);

const project = $derived(projectOf(siteKey));
const shared = $derived((project?.keys.length ?? 0) > 1);
const targets = $derived([
  ...app.projects
    .filter((p) => p.id !== project?.id && p.keys.length)
    .map((p) => [p.id, p.name]),
  ...(shared ? [[NEW, "A new project"]] : []),
]);
const name = $derived(app.key?.name || siteKey);
const warning = $derived(
  !shared
    ? `${name} starts sharing that project's accounts. Its own account data is deleted for good.`
    : to === NEW
      ? `${name} stops sharing accounts and account rules with ${project.name}.`
      : `${name} stops using ${project.name}'s accounts and account rules and starts using that project's.`,
);

const start = () => {
  to = targets[0][0];
  open = true;
};

async function transfer() {
  if (busy) return;
  busy = true;
  const res =
    to === NEW
      ? await api("DELETE", `/projects/${project.id}/keys/${siteKey}`)
      : await api("POST", `/projects/${to}/keys`, { siteKey, discard: true });
  busy = false;
  if (!res || res.error) {
    toast(res?.error || "Couldn't transfer the key", "error");
    return;
  }
  open = false;
  await loadKeys();
  toast(`${name} is now in ${projectOf(siteKey)?.name ?? "its own project"}`);
}
</script>

{#if targets.length}
  <Row label="Transfer key">
    <Button size="sm" class="self-start @2xl/row:self-auto" aria-label="Transfer key" onclick={start}>Transfer</Button>
  </Row>
{/if}

<Dialog bind:open title="Transfer {name}?" description={warning}>
  <label class="flex flex-col gap-1.5 text-sm font-medium">
    To
    <Select class="w-full" options={targets} bind:value={to} />
  </label>
  {#snippet footer()}
    <Button disabled={busy} onclick={() => (open = false)}>Cancel</Button>
    <Button variant={shared ? "primary" : "danger"} loading={busy} onclick={transfer}>{shared ? "Transfer key" : "Transfer and delete data"}</Button>
  {/snippet}
</Dialog>
