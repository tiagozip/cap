<script>
import { untrack } from "svelte";
import {
  Button,
  Dialog,
  Field,
  Input,
  Segmented,
  Select,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import {
  EVENT_NAMES,
  FIELD_NAMES,
  metricSentence,
  WINDOW_NAMES,
} from "./metrics.js";

let { siteKey, metric = null, onsaved, onclose } = $props();

const FIELDS = Object.entries(FIELD_NAMES).map(([id, [one]]) => [
  id,
  `${one.charAt(0).toUpperCase()}${one.slice(1)}`,
]);

let draft = $state(
  untrack(() => ({
    name: metric?.name ?? "",
    count: metric?.count ?? "events",
    of: metric?.of ?? "account",
    per: metric?.per ?? "ip",
    event: metric?.event ?? "login:failed",
    window: metric?.window ?? "1h",
  })),
);
let busy = $state(false);
let error = $state("");

const shape = $derived({
  count: draft.count,
  per: draft.per,
  window: draft.window,
  ...(draft.count === "distinct" && { of: draft.of }),
  ...(draft.event.trim() && { event: draft.event.trim() }),
});
const sentence = $derived(metricSentence(shape));
const body = $derived({
  name: draft.name.trim() || sentence.slice(0, 80),
  ...shape,
});
const changed = $derived(
  !!metric &&
    ["count", "of", "per", "event", "window"].some(
      (k) => (metric[k] ?? "") !== (body[k] ?? ""),
    ),
);

async function save() {
  if (body.count === "distinct" && body.of === body.per) {
    error = "Count a different field than the one it's kept per.";
    return;
  }
  busy = true;
  error = "";
  const res = metric
    ? await api("PUT", `/keys/${siteKey}/metrics/${metric.id}`, body)
    : await api("POST", `/keys/${siteKey}/metrics`, body);
  busy = false;
  if (!res?.success) {
    error = res?.error ?? "Couldn't save this metric";
    return;
  }
  onsaved(res.metric);
}
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || busy) return;
    e.preventDefault();
    save();
  }}
/>

<Dialog title={metric ? "Edit metric" : "Add metric"} size="md" guard {onclose}>
  <div class="flex flex-col gap-4">
    <Field label="Name" for="metricName" optional>
      <Input
        id="metricName"
        maxlength={80}
        placeholder={sentence}
        bind:value={draft.name}
      />
    </Field>

    <div class="flex flex-col gap-1.5">
      <span class="text-sm font-medium">Count</span>
      <Segmented
        label="Count"
        size="sm"
        bind:value={draft.count}
        options={[
          ["events", "Events"],
          ["distinct", "Different values"],
        ]}
      />
    </div>

    <div class="grid gap-4 sm:grid-cols-2">
      {#if draft.count === "distinct"}
        <Field label="Of" for="metricOf">
          <Select id="metricOf" bind:value={draft.of} options={FIELDS.filter(([id]) => id !== draft.per)} />
        </Field>
      {/if}
      <Field label="Per" for="metricPer">
        <Select id="metricPer" bind:value={draft.per} options={FIELDS} />
      </Field>
    </div>

    <Field label="Event" for="metricEvent" optional help="Counts actions that are this or start with it, so login covers attempts, failures and successes.">
      <Input id="metricEvent" maxlength={128} list="metricEvents" placeholder="Every account event" bind:value={draft.event} />
    </Field>
    <datalist id="metricEvents">
      {#each Object.entries(EVENT_NAMES) as [value, label] (value)}
        <option {value}>{label}</option>
      {/each}
    </datalist>

    <div class="flex flex-col gap-1.5">
      <span class="text-sm font-medium">Window</span>
      <Segmented
        label="Window"
        size="sm"
        bind:value={draft.window}
        options={Object.entries(WINDOW_NAMES)}
      />
    </div>

    <p class="text-sm text-pretty text-muted-foreground">{sentence}.{changed ? " Changing what it counts starts it again from zero." : ""}</p>

    {#if error}
      <p class="text-sm text-destructive" role="alert">{error}</p>
    {/if}
  </div>

  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" loading={busy} aria-keyshortcuts="Meta+Enter Control+Enter" onclick={save}>{metric ? "Save metric" : "Add metric"}</Button>
  {/snippet}
</Dialog>
