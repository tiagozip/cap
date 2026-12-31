<script>
import { Button, Menu, MenuItem } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { ago, compact } from "../../lib/format.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import Avatar from "./Avatar.svelte";
import { isKeyList } from "./blocking.svelte.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import { drill, foldAt, profilePath, scoresVary, userName } from "./profile.js";
import { forgetTrust } from "./trust.js";

let { users, total, device = null, explore, range, onchange } = $props();

const OUTCOMES = {
  denied: ["Blocked", "text-destructive"],
  challenged: ["Asked for a code", "text-warning-ink"],
  failed: ["Failed", "text-destructive"],
  succeeded: ["Logged in", "text-muted-foreground"],
  checked: ["Checked", "text-muted-foreground"],
};
const { siteKey } = app.key;
let all = $state(false);
let adding = $state(null);
const shown = $derived(all ? users : users.slice(0, foldAt(users.length, 6)));
const rings = $derived(scoresVary(shown.map((a) => a.scores)));
const nameOf = (a) => userName(a.label, a.account, a.name);

const untrust = async (a, kind) => {
  const browser = kind === "browser";
  const what = browser ? "this device" : "the network it proved";
  const ok = await forgetTrust(
    siteKey,
    a.account,
    a.trust[`${kind}s`].map((value) => ({ kind, value })),
    {
      title: `Stop trusting ${what} for ${nameOf(a)}?`,
      message: `${browser ? device : "That network"} stops skipping Cap's checks for ${nameOf(a)}. The next login from there is checked like any other and may be asked for a code. It doesn't sign anyone out of your site.`,
      confirmText: "Stop trusting",
      done: `Cap no longer trusts ${what} for ${nameOf(a)}`,
    },
  );
  if (ok) onchange();
};
</script>

<EntityList size={users.length} more={users.length - shown.length} onmore={() => (all = true)}>
  {#each shown as a (a.account)}
    {@const [word, tone] = OUTCOMES[device && a.succeeded > 0 ? "succeeded" : a.outcome] ?? OUTCOMES.checked}
    {@const lists = a.lists.filter((l) => !isKeyList(siteKey, l.id)).map((l) => l.name).join(", ")}
    <EntityRow href={pageHref(profilePath("user", a.account))} primary={nameOf(a)} title="{nameOf(a)}, {a.account}" scores={rings ? a.scores : null}>
      {#snippet lead()}<Avatar text={a.label} account={a.account} src={a.avatar} />{/snippet}
      {#snippet sub()}<span class={tone}>{word}</span>, {ago(a.last)}{#if a.trusted}, {device ? "trusted" : "trusts this network"}{/if}{#if lists}, on {lists}{/if}{/snippet}
      {#snippet end()}
        <Menu width="w-60">
          {#snippet trigger(props)}<Button {...props} size="sm" variant="ghost" icon class="-me-2 text-muted-foreground" aria-label="Actions for {nameOf(a)}"><Icon name="more" size={14} /></Button>{/snippet}
          <MenuItem needs="rules" icon="list" onselect={() => (adding = a)}>Add user to list</MenuItem>
          {#if a.trust?.browsers.length}<MenuItem needs="accounts" icon="shieldOff" onselect={() => untrust(a, "browser")}>Stop trusting this device</MenuItem>{/if}
          {#if a.trust?.networks.length}<MenuItem needs="accounts" icon="shieldOff" onselect={() => untrust(a, "network")}>Stop trusting its network</MenuItem>{/if}
          <MenuItem icon="activity" onselect={() => drill(["type:account", `account:${a.account}`, ...explore, `range:${range}`])}>This user's events here</MenuItem>
        </Menu>
      {/snippet}
    </EntityRow>
  {/each}
</EntityList>
{#if shown.length === users.length && total > users.length}
  <p class="text-xs text-muted-foreground tabular-nums">Showing {users.length} of {compact(total)} users</p>
{/if}

{#if adding}
  <AccountListDialog kind="account" value={adding.account} name={nameOf(adding)} onLists={adding.lists} onclose={() => (adding = null)} onadded={onchange} />
{/if}
