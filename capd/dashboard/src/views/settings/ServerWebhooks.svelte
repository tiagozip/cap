<script>
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Webhooks from "../rules/Webhooks.svelte";
import Network from "./Network.svelte";

let { onapplied } = $props();

let hooks = $state(recall("/settings/webhooks") ?? null);
let error = $state("");

const load = () =>
  Promise.all([api("GET", "/settings/webhooks"), loadCatalog()]).then(([h]) => {
    hooks = Array.isArray(h) ? h : [];
    error = Array.isArray(h) ? "" : (h?.error ?? "Something went wrong");
  });
load();
$effect(() => {
  if (hooks && !error) remember("/settings/webhooks", $state.snapshot(hooks));
});
</script>

<Webhooks scope="instance" bind:hooks {error} onchange={load}>
  <div id="settings-addresses" class="scroll-mt-20 max-md:scroll-mt-28"><Network part="addresses" {onapplied} /></div>
</Webhooks>
