<script>
import { tick, untrack } from "svelte";
import { Button, Icon, Input, Select } from "../../components/cap/index.js";
import LoadBar from "../../components/cap/LoadBar.svelte";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { compact } from "../../lib/format.js";
import {
  FIELD_GROUPS,
  FIELD_LABELS,
  OP_LABELS,
  uid,
  valueLabel,
} from "./fields.js";

let {
  leaf = null,
  fields,
  suggest,
  onapply,
  onremove,
  oncancel,
  ondraft,
} = $props();

const HIDDEN = new Set(["ts"]);
const TEXT_OPS = new Set(["contains", "ncontains", "starts", "ends", "regex"]);
const SHORTHAND = [
  ["eq", "="],
  ["neq", "!="],
  ["neq", "not"],
  ["gt", ">"],
  ["lt", "<"],
];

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
let suggested = $state.raw([]);
let loading = $state(false);
let error = $state("");
let active = $state(-1);
let waiting = false;
let form = $state(null);

const def = $derived(byId[field]);
const ops = $derived(
  (def?.ops ?? []).flatMap((o) =>
    o === "exists" ? ["exists", "missing"] : [o],
  ),
);
const labels = $derived(field === "account" ? accountLabels : def?.labels);
const multi = $derived(op === "in" || op === "nin");
const number = $derived(def?.type === "number");
const freeText = $derived(
  TEXT_OPS.has(op) || (number && (op === "gt" || op === "lt")),
);
const id = uid();

const nameOf = (f) => FIELD_LABELS[f] ?? f;
const fieldMatches = (f, q) => !q || nameOf(f).toLowerCase().includes(q);

const shownGroups = $derived.by(() => {
  const q = fieldQuery.trim().toLowerCase();
  return groups
    .map(([label, ids]) => [label, ids.filter((f) => fieldMatches(f, q))])
    .filter(([, ids]) => ids.length);
});

const options = $derived.by(() => {
  const seen = new Map();
  for (const s of suggested)
    seen.set(String(s.value), {
      value: s.value,
      n: s.n,
      label: s.label,
      note: s.note,
    });
  for (const v of def?.values ?? [])
    if (!seen.has(String(v))) seen.set(String(v), { value: v });
  for (const v of picked)
    if (!seen.has(v)) seen.set(v, { value: number ? Number(v) : v });
  return [...seen.values()].map((o) => ({
    ...o,
    text: String(o.label ?? valueLabel(field, o.value, labels)),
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

const entries = $derived.by(() => {
  if (!canUseTyped) return shownOptions;
  const own = { own: true, value: typed, text: typed };
  const q = typed.toLowerCase();
  const exact = number || (field === "ip" && /^\d+(\.\d+){3}$/.test(typed));
  return !exact && shownOptions.some((o) => o.text.toLowerCase().startsWith(q))
    ? [...shownOptions, own]
    : [own, ...shownOptions];
});
const flatFields = $derived(shownGroups.flatMap(([, ids]) => ids));
const count = $derived(step === "field" ? flatFields.length : entries.length);
const at = $derived(
  active < 0
    ? step === "field" || typed
      ? 0
      : -1
    : Math.min(active, count - 1),
);
const activeId = $derived(at >= 0 && at < count ? `${id}-${at}` : undefined);

$effect(() => {
  const tentative = typed || active >= 0 ? entries[at]?.value : undefined;
  const value =
    op === "exists" || op === "missing"
      ? op === "exists"
      : op === "between"
        ? low || high
          ? [low || "…", high || "…"]
          : ""
        : freeText
          ? text.trim()
          : multi
            ? [...picked]
            : (tentative ?? picked[0] ?? "");
  const draft =
    step === "value" && field
      ? { field, op: op === "missing" ? "exists" : op, value }
      : null;
  untrack(() => ondraft?.(draft));
});

const aimed = $derived(
  step === "field" && (active >= 0 || fieldQuery.trim())
    ? flatFields[at]
    : undefined,
);

$effect(() => {
  const f = aimed;
  if (!f) return;
  const t = setTimeout(() => suggest?.(f), 80);
  return () => clearTimeout(t);
});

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
        if (waiting)
          tick().then(() => {
            waiting = false;
            take();
          });
      });
    },
    q ? 150 : 0,
  );
  return () => {
    live = false;
    clearTimeout(t);
  };
});

const spoken = (input, names) => {
  const said = input.toLowerCase();
  if (names.some(([, n]) => n.toLowerCase().startsWith(said))) return null;
  const hit = names
    .filter(([, n]) => said.startsWith(`${n.toLowerCase()} `))
    .toSorted((a, b) => b[1].length - a[1].length)[0];
  return hit && [hit[0], input.slice(hit[1].length + 1).trimStart()];
};

const readOperator = () => {
  if (step !== "value" || !ops.includes(op)) return;
  const said = query.trim().toLowerCase();
  const whole = ops.find(
    (o) => (o === "exists" || o === "missing") && OP_LABELS[o] === said,
  );
  if (whole) {
    op = whole;
    query = "";
    focusInput();
    return;
  }
  if (said && options.some((o) => o.text.toLowerCase().startsWith(said)))
    return;
  const hit = spoken(query, [
    ...ops.map((o) => [o, OP_LABELS[o] ?? o]),
    ...SHORTHAND.filter(([o]) => ops.includes(o)),
  ]);
  if (!hit) return;
  [op] = hit;
  query = "";
  if (op === "between") [low] = hit.slice(1);
  else if (TEXT_OPS.has(op) || (number && (op === "gt" || op === "lt")))
    [, text] = hit;
  else [, query] = hit;
  focusInput();
};

const pickField = (f, rest = "") => {
  if (f !== field) {
    field = f;
    picked = [];
    text = "";
    suggested = [];
    op = (byId[f]?.ops ?? ["eq"])[0];
  }
  query = rest;
  active = -1;
  error = "";
  step = "value";
  if (rest) readOperator();
  focusInput();
};

const readField = () => {
  active = -1;
  const hit = spoken(
    fieldQuery,
    groups.flatMap(([, ids]) => ids.map((f) => [f, nameOf(f)])),
  );
  if (hit) pickField(...hit);
};

const readValue = () => {
  active = -1;
  error = "";
  waiting = false;
  readOperator();
};

const focusInput = () => {
  const go = () => {
    const input =
      form?.querySelector("input") ??
      form?.querySelector("button[type=submit]");
    if (!input || document.activeElement === input) return;
    input.focus();
    if (input.type === "text")
      input.setSelectionRange(input.value.length, input.value.length);
  };
  tick().then(go);
  setTimeout(go, 0);
};
$effect(() => {
  if (!matchMedia("(pointer: coarse)").matches) untrack(focusInput);
});

const searching = $derived(
  step === "field" ||
    !(
      op === "exists" ||
      op === "missing" ||
      op === "between" ||
      freeText ||
      (field === "list" && !def?.values?.length)
    ),
);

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
    query = "";
    active = -1;
    return;
  }
  picked = [key];
  finish(cast(v));
};

const apply = (e) => {
  e?.preventDefault();
  error = "";
  if (step === "field") return;
  if (op === "exists" || op === "missing") return finish(op === "exists");
  if (op === "between") {
    if (
      !low.trim() ||
      !high.trim() ||
      Number.isNaN(Number(low)) ||
      Number.isNaN(Number(high))
    ) {
      error = "Enter two numbers";
      return;
    }
    return finish([Number(low), Number(high)].toSorted((a, b) => a - b));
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
  if (!multi && typed && entries.length) {
    const first = entries[Math.max(0, at)];
    return choose(first.own ? cast(first.value) : first.value);
  }
  const list = [...picked];
  if (canUseTyped && (multi || !list.length)) list.push(typed);
  if (!list.length) {
    error = field === "list" ? "Pick a list" : "Pick or type a value";
    return;
  }
  return finish(multi ? list.map(cast) : cast(list[list.length - 1]));
};

const take = () => {
  if (step === "field") {
    if (flatFields[at]) pickField(flatFields[at]);
    return;
  }
  if (typed && loading && !shownOptions.length) {
    waiting = true;
    return;
  }
  const entry = entries[at];
  if (!entry) return apply();
  choose(entry.own ? cast(entry.value) : entry.value);
};

const retreat = () => {
  error = "";
  const first = ops[0];
  if (op !== first && !leaf) {
    op = first;
    text = "";
    focusInput();
    return;
  }
  fieldQuery = "";
  active = -1;
  step = "field";
  focusInput();
};

const navigate = (e) => {
  if (e.isComposing) return;
  if (e.key === "Enter") {
    e.preventDefault();
    take();
    return;
  }
  if (e.key === "Backspace" && step === "value" && !e.currentTarget.value) {
    e.preventDefault();
    if (multi && picked.length) picked = picked.slice(0, -1);
    else retreat();
    return;
  }
  if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || !count) return;
  e.preventDefault();
  active =
    e.key === "ArrowDown" ? (at + 1) % count : at <= 0 ? count - 1 : at - 1;
  tick().then(() =>
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" }),
  );
};

const textKeys = (e) => {
  if (e.key !== "Backspace" || e.currentTarget.value) return;
  e.preventDefault();
  retreat();
};
</script>

<form bind:this={form} class="flex flex-col gap-3" onsubmit={apply}>
  {#if step === "value"}
    <div class="flex items-center gap-2">
      <button
        type="button"
        class="flex h-8 min-w-0 cursor-pointer items-center gap-1 rounded-md ps-2 pe-1.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
        title="Pick another field"
        onclick={() => {
          fieldQuery = "";
          active = -1;
          step = "field";
        }}
      >
        <span class="truncate">{nameOf(field)}</span>
        <Icon name="selector" size={13} class="shrink-0 text-muted-foreground" />
      </button>
      <Select size="sm" class="ms-auto w-40" aria-label="Operator" bind:value={op} options={ops.map((o) => [o, OP_LABELS[o] ?? o])} onchange={focusInput} />
    </div>
  {/if}
  {#if searching}
    <div class="relative">
    <Input
      size="sm"
      bind:value={
        () => (step === "field" ? fieldQuery : query),
        (v) => {
          if (step === "field") fieldQuery = v;
          else query = v;
        }
      }
      icon="search"
      placeholder={step === "field" ? "Search fields" : field === "account" ? "Search by email or label" : `Search ${nameOf(field).toLowerCase()} values`}
      aria-label={step === "field" ? "Search fields" : "Search values"}
      inputmode={step === "value" && number ? "decimal" : undefined}
      autocomplete="off"
      spellcheck="false"
      autofocus
      invalid={!!error}
      aria-describedby={error ? `${id}-error` : undefined}
      role="combobox"
      aria-expanded="true"
      aria-controls="{id}-list"
      aria-activedescendant={activeId}
      oninput={() => (step === "field" ? readField() : readValue())}
      onkeydown={navigate}
    />
      <LoadBar on={loading && field === "account" && !!typed} />
    </div>
  {/if}
  {#if step === "field"}
    <div id="{id}-list" class="-ms-1 -me-2.5 flex max-h-80 scroll-slim flex-col gap-3 overflow-y-auto px-1" role="listbox" aria-label="Fields">
      {#each shownGroups as [label, ids] (label)}
        <div class="flex flex-col" role="group" aria-label={label}>
          <span class="px-2 pb-1 text-xs text-muted-foreground">{label}</span>
          {#each ids as f (f)}
            {@const i = flatFields.indexOf(f)}
            <button
              type="button"
              id="{id}-{i}"
              tabindex="-1"
              role="option"
              aria-selected={i === at}
              class="flex min-h-8 cursor-pointer items-baseline gap-3 rounded-md px-2 py-1.5 text-start outline-none {i === at ? 'bg-muted' : ''}"
              onpointermove={() => (active = i)}
              onmousedown={(e) => {
                e.preventDefault();
                suggest?.(f);
              }}
              onclick={() => pickField(f)}
            >
              <span class="shrink-0 text-[13px]">{nameOf(f)}</span>
            </button>
          {/each}
        </div>
      {:else}
        {#if fields.length}<p class="px-2 py-4 text-center text-sm text-muted-foreground">No field matches "{fieldQuery.trim()}"</p>{/if}
      {/each}
    </div>
  {:else}
    {#if op === "between"}
      <div class="grid grid-cols-2 gap-2">
        <label class="flex flex-col gap-1.5 text-xs text-muted-foreground">From<Input size="sm" inputmode="decimal" autocomplete="off" invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} bind:value={low} /></label>
        <label class="flex flex-col gap-1.5 text-xs text-muted-foreground">To<Input size="sm" inputmode="decimal" autocomplete="off" invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} bind:value={high} /></label>
      </div>
    {:else if freeText}
      <label class="flex flex-col gap-1.5 text-xs text-muted-foreground">
        {op === "regex" ? "Pattern" : "Value"}
        <Input
          size="sm"
          bind:value={text}
          inputmode={number ? "decimal" : undefined}
          autocomplete="off"
          spellcheck="false"
          autofocus
          invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          onkeydown={textKeys}
        />
      </label>
    {:else if field === "list" && !def?.values?.length}
      <p class="text-sm text-pretty text-muted-foreground">There are no lists yet. Add users, devices or IPs to a list from their profile, or create one on the Lists page.</p>
    {:else if op !== "exists" && op !== "missing"}
      <div id="{id}-list" class="-ms-1 -me-2.5 flex max-h-64 min-h-32 scroll-slim flex-col overflow-y-auto px-1" role="listbox" aria-label="Values" aria-multiselectable={multi} aria-busy={loading}>
        {#each entries as o, i (o.own ? "own" : `v:${o.value}`)}
          {@const on = !o.own && picked.includes(String(o.value))}
          <button
            type="button"
            id="{id}-{i}"
            tabindex="-1"
            role="option"
            aria-selected={multi ? on : i === at}
            class="flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none {i === at ? 'bg-muted' : '[@media(hover:hover)]:hover:bg-muted'}"
            title={o.own || String(o.value) === o.text ? undefined : `${o.text}, ${o.value}`}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => choose(o.own ? cast(o.value) : o.value)}
          >
            {#if o.own}
              <Icon name="plus" size={13} class="shrink-0 text-muted-foreground" />
              <span class="truncate">Use "{o.text}"</span>
            {:else}
            {#if multi}
              <span class="grid size-3.5 shrink-0 place-items-center rounded-[4px] border {on ? 'border-foreground bg-foreground text-background' : 'border-faint-foreground/60'}" aria-hidden="true">
                {#if on}<Icon name="check" size={10} stroke={3} />{/if}
              </span>
            {/if}
            <span class="min-w-0 flex-1 truncate {on ? 'font-medium' : ''}">{o.text}{#if o.note}<span class="ps-1.5 font-normal text-muted-foreground">{o.note}</span>{/if}</span>
            {#if on && !multi}<Icon name="check" size={13} class="shrink-0" />{/if}
            {#if o.n != null}<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(o.n)}</span>{/if}
            {/if}
          </button>
        {:else}
          <p class="px-2 py-4 text-center text-sm text-pretty text-muted-foreground">
            {loading ? "" : typed ? `Nothing matches "${typed}"` : field === "account" ? "Type an email or label to find a user" : "Type a value"}
          </p>
        {/each}
      </div>
      {#if field === "list"}
        <p class="text-xs text-pretty text-muted-foreground">IP ranges and email domains on the list aren't matched here.</p>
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
