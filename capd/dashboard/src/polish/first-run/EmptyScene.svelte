<script>
import { Button, Icon } from "../../components/cap/index.js";
import { Kbd } from "../../components/ui/kbd/index.js";
import { app } from "../../lib/state.svelte.js";
import Cap from "../../views/login/Cap.svelte";
</script>

<div class="grid flex-1 place-items-center overflow-clip px-4 pb-16">
  <div class="flex w-full max-w-sm flex-col items-center text-center">
    <div class="mb-5" style:--cap="4rem"><Cap /></div>
    <h2 class="text-xl font-semibold text-balance">Create your first site key</h2>
    <div class="mt-6 flex flex-wrap justify-center gap-2">
      <Button variant="primary" onclick={() => (app.createKeyOpen = true)}>
        <Icon name="plus" size={14} />
        Create site key
        <Kbd class="ms-1 max-sm:hidden border-transparent bg-background/15 text-current">C</Kbd>
      </Button>
      <Button href="https://trycap.dev/guide/capd/" target="_blank" rel="noopener">
        Read the guide
        <Icon name="external" size={14} />
      </Button>
    </div>
  </div>
</div>
