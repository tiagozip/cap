<script>
import { Button, Icon, Menu, MenuItem } from "../../components/cap/index.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "../../components/ui/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { api } from "../../lib/api.js";
import { nf } from "../../lib/locale.js";
import { toast } from "../../lib/ui.svelte.js";
import { forgetEvents } from "../../polish/event-detail/known.js";
import AccountListDialog from "../accounts/AccountListDialog.svelte";
import { applyBlocks, openBlock } from "../accounts/blocking.svelte.js";
import { LIST_KINDS } from "../accounts/lists.svelte.js";
import SelectionBar from "../accounts/SelectionBar.svelte";
import { downloadCsv } from "../accounts/selection.js";
import { drop } from "../explore/answers.js";
import { GROUPS, lowerLabel } from "../explore/fields.js";

let {
  siteKey,
  by = null,
  picked,
  count,
  rows = [],
  total = 0,
  everything = $bindable(false),
  ips = [],
  hasUsers = true,
  tree,
  range,
  onclear,
  onapplied,
} = $props();

const ENTITY = { account: "user", fp: "device", ip: "ip" };
const COLUMN = { user: "account", device: "fp", ip: "ip" };
const NOUNS = {
  user: ["user", "users"],
  device: ["device", "devices"],
  ip: ["IP", "IPs"],
};
const COLLECT_CAP = 5000;
const CHUNK = 100;

let chosen = $state(null);
let busy = $state(false);
let picks = $state(null);

const fixed = $derived(ENTITY[by]);
const entity = $derived(fixed ?? chosen ?? (hasUsers ? "user" : "ip"));
const direct = $derived(!everything && !!fixed);
const rowNoun = $derived(
  by
    ? [lowerLabel(GROUPS[by].one), lowerLabel(GROUPS[by].label)]
    : ["event", "events"],
);
const pickedName = $derived.by(() => {
  if (everything)
    return `All ${nf.format(total)} matching ${rowNoun[total === 1 ? 0 : 1]}`;
  if (count === 1 && fixed === "user" && accountLabels[picked[0]])
    return accountLabels[picked[0]];
  return by
    ? `${nf.format(count)} ${rowNoun[count === 1 ? 0 : 1]}`
    : nf.format(count);
});
const subject = $derived(
  direct
    ? pickedName
    : everything
      ? `every ${NOUNS[entity][0]} in these ${rowNoun[1]}`
      : `the ${NOUNS[entity][1]} in ${count === 1 ? `this ${rowNoun[0]}` : `${nf.format(count)} ${rowNoun[1]}`}`,
);

const filter = () => {
  const base = tree();
  if (everything) return base;
  const field = by ?? "id";
  const chunks = Array.from(
    { length: Math.ceil(picked.length / CHUNK) },
    (_, i) => ({
      field,
      op: "in",
      value: picked.slice(i * CHUNK, (i + 1) * CHUNK),
    }),
  );
  const only = chunks.length === 1 ? chunks[0] : { $or: chunks };
  return { $and: [...(base?.$and ?? []), only] };
};

const done = () => {
  drop();
  forgetEvents();
  onapplied();
};

const targets = () => picked.map((value) => ({ kind: fixed, value }));

const block = (action) =>
  openBlock({
    siteKey,
    action,
    onapplied: done,
    ...(direct
      ? { targets: targets(), name: pickedName }
      : {
          entity,
          filter: filter(),
          range: range(),
          name: subject,
          within: everything
            ? undefined
            : `the selected ${rowNoun[count === 1 ? 0 : 1]}`,
        }),
  });

const unblock = async () => {
  busy = true;
  await applyBlocks(
    siteKey,
    {
      action: "unblock",
      ...(direct
        ? { targets: targets() }
        : { entity, filter: filter(), range: range() }),
    },
    { onapplied: done },
  );
  busy = false;
};

const collect = async () => {
  if (direct) return rows.filter((r) => picked.includes(r.value));
  const out = [];
  const filters = filter();
  for (let page = 0; out.length < COLLECT_CAP; page++) {
    const res = await api("POST", `/keys/${siteKey}/explore`, {
      range: range(),
      filters,
      groupBy: COLUMN[entity],
      sort: "events",
      page,
      pageSize: 200,
      chart: false,
    });
    if (!res || res.error) {
      toast(res?.error ?? `Couldn't load the ${NOUNS[entity][1]}`, "error");
      return null;
    }
    out.push(...res.rows);
    if (res.rows.length < 200 || out.length >= res.total) break;
    if (out.length >= COLLECT_CAP)
      toast(
        `Only the first ${nf.format(COLLECT_CAP)} of ${nf.format(res.total)} ${NOUNS[entity][1]} are included`,
      );
  }
  if (!out.length) toast(`No ${NOUNS[entity][1]} in this selection`, "error");
  return out.slice(0, COLLECT_CAP);
};

const add = async () => {
  busy = true;
  const found = await collect();
  busy = false;
  if (!found?.length) return;
  picks = {
    values: found.map((r) => r.value),
    name: direct
      ? pickedName
      : `${nf.format(found.length)} ${NOUNS[entity][found.length === 1 ? 0 : 1]}`,
  };
};

const save = async () => {
  busy = true;
  const found = await collect();
  busy = false;
  if (!found?.length) return;
  const named = entity === "user";
  downloadCsv(
    `cap-${entity}s-selected.csv`,
    [
      entity,
      ...(named ? ["email"] : []),
      "takeover",
      "abuse",
      "bot",
      "events",
      "last_seen",
    ],
    found.map((r) => [
      r.value,
      ...(named ? [accountLabels[r.value] ?? ""] : []),
      r.scores?.ato,
      r.scores?.abuse,
      r.scores?.bot,
      r.events,
      new Date(r.last).toISOString(),
    ]),
  );
};

const copyIps = async () => {
  try {
    await writeClipboard(ips.join("\n"));
    toast(`Copied ${ips.length} ${ips.length === 1 ? "IP" : "IPs"}`);
  } catch {
    toast("Couldn't copy to the clipboard", "error");
  }
};
</script>

{#snippet extra()}
  {#if !everything && total > count}
    <div class="sm:hidden"><MenuItem icon="checks" onselect={() => (everything = true)}>Select all {nf.format(total)}</MenuItem></div>
  {/if}
  {#if ips.length && !everything}
  <MenuItem icon="copy" onselect={copyIps}>Copy IPs</MenuItem>
  {/if}
{/snippet}

<SelectionBar
  label={everything ? pickedName : `${pickedName} selected`}
  {busy}
  onblock={() => block("block")}
  onchallenge={() => block("challenge")}
  onunblock={unblock}
  onadd={add}
  onexport={save}
  {onclear}
  more={!everything && (ips.length || total > count) ? extra : undefined}
>
  {#snippet lead()}
    {#if !everything && total > count}
      <Button size="sm" variant="ghost" class="text-muted-foreground tabular-nums max-sm:hidden" onclick={() => (everything = true)}>Select all {nf.format(total)}</Button>
    {/if}
    {#if !fixed}
      <Menu side="top" align="start" width="w-44">
        {#snippet trigger(props)}
          <Button {...props} size="sm" variant="ghost" class="gap-1.5 pe-1.5">
            <span class="text-muted-foreground max-sm:sr-only">Act on</span>
            {NOUNS[entity][1]}
            <Icon name="selector" size={13} class="text-muted-foreground" />
          </Button>
        {/snippet}
        <DropdownMenuRadioGroup bind:value={() => entity, (v) => (chosen = v)}>
          {#each Object.entries(NOUNS) as [id, [, many]] (id)}
            <DropdownMenuRadioItem value={id}>Their {many}</DropdownMenuRadioItem>
          {/each}
        </DropdownMenuRadioGroup>
      </Menu>
    {/if}
  {/snippet}
</SelectionBar>

{#if picks}
  <AccountListDialog
    kind={LIST_KINDS[entity]}
    values={picks.values}
    name={picks.name}
    onclose={() => (picks = null)}
    onadded={done}
  />
{/if}
