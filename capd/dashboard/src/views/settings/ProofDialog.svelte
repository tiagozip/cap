<script>
import { Button, Dialog, Field } from "../../components/cap/index.js";
import { PasswordInput } from "../../components/ui/index.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let open = $state(false);
let current = $state("");
let error = $state("");
let busy = $state(false);
let attempt = null;
let settle = null;

export const prove = async (work) => {
  const r = await work("");
  if (r?.code !== "PASSWORD_NEEDED") return r;
  attempt = work;
  current = error = "";
  open = true;
  return new Promise((resolve) => (settle = resolve));
};

const finish = (r) => {
  settle?.(r);
  settle = null;
  open = false;
};

$effect(() => {
  if (open) return () => finish(null);
});

const submit = async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  const r = await attempt(current);
  busy = false;
  if (r?.code !== "PASSWORD_NEEDED") return finish(r);
  error = r.error;
  document.getElementById("proof-current")?.select();
};
</script>

<Dialog bind:open title="Enter your password">
  <form id="proof-form" class="flex flex-col gap-4 pb-2" novalidate onsubmit={submit}>
    <Field label="Current password" for="proof-current">
      <PasswordInput id="proof-current" autocomplete="current-password" bind:value={current} oninput={() => (error = "")} />
    </Field>
    <Unfold open={!!error}><p class="text-sm text-pretty text-destructive" role="alert">{error}</p></Unfold>
  </form>
  {#snippet footer()}
    <Button onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" form="proof-form" variant="primary" loading={busy} progress="Checking">Continue</Button>
  {/snippet}
</Dialog>
