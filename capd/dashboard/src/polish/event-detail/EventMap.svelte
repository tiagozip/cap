<script module>
import { lazy } from "../../views/accounts/lazy.js";

const loadMap = lazy(() => import("../../views/events/IpMap.svelte"));
</script>

<script>
import { Button } from "../../components/cap/index.js";

let { event: e, onfail } = $props();

let map = $state.raw(loadMap());
</script>

<div class="absolute inset-0">
  {#await map then IpMap}
    <div class="absolute inset-0"><IpMap lat={e.lat} lon={e.lon} label={e.city ?? ""} still {onfail} /></div>
  {:catch}
    <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-muted-foreground" role="alert">
      Couldn't load the map
      <Button size="sm" onclick={() => (map = loadMap())}>Try again</Button>
    </div>
  {/await}
</div>
