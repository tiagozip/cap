<script>
import { Button, Dialog } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app, loadKeys } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { withChanges } from "./form.js";

let { open = $bindable(false), siteKey, ondone } = $props();

let saving = $state("");

const turnOff = async (wipe) => {
  saving = wipe ? "delete" : "keep";
  const account = { enabled: false };
  const res = await api("PUT", `/keys/${siteKey}/config`, { account });
  if (!res?.success) {
    saving = "";
    toast(res?.error || "Couldn't turn off account protection", "error");
    return;
  }
  if (wipe) {
    const gone = await api("DELETE", `/keys/${siteKey}/accounts/data`);
    if (!gone?.success)
      toast(gone?.error || "Couldn't delete account data", "error");
  }
  if (app.key?.siteKey === siteKey) {
    app.key.config = withChanges(app.key.config, { account });
    ondone?.();
  }
  open = false;
  toast("Account protection is off");
  await loadKeys();
  saving = "";
};
</script>

<Dialog
  bind:open
  title="Turn off account protection?"
  description="Cap stops checking logins and signups, and the Accounts pages leave the sidebar. You can keep what Cap has collected or delete it for good."
>
  {#snippet footer()}
    <Button disabled={!!saving} onclick={() => (open = false)}>Cancel</Button>
    <Button loading={saving === "keep"} disabled={!!saving} onclick={() => turnOff(false)}>Keep data</Button>
    <Button variant="danger" loading={saving === "delete"} disabled={!!saving} onclick={() => turnOff(true)}>Delete data</Button>
  {/snippet}
</Dialog>
