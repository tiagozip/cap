<script>
import { Row, Select } from "../../components/cap/index.js";
import { durationText, unitsFrom } from "../../lib/duration.js";
import { askDuration } from "../../lib/ui.svelte.js";

let { id, hours = $bindable() } = $props();

const COMMON = { 24: "Every day", 168: "Every week", 720: "Every month" };
const every = (h) =>
  COMMON[h] ?? (h === 1 ? "Every hour" : `Every ${durationText(h * 3600)}`);
const options = $derived([
  ...[...new Set([6, 24, 168, 720, hours])]
    .sort((a, b) => a - b)
    .map((h) => [String(h), every(h)]),
  ["custom", "Custom..."],
]);

let value = $state("");
$effect.pre(() => {
  value = String(hours);
});

const pick = async () => {
  if (value !== "custom") {
    hours = Number(value);
    return;
  }
  const seconds = await askDuration({
    title: "Download every",
    verb: "Choose",
    units: unitsFrom(3600),
    min: 3600,
    max: 31_536_000,
    value: hours * 3600,
  });
  if (seconds) hours = seconds / 3600;
  value = String(hours);
};
</script>

<Row inline label="Download" for={id}>
  <Select {id} class="ms-3 shrink-0" {options} bind:value onchange={pick} />
</Row>
