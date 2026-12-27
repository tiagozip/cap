<script>
import Icon from "../../components/Icon.svelte";
import { app, projectOf } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import Choice from "../protection/Choice.svelte";
import {
  ACCOUNT_KINDS,
  aboutAccounts,
  actionIn,
  listOptions,
  rulesOf,
  sharedAction,
  withListAction,
} from "../rules/list-actions.js";

let { list, store } = $props();
let picked = $state(null);

const own = $derived(rulesOf(store.rules, list.id));
const project = $derived(
  own.length ? own.every(aboutAccounts) : ACCOUNT_KINDS.has(list.holds),
);
const scope = $derived(
  project ? projectOf(app.key.siteKey)?.name : app.key.name,
);
const factor = $derived(own.find((r) => actionIn(r) === "harder")?.factor ?? 2);
const now = $derived(picked ?? sharedAction(own));
const ready = $derived(store.ready && !store.failed);

async function pick(action) {
  if (picked) return;
  picked = action;
  const { id, name, holds } = $state.snapshot(list);
  const res = await store.put(
    withListAction($state.snapshot(store.rules), { id, name, holds }, action),
  );
  picked = null;
  if (!res?.success)
    toast(res?.error || `Couldn't change ${list.name}`, "error");
}
</script>

<span class="flex min-w-0 items-center justify-between gap-2 {ready ? '' : 'invisible'}">
  <span class="flex max-w-full min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground" title={project ? `Every key in ${scope} does the same` : `Only on ${scope}, other keys choose for themselves`}><Icon name={project ? "folder" : "key"} size={14} class="shrink-0" /><span class="truncate">{scope}</span></span>
  {#key ready}<Choice value={now} {factor} options={listOptions(own, list.holds)} label="What to do with {list.name}" onpick={(v) => v !== sharedAction(own) && pick(v)} />{/key}
</span>
