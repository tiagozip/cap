<script>
import { untrack } from "svelte";
import { Button, Icon, Input, Select } from "../../components/cap/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { compact } from "../../lib/format.js";
import {
  FIELD_GROUPS,
  FIELD_HINTS,
  FIELD_LABELS,
  OP_LABELS,
  uid,
  valueLabel,
} from "./fields.js";

let { leaf = null, fields, suggest, onapply, onremove, oncancel } = $props();

const HIDDEN = new Set(["ts"]);
const TEXT_OPS = new Set(["contains", "ncontains", "starts", "ends", "regex"]);

const byId = $derived(Object.fromEntries(fields.map((f) => [f.id, f])));
const groups = $derived.by(() => {
  const known = new Set(FIELD_GROUPS.flatMap(([, ids]) => ids));
  const rest = fields
    .map((f) => f.id)
    .filter((id) => !known.has(id) && !HIDDEN.has(id));
  return FIELD_GROUPS.map(([label, ids], i) => [
    label,
    [
      ...ids.filter((id) => byId[id]),
      ...(i === FIELD_GROUPS.length - 1 ? rest : []),
    ],
  ]).filter(([, ids]) => ids.length);
});

const start = untrack(() => leaf) ?? { field: "", op: "eq", value: "" };
let step = $state(start.field ? "value" : "field");
let field = $state(start.field);
let op = $state(
  start.op === "exists" && start.value === false ? "missing" : start.op,
);
let text = $state(
  TEXT_OPS.has(start.op) || start.op === "gt" || start.op === "lt"
    ? String(start.value ?? "")
    : "",
);
let low = $state(start.op === "between" ? String(start.value?.[0] ?? "") : "");
let high = $state(start.op === "between" ? String(start.value?.[1] ?? "") : "");
let picked = $state(
  start.op === "exists" || start.op === "between" || TEXT_OPS.has(start.op)
    ? []
    : (Array.isArray(start.value) ? start.value : [start.value])
        .filter((v) => v != null && v !== "")
        .map(String),
);
let fieldQuery = $state("");
let query = $state("");
let suggested = $state([]);
let loading = $state(false);
let error = $state("");

const def = $derived(byId[field]);
const ops = $derived(
  (def?.ops ?? []).flatMap((o) =>
    o === "exists" ? ["exists", "missing"] : [o],
  ),
);
const labels = $derived({ ...accountLabels, ...def?.labels });
const multi = $derived(op === "in" || op === "nin");
const number = $derived(def?.type === "number");
const freeText = $derived(
  TEXT_OPS.has(op) || (number && (op === "gt" || op === "lt")),
);
const id = uid();

const nameOf = (f) => FIELD_LABELS[f] ?? f;
const fieldMatches = (f, q) =>
  !q ||
  nameOf(f).toLowerCase().includes(q) ||
  FIELD_HINTS[f]?.toLowerCase().includes(q);

const shownGroups = $derived.by(() => {
  const q = fieldQuery.trim().toLowerCase();
  return groups
    .map(([label, ids]) => [label, ids.filter((f) => fieldMatches(f, q))])
    .filter(([, ids]) => ids.length);
});

const options = $derived.by(() => {
  const seen = new Map();
  for (const s of suggested)
    seen.set(String(s.value), { value: s.value, n: s.n, label: s.label });
  for (const v of def?.values ?? [])
    if (!seen.has(String(v))) seen.set(String(v), { value: v });
  for (const v of picked)
    if (!seen.has(v)) seen.set(v, { value: number ? Number(v) : v });
  return [...seen.values()].map((o) => ({
    ...o,
    text: o.label ?? valueLabel(field, o.value, labels),
  }));
});

const shownOptions = $derived.by(() => {
  const q = query.trim().toLowerCase();
  const list = q
    ? options.filter(
        (o) =>
          o.text.toLowerCase().includes(q) ||
          String(o.value).toLowerCase().includes(q),
      )
    : options;
  return list.slice(0, 60);
});

const typed = $derived(query.trim());
const canUseTyped = $derived(
  typed &&
    field !== "list" &&
    (field !== "account" || /^[0-9a-f]{16}$/i.test(typed)) &&
    !(number && Number.isNaN(Number(typed))) &&
    !options.some((o) => String(o.value) === typed),
);

$effect(() => {
  if (ops.length && !ops.includes(op)) op = ops[0];
});

$effect(() => {
  const f = field;
  const q = field === "account" ? query.trim() : "";
  if (!f || step !== "value") return;
  let live = true;
  loading = true;
  const t = setTimeout(
    () => {
      Promise.resolve(suggest?.(f, q)).then((list) => {
        if (!live) return;
        suggested = list ?? [];
        loading = false;
      });
    },
    q ? 200 : 0,
  );
  return () => {
    live = false;
    clearTimeout(t);
  };
});

const pickField = (f) => {
  if (f !== field) {
    field = f;
    picked = [];
    text = "";
    query = "";
    suggested = [];
    op = (byId[f]?.ops ?? ["eq"])[0];
  }
  error = "";
  step = "value";
};

const cast = (v) => (number ? Number(v) : v);

const finish = (value) =>
  onapply({
    id: leaf?.id ?? uid(),
    field,
    op: op === "missing" ? "exists" : op,
    value,
    off: leaf?.off ?? false,
  });

const choose = (v) => {
  const key = String(v);
  if (multi) {
    picked = picked.includes(key)
      ? picked.filter((x) => x !== key)
      : [...picked, key];
    return;
  }
  picked = [key];
  finish(cast(v));
};

const apply = (e) => {
  e?.preventDefault();
  error = "";
  if (step === "field") {
    const q = fieldQuery.trim().toLowerCase();
    const flat = shownGroups.flatMap(([, ids]) => ids);
    const first =
      flat.find((f) => nameOf(f).toLowerCase().startsWith(q)) ??
      flat.find((f) => nameOf(f).toLowerCase().includes(q)) ??
      flat[0];
    if (first) pickField(first);
    return;
  }
  if (op === "exists" || op === "missing") return finish(op === "exists");
  if (op === "between") {
    if (
      low === "" ||
      high === "" ||
      Number.isNaN(Number(low)) ||
      Number.isNaN(Number(high))
    ) {
      error = "Enter two numbers";
      return;
    }
    return finish([Number(low), Number(high)]);
  }
  if (freeText) {
    const v = text.trim();
    if (!v) {
      error = "Enter a value";
      return;
    }
    if (number && Number.isNaN(Number(v))) {
      error = "Enter a number";
      return;
    }
    if (op === "regex") {
      try {
        new RegExp(v);
      } catch {
        error = "This pattern isn't a valid regex";
        return;
      }
    }
    return finish(cast(v));
  }
  if (!multi && typed && shownOptions.length && !canUseTyped)
    return choose(shownOptions[0].value);
  const list = [...picked];
  if (canUseTyped && (multi || !list.length)) list.push(typed);
  if (!list.length) {
    error = field === "list" ? "Pick a list" : "Pick or type a value";
    return;
  }
  return finish(multi ? list.map(cast) : cast(list[list.length - 1]));
};

const keyNav = (e) => {
  if (e.key !== "ArrowDown") return;
  const first = e.currentTarget.closest("form")?.querySelector("[data-option]");
  if (!first) return;
  e.preventDefault();
  first.focus();
};

const optionNav = (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const all = [
    ...e.currentTarget.closest("form").querySelectorAll("[data-option]"),
  ];
  const at = all.indexOf(e.currentTarget);
  const next = all[at + (e.key === "ArrowDown" ? 1 : -1)];
  if (next) next.focus();
  else if (e.key === "ArrowUp")
    e.currentTarget.closest("form").querySelector("input")?.focus();
};
</script>

<form class="flex flex-col gap-3" onsubmit={apply}>
  {#if step === "field"}
    <Input
      size="sm"
      bind:value={fieldQuery}
      icon="search"
      placeholder="Search fields"
      aria-label="Search fields"
      autocomplete="off"
      spellcheck="false"
      autofocus
      onkeydown={keyNav}
    />
    <div class="-mx-1 flex max-h-80 flex-col gap-3 overflow-y-auto px-1" role="listbox" aria-label="Fields">
      {#each shownGroups as [label, ids] (label)}
        <div class="flex flex-col" role="group" aria-label={label}>
          <span class="px-2 pb-1 text-xs text-muted-foreground">{label}</span>
          {#each ids as f (f)}
            <button
              type="button"
              data-option
              role="option"
              aria-selected={f === field}
              class="trail flex min-h-8 cursor-pointer flex-col justify-center rounded-md px-2 py-1 text-start outline-none focus-visible:bg-muted [@media(hover:hover)]:hover:bg-muted"
              onclick={() => pickField(f)}
              onkeydown={optionNav}
            >
              <span class="text-[13px]">{nameOf(f)}</span>
              {#if FIELD_HINTS[f]}<span class="text-xs text-muted-foreground">{FIELD_HINTS[f]}</span>{/if}
            </button>
          {/each}
        </div>
      {:else}
        <p class="px-2 py-4 text-center text-sm text-muted-foreground">No field matches "{fieldQuery.trim()}"</p>
      {/each}
    </div>
    <div class="flex justify-end">
      <Button size="sm" variant="ghost" onclick={oncancel}>Cancel</Button>
    </div>
  {:else}
    <div class="flex items-center gap-2">
      <button
        type="button"
        class="flex h-8 min-w-0 cursor-pointer items-center gap-1 rounded-md ps-2 pe-1.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
        title="Pick another field"
        onclick={() => {
          fieldQuery = "";
          step = "field";
        }}
      >
        <span class="truncate">{nameOf(field)}</span>
        <Icon name="selector" size={13} class="shrink-0 text-muted-foreground" />
      </button>
      <Select size="sm" class="ms-auto w-40" aria-label="Operator" bind:value={op} options={ops.map((o) => [o, OP_LABELS[o] ?? o])} />
    </div>

    {#if op === "exists" || op === "missing"}
      <p class="text-sm text-pretty text-muted-foreground">Matches events where {nameOf(field).toLowerCase()} {op === "exists" ? "has" : "doesn't have"} a value.</p>
    {:else if op === "between"}
      <div class="grid grid-cols-2 gap-2">
        <label class="flex flex-col gap-1.5 text-xs text-muted-foreground">From<Input size="sm" type="number" inputmode="decimal" bind:value={low} /></label>
        <label class="flex flex-col gap-1.5 text-xs text-muted-foreground">To<Input size="sm" type="number" inputmode="decimal" bind:value={high} /></label>
      </div>
    {:else if freeText}
      <label class="flex flex-col gap-1.5 text-xs text-muted-foreground">
        {op === "regex" ? "Pattern" : "Value"}
        <Input
          size="sm"
          bind:value={text}
          type={number ? "number" : "text"}
          inputmode={number ? "decimal" : undefined}
          autocomplete="off"
          spellcheck="false"
          autofocus
          invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
        />
      </label>
    {:else if field === "list" && !def?.values?.length}
      <p class="text-sm text-pretty text-muted-foreground">There are no lists yet. Add users, devices or IPs to a list from their profile, or create one under shared lists in settings.</p>
    {:else}
      <Input
        size="sm"
        bind:value={query}
        icon="search"
        placeholder={field === "account" ? "Search by email or label" : `Search ${nameOf(field).toLowerCase()} values`}
        aria-label="Search values"
        type={number ? "text" : "search"}
        inputmode={number ? "decimal" : undefined}
        autocomplete="off"
        spellcheck="false"
        autofocus
        invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        onkeydown={keyNav}
      />
      <div class="-mx-1 flex max-h-64 flex-col overflow-y-auto px-1" role="listbox" aria-label="Values" aria-multiselectable={multi} aria-busy={loading}>
        {#if canUseTyped}
          <button
            type="button"
            data-option
            role="option"
            aria-selected="false"
            class="trail flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none focus-visible:bg-muted [@media(hover:hover)]:hover:bg-muted"
            onclick={() => {
              choose(cast(typed));
              query = "";
            }}
            onkeydown={optionNav}
          >
            <Icon name="plus" size={13} class="shrink-0 text-muted-foreground" />
            <span class="truncate">Use "{typed}"</span>
          </button>
        {/if}
        {#each shownOptions as o (String(o.value))}
          {@const on = picked.includes(String(o.value))}
          <button
            type="button"
            data-option
            role="option"
            aria-selected={on}
            class="trail flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none focus-visible:bg-muted [@media(hover:hover)]:hover:bg-muted"
            title={String(o.value) === o.text ? o.text : `${o.text}, ${o.value}`}
            onclick={() => choose(o.value)}
            onkeydown={optionNav}
          >
            {#if multi}
              <span class="grid size-3.5 shrink-0 place-items-center rounded-[4px] border {on ? 'border-foreground bg-foreground text-background' : 'border-faint-foreground/60'}" aria-hidden="true">
                {#if on}<Icon name="check" size={10} stroke={3} />{/if}
              </span>
            {:else}
              <Icon name="check" size={13} class="shrink-0 {on ? '' : 'invisible'}" />
            {/if}
            <span class="min-w-0 flex-1 truncate">{o.text}</span>
            {#if o.n != null}<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(o.n)}</span>{/if}
          </button>
        {:else}
          {#if !canUseTyped}
            <p class="px-2 py-4 text-center text-sm text-pretty text-muted-foreground">
              {loading ? "Loading values" : typed ? `Nothing matches "${typed}"` : field === "account" ? "Type an email or label to find a user" : "Type a value"}
            </p>
          {/if}
        {/each}
      </div>
      {#if field === "list"}
        <p class="text-xs text-pretty text-muted-foreground">Matches when the event's user, device, IP, ISP, country or user agent is on the list. IP ranges and email domains on the list aren't matched here.</p>
      {/if}
    {/if}

    {#if error}<p id="{id}-error" class="text-xs text-destructive" role="alert">{error}</p>{/if}

    <div class="flex items-center gap-2">
      {#if onremove}<Button size="sm" variant="danger-ghost" onclick={onremove}>Remove filter</Button>{/if}
      <span class="flex-1"></span>
      <Button size="sm" variant="ghost" onclick={oncancel}>Cancel</Button>
      {#if op === "exists" || op === "missing" || op === "between" || freeText || multi || canUseTyped || leaf}
        <Button size="sm" variant="primary" type="submit">{leaf ? "Update filter" : multi && picked.length ? `Add ${picked.length} ${picked.length === 1 ? "value" : "values"}` : "Add filter"}</Button>
      {/if}
    </div>
  {/if}
</form>
