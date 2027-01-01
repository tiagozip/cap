<script>
import { AREAS, roleName } from "../../lib/grants.js";
import { app } from "../../lib/state.svelte.js";
import AccountRow from "./AccountRow.svelte";

let { admin = false, access, names = {} } = $props();

const limits = ({ areas = {}, keys = [] }) =>
  [
    ...AREAS.filter(([id]) => areas[id] !== undefined).map(
      ([id, label, levels]) =>
        `${label}: ${levels.find(([v]) => v === areas[id])?.[1].toLowerCase()}`,
    ),
    keys.length &&
      `Only ${keys.map((sk) => app.keys.find((k) => k.siteKey === sk)?.name ?? sk).join(", ")}`,
  ]
    .filter(Boolean)
    .join(" / ");

const grants = $derived([
  ...(access?.all?.role ? [["all", "All projects", access.all]] : []),
  ...Object.entries(access?.projects ?? {}).map(([pid, grant]) => [
    pid,
    names[pid] ??
      app.projects.find((p) => p.id === pid)?.name ??
      "Removed project",
    grant,
  ]),
]);
</script>

{#if admin}
  <AccountRow icon="server" label="Everything on this server" />
{:else}
  {#each grants as [pid, label, grant] (pid)}
    <AccountRow icon="folder" {label} value={roleName(grant.role)} detail={limits(grant)} columns />
  {/each}
{/if}
