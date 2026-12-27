<script>
import { untrack } from "svelte";
import { SIGNAL_LABELS } from "../../../../src/policy/reasons.js";
import {
  Button,
  Dialog,
  Field,
  Icon,
  Input,
  Select,
  Switch,
} from "../../components/cap/index.js";
import { catalog } from "../../lib/catalog.svelte.js";
import { NO_VALUE_OPS, OP_LABELS, shortField } from "../rules/rules.js";

let { signal, lists = [], onsave, onclose } = $props();

const STAGES = [
  ["account", "About the account"],
  ["request", "About the request"],
  ["result", "About the solve"],
];
const blank = () => ({ field: "account_signal", op: "has", value: "" });

let draft = $state(
  untrack(() =>
    structuredClone(
      $state.snapshot(signal) ?? {
        name: "",
        description: "",
        match: "all",
        enabled: true,
        conditions: [blank()],
        weights: { takeover: 0, abuse: 20 },
      },
    ),
  ),
);
for (const c of draft.conditions)
  if (Array.isArray(c.value)) c.value = c.value.join(", ");

let error = $state("");
let nameError = $state("");
let busy = $state(false);
let nameInput = $state(null);

const typeOf = (c) => catalog.fields[c.field]?.type ?? "string";
const accountSignals = Object.entries(SIGNAL_LABELS)
  .filter(([id]) => !id.startsWith("custom_"))
  .toSorted((a, b) => a[1].localeCompare(b[1]));
const fieldsIn = (stage) =>
  Object.entries(catalog.fields).filter(
    ([id, f]) => f.stage === stage && !id.startsWith("metric:"),
  );

function setField(c, field) {
  c.field = field;
  const type = catalog.fields[field].type;
  c.op = catalog.ops[type][0];
  c.value = type === "list" ? (lists[0]?.id ?? "") : "";
  if (type !== "header" && type !== "keyed") delete c.header;
}

$effect(() => {
  const first = lists[0]?.id;
  if (!first) return;
  for (const c of draft.conditions)
    if (typeOf(c) === "list" && !c.value) c.value = first;
});

async function save() {
  if (!draft.name.trim()) {
    nameError = "Give the rule a name so it reads well on events.";
    nameInput?.focus();
    return;
  }
  busy = true;
  error = "";
  const res = await onsave({
    ...$state.snapshot(draft),
    name: draft.name.trim(),
    description: draft.description?.trim() || undefined,
    weights: {
      takeover: Number(draft.weights.takeover) || 0,
      abuse: Number(draft.weights.abuse) || 0,
    },
  });
  busy = false;
  if (!res?.success) error = res?.error || "Couldn't save this rule";
}
</script>

<Dialog title={signal ? "Edit scoring rule" : "New scoring rule"} size="md" guard {onclose}>
  <Field label="Name" for="csigName" error={nameError}>
    <Input
      id="csigName"
      maxlength={80}
      placeholder="Signup from a partner country"
      bind:ref={nameInput}
      bind:value={draft.name}
      invalid={!!nameError}
      aria-describedby={nameError ? "csigName-error" : undefined}
      oninput={() => (nameError = "")}
    />
  </Field>

  <div class="flex flex-col gap-2">
    {#if draft.conditions.length > 1}
    <div class="flex flex-wrap items-center gap-1.5 text-sm">
      <label for="csigMatch">Fires when</label>
      <Select
        id="csigMatch"
        size="sm"
        bind:value={draft.match}
        options={[
          ["all", "all"],
          ["any", "any"],
        ]}
      />
      <span>of these match</span>
    </div>
    {:else}
    <p class="text-sm font-medium">Fires when</p>
    {/if}
    <ol class="flex flex-col gap-1.5">
      {#each draft.conditions as c, i (c)}
        {@const type = typeOf(c)}
        <li class="flex items-start gap-1.5">
          <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1 rounded-lg border border-border bg-muted p-1">
            <Select id="csigField{i}" size="sm" class="w-40 max-w-full max-sm:w-full" aria-label="Condition {i + 1} field" value={c.field} onchange={(e) => setField(c, e.currentTarget.value)}>
              {#each STAGES as [stage, label] (stage)}
                <optgroup {label}>
                  {#each fieldsIn(stage) as [id, f] (id)}
                    <option value={id}>{shortField(f.label)}</option>
                  {/each}
                </optgroup>
              {/each}
            </Select>
            {#if type === "header" || type === "keyed"}
              <div class={type === "keyed" ? "w-40" : "w-32"}><Input id="csigHeader{i}" size="sm" aria-label="Name" placeholder={type === "keyed" ? "ipqs.fraud_score" : c.field === "account_property" ? "plan" : "header-name"} bind:value={c.header} /></div>
            {/if}
            <Select id="csigOp{i}" size="sm" class="w-28 max-w-full max-sm:w-full" aria-label="Condition {i + 1} comparison" bind:value={c.op} options={(catalog.ops[type] ?? []).map((o) => [o, OP_LABELS[o]])} />
            {#if !NO_VALUE_OPS.includes(c.op)}
              {#if type === "list"}
                <Select id="csigValue{i}" size="sm" class="max-w-full min-w-0 shrink" aria-label="List" bind:value={c.value} options={lists.map((l) => [l.id, l.name])} />
              {:else if c.field === "account_signal"}
                <Select id="csigValue{i}" size="sm" class="min-w-28 flex-1 max-sm:w-full" aria-label="Condition {i + 1} signal" bind:value={c.value}>
                  <option value="" disabled>Choose a signal</option>
                  {#if c.value && !accountSignals.some(([id]) => id === c.value)}<option value={c.value}>{c.value}</option>{/if}
                  {#each accountSignals as [id, text] (id)}<option value={id}>{text}</option>{/each}
                </Select>
              {:else}
                <div class="min-w-28 flex-1">
                  <Input
                    id="csigValue{i}"
                    size="sm"
                    aria-label="Condition {i + 1} value"
                    type={type === "number" || (type === "keyed" && ["gt", "gte", "lt", "lte"].includes(c.op)) ? "number" : "text"}
                    inputmode={type === "number" || type === "keyed" ? "decimal" : undefined}
                    step={type === "number" || type === "keyed" ? "any" : undefined}
                    list={type === "flag" ? "csigFlags" : undefined}
                    placeholder="Value"
                    bind:value={c.value}
                  />
                </div>
              {/if}
            {/if}
          </div>
          {#if draft.conditions.length > 1}
            <Button variant="ghost" icon class="mt-0.5" aria-label="Remove condition {i + 1}" onclick={() => draft.conditions.splice(i, 1)}>
              <Icon name="x" size={15} />
            </Button>
          {/if}
        </li>
      {/each}
    </ol>
    <div>
      <Button variant="ghost" size="sm" class="-ml-2 pl-1.5" onclick={() => draft.conditions.push(blank())}>
        <Icon name="plus" size={14} />
        Add a condition
      </Button>
    </div>
  </div>

  <fieldset class="flex min-w-0 flex-col gap-3 border-t border-border pt-4">
    <legend class="sr-only">Points added to each score</legend>
    <p class="text-sm font-medium" aria-hidden="true">Points it adds, up to 100</p>
    <div class="grid grid-cols-2 gap-3">
      {#each [["takeover", "Takeover"], ["abuse", "Abuse"]] as [key, label] (key)}
        <label class="flex items-center gap-3 text-sm">
          {label}
          <Input id="csig-{key}" type="number" min="0" max="100" step="1" inputmode="numeric" class="tabular-nums" bind:value={draft.weights[key]} />
        </label>
      {/each}
    </div>
  </fieldset>

  <Field label="Description" for="csigDesc" optional>
    <Input id="csigDesc" maxlength={300} placeholder="Why this matters to your team" bind:value={draft.description} />
  </Field>

  {#if signal}
    <div class="flex items-center justify-between gap-4 pb-1">
      <label for="csigEnabled" class="text-sm font-medium">Use this rule</label>
      <Switch id="csigEnabled" bind:checked={draft.enabled} />
    </div>
  {/if}

  {#if error}
    <p class="text-sm text-destructive" role="alert">{error}</p>
  {/if}

  <datalist id="csigFlags">
    {#each catalog.signals as g (g.label)}
      {#each g.signals as [id, text] (id)}<option value={id}>{text}</option>{/each}
    {/each}
  </datalist>

  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" disabled={busy} onclick={save}>{signal ? "Save rule" : "Add rule"}</Button>
  {/snippet}
</Dialog>
