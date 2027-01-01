<script>
import { onMount } from "svelte";
import { Button } from "../../components/cap/index.js";
import { signOut } from "../../lib/api.js";
import { loadMe } from "../../lib/me.svelte.js";
import TwoFactorDialog from "./TwoFactorDialog.svelte";

let dialog = $state();
let waiting = $state("");

onMount(loadMe);
</script>

<main id="main" tabindex="-1" class="grid min-h-dvh place-items-center bg-background p-6 text-foreground outline-none">
  <div class="flex w-full max-w-sm flex-col gap-5">
    <div class="flex flex-col gap-1.5">
      <h1 class="text-xl font-semibold tracking-tight text-balance">Set up two-factor codes</h1>
      <p class="text-sm text-pretty text-muted-foreground">This server requires a code from an authenticator app when you sign in.</p>
    </div>
    <div class="flex gap-2">
      <Button variant="primary" loading={!!waiting} progress="Opening" onclick={() => dialog.start("setup")}>Set up</Button>
      <Button onclick={() => signOut({ revoke: true })}>Sign out</Button>
    </div>
  </div>
</main>
<TwoFactorDialog bind:this={dialog} bind:waiting onfinished={() => location.reload()} />
