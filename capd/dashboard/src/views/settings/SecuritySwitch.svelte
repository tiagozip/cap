<script>
import { Switch } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { loadMe, me } from "../../lib/me.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import AccountRow from "./AccountRow.svelte";
import ProofDialog from "./ProofDialog.svelte";

let { icon, label, field } = $props();

let on = $state(!!me.person?.[field]);
let prover = $state(null);

const save = async () => {
  const r = await prover.prove((current) =>
    api("PUT", "/me/security", { [field]: on, ...(current && { current }) }),
  );
  if (r && !r.success) toast(r.error || "Couldn't save that", "error");
  await loadMe();
  on = !!me.person?.[field];
};
</script>

<AccountRow {icon} {label}>
  <Switch {label} bind:checked={on} onchange={save} />
</AccountRow>
<ProofDialog bind:this={prover} />
