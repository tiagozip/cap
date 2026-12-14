<script>
import { Card } from "../../components/ui/index.js";
import { app } from "../../lib/state.svelte.js";
import { setup } from "../../polish/first-run/setup.svelte.js";

const siteKey = app.key.siteKey;
const skipped = (() => {
  try {
    return localStorage.getItem(`cap_onboarded:${siteKey}`) === "1";
  } catch {
    return false;
  }
})();
let Checklist = $state(null);
if (!skipped)
  import("../../polish/first-run/Checklist.svelte").then((m) => {
    Checklist = m.default;
  });
const reserve = $derived(
  !setup[siteKey]?.hidden &&
    (Checklist
      ? (setup[siteKey]?.startedDone ?? null) === null
      : setup[siteKey]?.startedDone !== true),
);
</script>

{#if !skipped}
  {#if reserve}
    <Card variant="layered" class="h-155 sm:h-112 lg:h-100" aria-hidden="true" />
  {/if}
  {#if Checklist}<Checklist />{/if}
{/if}
