<script>
import { tick, untrack } from "svelte";
import { isAccountFlag, laneOrder } from "../../../../src/policy/rule-order.js";
import {
  Button,
  Dialog,
  Icon,
  Input,
  Segmented,
  Select,
} from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { catalog } from "../../lib/catalog.svelte.js";
import { compact, until } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { locale } from "../../lib/locale.js";
import { app } from "../../lib/state.svelte.js";
import RuleImpact from "../../polish/protection/RuleImpact.svelte";
import { unfold } from "../../polish/settings-c/motion.js";
import { DURATIONS } from "../accounts/blocking.svelte.js";
import { accountsOn } from "../keyTabs.js";
import ListEditor from "../lists/ListEditor.svelte";
import {
  ACTION_LABELS,
  ACTION_ORDER,
  groupText,
  NO_VALUE_OPS,
  OP_LABELS,
  shortField,
  subjectOf,
  VERDICTS,
} from "./rules.js";

let {
  rule,
  editing,
  bot = null,
  others = [],
  lists: initialLists,
  onsave,
  onclose,
} = $props();

let lists = $state(
  untrack(() =>
    initialLists.filter(
      (l) =>
        (!l.id.startsWith("blk_") && !l.source) ||
        rule?.conditions?.some((c) => c.value === l.id),
    ),
  ),
);
let listEditor = $state(null);
let impact = $state(null);
let lastList = "";

const blank = () => ({ field: "country", op: "eq", value: "" });
let draft = $state(
  untrack(() =>
    structuredClone(
      $state.snapshot(rule) ?? {
        name: "",
        enabled: true,
        match: "all",
        action: "flag",
        conditions: [blank()],
      },
    ),
  ),
);
draft.name = subjectOf(draft.name);
draft.factor ??= 2;
draft.unless ??= [];
const ends = untrack(() => draft.expires);
let lasts = $state("kept");
const groups = $derived([draft, ...draft.unless]);
const everyCondition = $derived(groups.flatMap((g) => g.conditions));
for (const c of untrack(() => everyCondition))
  if (Array.isArray(c.value)) c.value = c.value.join(", ");
const peers = $derived(laneOrder(others.filter((r) => r.id !== draft.id)));
const place = $derived.by(() => {
  const self = { action: draft.action, conditions: draft.conditions };
  return laneOrder([...peers, self]).indexOf(self);
});
const ahead = $derived(peers.slice(0, place));
const behind = $derived(peers.slice(place));

let error = $state("");
let busy = $state(false);
let open = $state(true);
$effect(() => {
  if (open) return;
  const timer = setTimeout(onclose, 150);
  return () => clearTimeout(timer);
});
let nameError = $state("");
let missing = $state(null);
let nameInput = $state(null);
let condsEl = $state(null);

const filled = (c) =>
  NO_VALUE_OPS.includes(c.op) ||
  c.field === "agent" ||
  (`${c.value ?? ""}`.trim() !== "" &&
    (!["header", "keyed"].includes(catalog.fields[c.field]?.type) ||
      !!c.header?.trim()));

const suggestion = $derived.by(() => {
  if (!everyCondition.every(filled)) return "";
  const text = groupText(draft, lists);
  return text.length <= 80 ? text[0].toUpperCase() + text.slice(1) : "";
});

const STAGES = $derived(
  [
    ["request", "About the request"],
    ["result", "About the solve"],
    ["account", "About the account"],
    ["metric", "Metrics"],
  ].filter(
    ([stage]) =>
      !["account", "metric"].includes(stage) ||
      accountRule ||
      accountsOn(app.key.siteKey),
  ),
);
const stagesFor = (group) =>
  STAGES.filter(
    ([stage]) =>
      group === draft ||
      group.conditions.some((c) => stageName(c.field) === stage) ||
      (accountRule
        ? stage !== "result"
        : ["request", "result"].includes(stage)),
  );
const stageName = (field) => {
  const f = catalog.fields[field];
  return f?.type === "metric" ? "metric" : f?.stage;
};
const typeOf = (c) => catalog.fields[c.field]?.type ?? "string";
const accountRule = $derived(
  draft.conditions.some(
    (c) =>
      c.field.startsWith("metric:") ||
      isAccountFlag(c) ||
      catalog.fields[c.field]?.stage === "account",
  ),
);
const actions = $derived(
  ACTION_ORDER.filter(
    (a) =>
      catalog.actions.includes(a) &&
      (a !== "challenge" || accountRule) &&
      (a !== "harder" || !accountRule),
  ),
);
$effect.pre(() => {
  if (catalog.actions.length && !actions.includes(draft.action))
    draft.action = "flag";
});

const DIMS = {
  country: "country",
  asn: "asn",
  asn_org: "asn_org",
  ip: "ip",
  browser: "browser",
  os: "os",
  platform: "platform",
  origin: "origin",
  lang: "lang",
  visitor: "fp",
};
let seen = $state({});
const asked = new Set();
$effect(() => {
  const dims = [
    ...new Set(everyCondition.map((c) => DIMS[c.field]).filter(Boolean)),
  ].filter((dim) => !asked.has(dim));
  if (!dims.length) return;
  for (const dim of dims) asked.add(dim);
  api(
    "GET",
    `/keys/${app.key.siteKey}/analytics/top${qs({ range: "7d", dims: dims.join(","), limit: 25 })}`,
  ).then((top) => {
    if (top && !top.error) return Object.assign(seen, top);
    for (const dim of dims) asked.delete(dim);
  });
});

const datalistFor = (c) =>
  seen[DIMS[c.field]]?.length
    ? `ruleSeen-${c.field}`
    : typeOf(c) === "flag"
      ? "ruleFlagOptions"
      : c.field === "agent"
        ? "ruleAgentOptions"
        : c.field === "verdict"
          ? "ruleVerdictOptions"
          : c.field === "agent_confidence"
            ? "ruleConfOptions"
            : c.field === "account_event"
              ? "ruleAccountEvents"
              : undefined;

const used = $derived(new Set(everyCondition.map(datalistFor)));

const placeholderFor = (c) =>
  c.op === "in" || c.op === "not_in"
    ? c.field === "ip"
      ? "1.2.3.4, 10.0.0.0/8"
      : "Values separated by commas"
    : typeOf(c) === "flag"
      ? "bh_linear_path, or bh_* for a prefix"
      : c.field === "agent"
        ? "Any agent"
        : c.field === "country"
          ? "US"
          : c.field === "email_domain"
            ? "example.com"
            : c.field === "account_event"
              ? "login or signup"
              : "Value";

function setField(c, field) {
  c.field = field;
  const type = catalog.fields[field].type;
  c.op = catalog.ops[type][0];
  c.value = type === "list" ? (lists[0]?.id ?? "") : "";
  if (type !== "header" && type !== "keyed") delete c.header;
}

function addCondition(group, g) {
  group.conditions.push(blank());
  tick().then(() =>
    condsEl
      ?.querySelector(`[data-group="${g}"] li:last-child [id^="condField"]`)
      ?.focus({ preventScroll: true }),
  );
}

function addException() {
  draft.unless.push({ match: "all", conditions: [blank()] });
  const g = draft.unless.length;
  tick().then(() =>
    document.getElementById(`condField${g}-0`)?.focus({ preventScroll: true }),
  );
}

function removeCondition(group, g, i) {
  missing = null;
  if (group.conditions.length > 1) group.conditions.splice(i, 1);
  else draft.unless.splice(g - 1, 1);
}

async function save() {
  missing = null;
  for (const [g, group] of groups.entries()) {
    const i = group.conditions.findIndex((c) => !filled(c));
    if (i < 0) continue;
    const c = group.conditions[i];
    missing = `${g}-${i}`;
    const part =
      ["header", "keyed"].includes(typeOf(c)) && !c.header?.trim()
        ? "Header"
        : "Value";
    document.getElementById(`cond${part}${missing}`)?.focus();
    return;
  }
  const typed = draft.name.trim();
  const name = typed || suggestion;
  if (!name) {
    nameError = "Give the rule a name so you can find it later.";
    nameInput?.focus();
    return;
  }
  busy = true;
  error = "";
  const res = await onsave({
    ...$state.snapshot(draft),
    unless: draft.unless.length ? $state.snapshot(draft.unless) : undefined,
    name,
    expires:
      lasts === "kept"
        ? ends
        : lasts === "forever"
          ? undefined
          : Date.now() + Number(lasts) * 1000,
    factor: Number(draft.factor) || 2,
  });
  busy = false;
  if (res.success) open = false;
  else error = res.error || "Couldn't save this rule";
}
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || listEditor || busy || !open) return;
    e.preventDefault();
    save();
  }}
/>

{#snippet conditionList(group, g)}
    <ol class="relative flex flex-col gap-2" data-group={g}>
      {#each group.conditions as c, i (c)}
        {@const type = typeOf(c)}
        {@const at = `${g}-${i}`}
        <li class="grid items-start gap-x-2 gap-y-1.5 {g || group.conditions.length > 1 ? 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]' : 'sm:grid-cols-[4.5rem_minmax(0,1fr)]'}" transition:unfold>
          <span class="flex min-h-8 items-center text-sm max-sm:col-span-2">
            {#if i === 1}
              <Select
                id="ruleMatch{g}"
                size="sm"
                aria-label="Match all or any of the conditions"
                bind:value={group.match}
                options={[
                  ["all", "and"],
                  ["any", "or"],
                ]}
              />
            {:else if i}
              <span class="text-muted-foreground sm:ps-2.5">{group.match === "any" ? "or" : "and"}</span>
            {:else}
              {g ? "Unless" : "When"}
            {/if}
          </span>
          <div class="flex min-w-0 flex-wrap items-center gap-1.5">
            <Select
              id="condField{at}"
              size="sm"
              class="w-36 max-w-full max-sm:w-auto max-sm:min-w-32 max-sm:flex-1"
              aria-label="Condition {i + 1} field"
              value={c.field}
              onchange={(e) => setField(c, e.currentTarget.value)}
            >
              {#each stagesFor(group) as [stage, label] (stage)}
                <optgroup {label}>
                  {#each Object.entries(catalog.fields).filter(([, f]) => (f.type === "metric" ? "metric" : f.stage) === stage) as [id, f] (id)}
                    <option value={id}>{shortField(f.label)}</option>
                  {/each}
                </optgroup>
              {/each}
            </Select>
            {#if type === "header" || type === "keyed"}
              <div class={type === "keyed" ? "w-40" : "w-32"}><Input id="condHeader{at}" size="sm" mono aria-label={type === "keyed" ? "Connector value" : c.field === "account_property" ? "Property name" : "Header name"} placeholder={type === "keyed" ? "ipqs.fraud_score" : c.field === "account_property" ? "plan" : "header-name"} bind:value={c.header} /></div>
            {/if}
            <Select
              id="condOp{at}"
              size="sm"
              class="w-28 max-w-full"
              aria-label="Condition {i + 1} comparison"
              bind:value={c.op}
              options={(catalog.ops[type] ?? []).map((o) => [o, OP_LABELS[o]])}
            />
            {#if !NO_VALUE_OPS.includes(c.op)}
              {#if type === "list"}
                {#if lists.length}
                  <Select
                    id="condValue{at}"
                    size="sm"
                    class="max-w-full min-w-0 shrink"
                    aria-label="List"
                    bind:value={c.value}
                    options={[...lists.map((l) => [l.id, `${l.name} (${l.count.toLocaleString(locale)})`]), ["__new", "New list…"]]}
                    onfocus={() => (lastList = c.value)}
                    onchange={() => {
                      if (c.value !== "__new") return;
                      c.value = lastList;
                      listEditor = { cond: c, id: null };
                    }}
                  />
                  <Button size="sm" variant="ghost" onclick={() => (listEditor = { cond: c, id: c.value })}>Edit list</Button>
                {:else}
                  <Button size="sm" onclick={() => (listEditor = { cond: c, id: null })}>
                    <Icon name="plus" size={14} />
                    New list
                  </Button>
                {/if}
              {:else if type === "number" || type === "metric" || (type === "keyed" && ["gt", "gte", "lt", "lte"].includes(c.op))}
                <div class="min-w-20 flex-1 max-sm:basis-full">
                  <Input
                    id="condValue{at}"
                    size="sm"
                    aria-label="Condition {i + 1} value"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    list={datalistFor(c)}
                    bind:value={c.value}
                    invalid={missing === at && !filled(c)}
                    aria-describedby={missing === at && !filled(c) ? `condError${at}` : undefined}
                  />
                </div>
              {:else}
                <div class="min-w-32 flex-1 max-sm:basis-full">
                  <Input
                    id="condValue{at}"
                    size="sm"
                    mono={["ip", "ua", "header", "visitor"].includes(c.field) || type === "flag"}
                    aria-label="Condition {i + 1} value"
                    list={datalistFor(c)}
                    placeholder={placeholderFor(c)}
                    bind:value={c.value}
                    invalid={missing === at && !filled(c)}
                    aria-describedby={missing === at && !filled(c) ? `condError${at}` : undefined}
                  />
                </div>
              {/if}
            {/if}
          </div>
          {#if g || group.conditions.length > 1}
            <Button
              variant="ghost"
              icon
              size="sm"
              class="max-sm:-me-1.5"
              aria-label="Remove {g ? "exception" : "condition"} {i + 1}"
              onclick={() => removeCondition(group, g, i)}
            >
              <Icon name="x" size={15} />
            </Button>
          {/if}
          {#if missing === at && !filled(c)}
            <p id="condError{at}" class="text-sm text-destructive max-sm:col-span-2 sm:col-start-2" role="alert">{typeOf(c) === "list" ? "Pick a list." : "Fill in this condition."}</p>
          {/if}
        </li>
      {/each}
    </ol>
{/snippet}

{#snippet header()}
  <div class="-mt-1 flex min-h-8 items-center gap-2">
    <label class="group/name -ms-2 flex h-8 min-w-0 cursor-text items-center gap-2 rounded-md px-2 focus-within:ring-2 focus-within:ring-ring [@media(hover:hover)]:hover:bg-foreground/[0.06]">
      <span class="relative grid min-w-0 text-base font-semibold">
        <span class="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre" aria-hidden="true">{draft.name || suggestion || "Name this rule"}{"\u200b"}</span>
        <input
          class="absolute inset-0 w-full min-w-0 truncate bg-transparent outline-none placeholder:text-muted-foreground"
          maxlength={80}
          size="1"
          aria-label="Rule name"
          autocomplete="off"
          placeholder={suggestion || "Name this rule"}
          bind:this={nameInput}
          bind:value={draft.name}
          aria-invalid={nameError ? "true" : undefined}
          aria-describedby={nameError ? "ruleName-error" : undefined}
          oninput={() => (nameError = "")}
        />
      </span>
      <Icon name="edit" size={14} class="shrink-0 text-muted-foreground" />
    </label>
  </div>
  {#if nameError}<p id="ruleName-error" class="text-sm text-destructive" role="alert">{nameError}</p>{/if}
{/snippet}

<Dialog
  title={editing ? "Edit rule" : "New rule"}
  size="md"
  guard
  {header}
  bind:open
  {onclose}
  onOpenAutoFocus={(e) => {
    e.preventDefault();
    document.getElementById("condField0-0")?.focus({ preventScroll: true });
  }}
>
  <div class="flex flex-col gap-2" bind:this={condsEl}>
    {@render conditionList(draft, 0)}
    <div class="flex flex-wrap items-center gap-2 text-sm sm:ps-[5rem]">
      <Icon name="leadsTo" size={18} class="shrink-0 text-muted-foreground rtl:-scale-x-100" />
      <Segmented
        label="Then"
        size="sm"
        bind:value={draft.action}
        danger={["block"]}
        options={actions.map((a) => [a, ACTION_LABELS[a]])}
      />
      {#if draft.action === "harder"}
        <span class="flex items-center gap-1.5 max-sm:ps-[26px]">
          <label for="ruleFactor">by</label>
          <div class="w-16"><Input type="number" id="ruleFactor" size="sm" min="1.5" max="10" step="0.5" inputmode="decimal" bind:value={draft.factor} /></div>
          <span>times</span>
        </span>
      {/if}
      {#if ends}
        <Select
          size="sm"
          aria-label="How long this rule lasts"
          options={[["kept", `${until(ends)} left`], ...DURATIONS]}
          bind:value={lasts}
        />
      {/if}
    </div>
    {#each draft.unless as group, i (group)}
      <div transition:unfold>{@render conditionList(group, i + 1)}</div>
    {/each}
    <div class="mt-1 sm:ps-[5rem]">
      <Button variant="ghost" size="sm" class="-ms-1.5 ps-1.5 text-muted-foreground" onclick={() => addCondition(draft, 0)}>
        <Icon name="plus" size={14} />
        Add a condition
      </Button>
      <Button variant="ghost" size="sm" class="ps-1.5 text-muted-foreground" onclick={addException}>
        <Icon name="plus" size={14} />
        Add an exception
      </Button>
    </div>
  </div>

  <RuleImpact bind:this={impact} rule={draft} from={bot} {ahead} {behind} siteKey={app.key.siteKey} ready={everyCondition.every(filled)} />

  {#if error}
    <p class="text-sm text-destructive" role="alert">{error}</p>
  {/if}

  {#each Object.entries(DIMS) as [field, dim] (field)}
    {#if seen[dim]?.length}
      <datalist id="ruleSeen-{field}">
        {#each seen[dim] as row (row.value)}
          <option value={row.value}>{field === "country" ? `${countryName(row.value)}, ` : ""}{compact(row.n)} this week</option>
        {/each}
      </datalist>
    {/if}
  {/each}
  {#if used.has("ruleFlagOptions")}
    <datalist id="ruleFlagOptions">
      {#each catalog.signals.flatMap((g) => g.signals) as [id] (id)}
        <option value={id}></option>
      {/each}
      <option value="agent:*"></option>
      <option value="rule:*"></option>
    </datalist>
  {/if}
  {#if used.has("ruleAgentOptions")}
    <datalist id="ruleAgentOptions">
      {#each catalog.agents as [id, n] (id)}
        <option value={id}>{n}</option>
      {/each}
    </datalist>
  {/if}
  <datalist id="ruleVerdictOptions">
    {#each VERDICTS as v (v)}
      <option value={v}></option>
    {/each}
  </datalist>
  <datalist id="ruleAccountEvents">
    <option value="login"></option>
    <option value="signup"></option>
    <option value="password_reset"></option>
    <option value="custom"></option>
  </datalist>
  <datalist id="ruleConfOptions">
    <option value="high"></option>
    <option value="medium"></option>
    <option value="low"></option>
  </datalist>

  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>Cancel</Button>
    <Button variant="primary" loading={busy} aria-keyshortcuts="Meta+Enter Control+Enter" onclick={save}>{editing ? "Save rule" : "Add rule"}</Button>
  {/snippet}
</Dialog>

{#if listEditor}
  <ListEditor
    stacked
    id={listEditor.id}
    onchange={(l) => {
      const { cond } = listEditor;
      impact?.relist(l?.id ?? listEditor.id);
      if (!l) {
        lists = lists.filter((x) => x.id !== listEditor.id);
        cond.value = lists[0]?.id ?? "";
        return;
      }
      const entry = { id: l.id, name: l.name, count: l.items.length };
      lists = lists.some((x) => x.id === l.id)
        ? lists.map((x) => (x.id === l.id ? entry : x))
        : [entry, ...lists];
      cond.value = l.id;
    }}
    onclose={() => (listEditor = null)}
  />
{/if}
