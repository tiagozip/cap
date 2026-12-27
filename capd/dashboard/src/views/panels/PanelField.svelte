<script>
import {
  Checkbox,
  Field,
  Input,
  Select,
  Slider,
  Switch,
  Textarea,
} from "../../components/cap/index.js";

let { node, value = $bindable(), error } = $props();
const id = $props.id();
const shared = $derived({
  id,
  invalid: !!error,
  "aria-describedby": error ? `${id}-error` : undefined,
  required: node.required,
});
</script>

{#if node.type === "switch"}
  <div class="flex items-center justify-between gap-4">
    <label for={id} class="text-sm font-medium">{node.label}</label>
    <Switch {id} label={node.label} bind:checked={value} />
  </div>
{:else if node.type === "radio" || node.type === "checkboxes"}
  <fieldset class="flex min-w-0 flex-col gap-2 text-sm" aria-describedby={error ? `${id}-error` : undefined}>
    <legend class="mb-2 font-medium">{node.label}</legend>
    {#each node.options as o (o.value)}
      <label class="flex min-h-6 w-fit cursor-pointer items-center gap-2.5">
        {#if node.type === "radio"}
          <input type="radio" name={id} value={o.value} bind:group={value} aria-invalid={error ? true : undefined} class="size-4 cursor-pointer accent-brand" />
        {:else}
          <Checkbox label={o.label} bind:checked={() => value.includes(o.value), (on) => (value = on ? [...value, o.value] : value.filter((v) => v !== o.value))} />
        {/if}
        {o.label}
      </label>
    {/each}
    {#if error}<p id="{id}-error" class="text-destructive" role="alert">{error}</p>{:else if node.help}<p class="text-muted-foreground">{node.help}</p>{/if}
  </fieldset>
{:else if node.type === "slider"}
  <div class="flex flex-col gap-3 pb-1">
    <div class="flex items-baseline justify-between gap-4 text-sm"><span class="font-medium">{node.label}</span><span class="text-muted-foreground tabular-nums">{value}{node.unit ? ` ${node.unit}` : ""}</span></div>
    <Slider size="sm" min={Number(node.min)} max={Number(node.max)} step={Number(node.step)} thumbLabel={node.label} bind:value={() => Number(value), (v) => (value = String(v))} />
    {#if error}<p class="text-sm text-destructive" role="alert">{error}</p>{:else if node.help}<p class="text-sm text-muted-foreground">{node.help}</p>{/if}
  </div>
{:else}
  <Field label={node.label} for={id} help={node.help} {error} optional={!node.required}>
    {#if node.type === "textarea"}
      <Textarea {...shared} maxlength="8000" placeholder={node.placeholder} bind:value />
    {:else if node.type === "select"}
      <Select {id} class="w-full" aria-invalid={error ? true : undefined} options={[...(node.value ? [] : [{ value: "", label: "Choose one" }]), ...node.options]} bind:value />
    {:else}
      <Input {...shared} type={node.kind ?? "text"} maxlength="1000" autocomplete="off" placeholder={node.placeholder} bind:value />
    {/if}
  </Field>
{/if}
