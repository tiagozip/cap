<script>
import { flagAccent, flagImage, flagSide } from "../../../../src/flags.js";
import { Row } from "../../components/cap/index.js";
import { flag, setFlag } from "../../lib/ui.svelte.js";
import FlagSelect from "../../polish/flags/FlagSelect.svelte";

const load = () =>
  Promise.all([
    import("../../polish/flags/FlagDialog.svelte"),
    import("../../polish/flags/FlagChart.svelte"),
  ]);

let parts = $state.raw(null);
const Picker = $derived(parts?.[0].default);
const Chart = $derived(parts?.[1].default);

const pick = (id) =>
  setFlag(
    id && {
      id,
      image: flagImage(id, 5),
      side: flagSide(id),
      ...flagAccent(id),
    },
  );
</script>

<Row label="Charts style" inline>
  <FlagSelect
    label="Charts style"
    value={flag.value?.id ?? null}
    onready={load}
    onopen={async () => (parts = await load())}
  />
</Row>

{#if Picker}
  <Picker title="Charts style" plain value={flag.value?.id} onpick={pick} onclose={() => (parts = null)}>
    {#snippet preview(id)}<Chart {id} />{/snippet}
  </Picker>
{/if}
