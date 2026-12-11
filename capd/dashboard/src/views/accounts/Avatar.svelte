<script>
import Icon from "../../components/Icon.svelte";
import { accountPeople, wantLabels } from "../../lib/account-labels.svelte.js";
import { app } from "../../lib/state.svelte.js";
import { initial } from "./profile.js";

let { text, account = null, src = null, size = "sm" } = $props();

const short = $derived(
  /^[0-9a-f]{16}/i.test(account ?? "") ? account.slice(0, 16) : null,
);
const known = $derived(short ? accountPeople[short] : null);
const picture = $derived(src || known?.avatar || null);
const shown = $derived(known?.name || text || known?.label);
const hashed = $derived(!shown || /^[0-9a-f]{12,}$/i.test(shown));
const px = $derived(size === "lg" ? 40 : 24);
let failed = $state(null);

$effect(() => {
  if (short && !src && app.key?.siteKey) wantLabels(app.key.siteKey, [short]);
});
</script>

{#if picture && failed !== picture}
<img src={picture} alt="" width={px} height={px} loading="lazy" decoding="async" referrerpolicy="no-referrer" class="shrink-0 rounded-full bg-foreground/8 object-cover outline outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8 {size === 'lg' ? 'size-10' : 'size-6'}" onerror={() => (failed = picture)} />
{:else}
<span class="grid shrink-0 place-items-center rounded-full bg-foreground/8 font-medium text-muted-foreground {size === 'lg' ? 'size-10 text-base' : 'size-6 text-[11px]'}" aria-hidden="true">{#if hashed}<Icon name="user" size={size === "lg" ? 18 : 12} />{:else}{initial(shown)}{/if}</span>
{/if}
