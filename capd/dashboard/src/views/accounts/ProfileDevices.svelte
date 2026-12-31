<script>
import { pawName } from "../../../../src/policy/pawname.js";
import { Button, Menu, MenuItem } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { api } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import { isKeyList } from "./blocking.svelte.js";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import {
  deviceName,
  drill,
  foldAt,
  profilePath,
  scoresVary,
} from "./profile.js";
import { forgetOne } from "./trust.js";

let { devices, total, user = null, explore, range, onchange } = $props();

const { siteKey } = app.key;
let all = $state(false);
let adding = $state(null);
const shown = $derived(
  all ? devices : devices.slice(0, foldAt(devices.length, 8)),
);
const rings = $derived(scoresVary(shown.map((d) => d.scores)));

const removeFrom = async (l, fp) => {
  const ok = await confirm({
    title: `Remove from ${l.name}?`,
    message: `Rules that use ${l.name} stop matching ${pawName(fp)}.`,
    confirmText: "Remove from list",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", `/lists/${l.id}/items`, {
    items: [{ kind: "visitor", value: fp }],
  });
  if (!r?.success) return toast(r?.error || "Couldn't remove it", "error");
  toast(`Removed from ${l.name}`);
  onchange();
};
</script>

<EntityList size={devices.length} more={devices.length - shown.length} onmore={() => (all = true)}>
  {#each shown as d (d.fp)}
    {@const name = pawName(d.fp)}
    {@const lists = d.lists.filter((l) => !isKeyList(siteKey, l.id)).map((l) => l.name).join(", ")}
    <EntityRow href={pageHref(profilePath("device", d.fp))} primary={name} title="Device {d.fp}, {deviceName(d)}" secondary={[ago(d.last), d.failed && `${compact(d.failed)} failed`, d.trusted && "trusted", lists && `on ${lists}`].filter(Boolean).join(", ")} scores={rings ? d.scores : null}>
      {#snippet lead()}<DeviceIcon device={d} />{/snippet}
      {#snippet end()}
        <Menu width="w-52">
          {#snippet trigger(props)}<Button {...props} size="sm" variant="ghost" icon class="-me-2 text-muted-foreground" aria-label="Actions for {name}"><Icon name="more" size={14} /></Button>{/snippet}
          <MenuItem needs="rules" icon="list" onselect={() => (adding = d)}>Add to list</MenuItem>
          {#each d.lists as l (l.id)}<MenuItem needs="rules" icon="x" onselect={() => removeFrom(l, d.fp)}>Remove from {l.name}</MenuItem>{/each}
          {#each user?.browsers.filter((b) => b.fp === d.fp) as b (b.id)}<MenuItem needs="accounts" icon="shieldOff" onselect={async () => (await forgetOne(siteKey, user.account, user.name, "browser", b, name)) && onchange()}>Stop trusting</MenuItem>{/each}
          <MenuItem icon="activity" onselect={() => drill([...explore, `fp:${d.fp}`, `range:${range}`])}>{user ? "This user's events on it" : "Its events on this IP"}</MenuItem>
          <MenuItem icon="activity" onselect={() => drill([`fp:${d.fp}`, `range:${range}`])}>All its events</MenuItem>
        </Menu>
      {/snippet}
    </EntityRow>
  {/each}
</EntityList>
{#if shown.length === devices.length && total > devices.length}
  <p class="text-xs text-muted-foreground tabular-nums">Showing {devices.length} of {compact(total)} devices</p>
{/if}

{#if adding}
  <AccountListDialog kind="visitor" value={adding.fp} name={pawName(adding.fp)} onLists={adding.lists} onclose={() => (adding = null)} onadded={onchange} />
{/if}
