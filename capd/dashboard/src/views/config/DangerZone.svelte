<script>
import {
  Button,
  CopyText,
  Dialog,
  Input,
  Row,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app, loadKeys, navigate } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import { setSecret } from "./secret.svelte.js";
import TransferKey from "./TransferKey.svelte";

let rotating = $state(false);
let step = $state("confirm");
let secret = $state("");

let deleting = $state(false);
let typed = $state("");
let busy = $state(false);

const keyName = $derived(app.key?.name ?? "");
const matches = $derived(typed.trim() === keyName.trim());

const openRotate = () => {
  step = "confirm";
  secret = "";
  rotating = true;
};

async function rotate() {
  if (step !== "confirm") return;
  step = "busy";
  const res = await api("POST", `/keys/${app.key.siteKey}/rotate-secret`);
  if (!res?.secretKey) {
    step = "confirm";
    toast(res?.error || "Couldn't reset the secret key", "error");
    return;
  }
  secret = res.secretKey;
  setSecret(res.secretKey);
  app.key.secretOutdated = false;
  const listed = app.keys.find((k) => k.siteKey === app.key.siteKey);
  if (listed) listed.secretOutdated = false;
  step = "done";
}

async function remove() {
  if (!matches || busy) return;
  busy = true;
  const res = await api("DELETE", `/keys/${app.key.siteKey}`);
  busy = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't delete the key", "error");
    return;
  }
  deleting = false;
  toast("Key deleted");
  await loadKeys();
  navigate(
    res.project ? { view: "project", id: res.project } : { view: "home" },
  );
  app.key = null;
}
</script>

<Block id="sec-danger" title="Danger zone">
  <TransferKey />
  <Row
    label="Reset secret key"
    help={app.key?.secretOutdated
      ? "This secret is from an older Cap release and /siteverify rejects it."
      : ""}
  >
    <Button
      size="sm"
      variant={app.key?.secretOutdated ? "danger" : "secondary"}
      class="self-start @2xl/row:self-auto {app.key?.secretOutdated ? '' : 'text-destructive'}"
      aria-label="Reset secret key"
      onclick={openRotate}
    >
      Reset
    </Button>
  </Row>
  <Row label="Delete key">
    <Button
      size="sm"
      class="self-start text-destructive @2xl/row:self-auto"
      aria-label="Delete key"
      onclick={() => {
        typed = "";
        deleting = true;
      }}
    >
      Delete
    </Button>
  </Row>
</Block>

{#snippet newSecret()}
  <CopyText fit value={secret} label="Copy secret key" />
{/snippet}

<Dialog
  bind:open={rotating}
  size="md"
  title={step === "done" ? "New secret key" : "Reset the secret key?"}
  description={step === "done"
    ? "The old secret stopped working. Put this one on your server."
    : "The current secret stops working right away, so /siteverify fails until your server has the new one."}
  children={step === "done" ? newSecret : undefined}
>
  {#snippet footer()}
    {#if step === "done"}
      <Button variant="primary" onclick={() => (rotating = false)}>Done</Button>
    {:else}
      <Button disabled={step === "busy"} onclick={() => (rotating = false)}>Cancel</Button>
      <Button variant="danger" loading={step === "busy"} onclick={rotate}>
        Reset secret key
      </Button>
    {/if}
  {/snippet}
</Dialog>

<Dialog
  bind:open={deleting}
  title="Delete {keyName}?"
  description="This deletes the key with its stats, rules and share links. Sites using it stop working. You can't undo this."
>
  <form
    class="flex flex-col gap-1.5"
    onsubmit={(e) => {
      e.preventDefault();
      remove();
    }}
  >
    <label for="ksDeleteName" class="text-sm">Type <span class="font-medium select-all">{keyName}</span> to confirm</label>
    <Input id="ksDeleteName" autocomplete="off" spellcheck="false" bind:value={typed} />
  </form>
  {#snippet footer()}
    <Button disabled={busy} onclick={() => (deleting = false)}>Cancel</Button>
    <Button variant="danger" disabled={!matches} loading={busy} onclick={remove}>
      Delete key
    </Button>
  {/snippet}
</Dialog>
