<script>
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import Webhooks from "../rules/Webhooks.svelte";

let hooks = $state(null);
let error = $state("");

const load = () =>
  api("GET", "/settings/webhooks").then((h) => {
    hooks = Array.isArray(h) ? h : [];
    error = Array.isArray(h) ? "" : (h?.error ?? "Something went wrong");
  });
loadCatalog().then(load);
</script>

{#if hooks}
  <Webhooks scope="instance" bind:hooks {error} onchange={load} />
{/if}
