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
const busy = app.keys.find((k) => k.siteKey === siteKey)?.solvesLast24h > 0;
const reserve = $derived(
  !busy &&
    !setup[siteKey]?.hidden &&
    (Checklist
      ? (setup[siteKey]?.startedDone ?? null) === null
      : setup[siteKey]?.startedDone !== true),
);
</script>

{#if !skipped}
  {#if reserve}
    <Card variant="layered" class="h-132 sm:h-97 xl:h-76" aria-hidden="true" />
  {/if}
  {#if Checklist}<Checklist />{/if}
{/if}
