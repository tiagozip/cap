<script>
import Icon from "../../components/Icon.svelte";
import { accountPeople, wantLabels } from "../../lib/account-labels.svelte.js";
import { app } from "../../lib/state.svelte.js";
import { initial } from "./profile.js";

let { text, account = null, src = null, size = "sm", lookup = true } = $props();

const short = $derived(
  /^[0-9a-f]{16}/i.test(account ?? "") ? account.slice(0, 16) : null,
);
const known = $derived(short ? accountPeople[short] : null);
const picture = $derived(src || known?.avatar || null);
const shown = $derived(known?.name || text || known?.label);
const hashed = $derived(!shown || /^[0-9a-f]{12,}$/i.test(shown));
const px = $derived(size === "lg" ? 40 : 24);
let failed = $state(null);
let loaded = $state(null);
const pictured = $derived(!!picture && loaded === picture);

$effect(() => {
  if (lookup && short && !src && !known?.name && app.key?.siteKey)
    wantLabels(app.key.siteKey, [short]);
});
</script>

<span class="relative grid shrink-0 place-items-center overflow-hidden rounded-[30%] bg-foreground/8 font-medium text-muted-foreground {size === 'lg' ? 'size-10 text-base' : 'size-6 text-[11px]'}" aria-hidden="true">
  {#if !pictured}{#if hashed}<Icon name="user" size={size === "lg" ? 18 : 12} />{:else}{initial(shown)}{/if}{/if}
  {#if picture && failed !== picture}
    <img src={picture} alt="" width={px} height={px} loading="lazy" decoding="async" referrerpolicy="no-referrer" class="absolute inset-0 size-full rounded-[30%] object-cover {pictured ? 'outline outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8' : 'opacity-0'}" onload={() => (loaded = picture)} onerror={() => (failed = picture)} />
  {/if}
</span>
