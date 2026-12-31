<script>
import { PageHeader, RangePicker } from "../../components/cap/index.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import ProfileBody from "./ProfileBody.svelte";
import { KINDS, RANGES } from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";

let { kind } = $props();

const { id } = app.route;
const { tab, all } = $derived(KINDS[kind]);
let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
</script>

<ProfileBody {kind} {id} {range} onrange={(r) => (range = r)}>
  {#snippet top(title)}
    <PageHeader {title} back={{ href: pageHref(`/keys/${app.key.siteKey}/${tab}`), label: all }}>
      {#snippet actions()}{#if kind === "cluster"}<RangePicker value={range} ranges={RANGES} dates onchange={(r) => (range = r)} />{/if}{/snippet}
    </PageHeader>
  {/snippet}
</ProfileBody>
