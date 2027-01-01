<script>
import { onMount, tick, untrack } from "svelte";
import AgentIcon from "../../../components/cap/AgentIcon.svelte";
import {
  Button,
  CodeBlock,
  CopyText,
  Drawer,
  Icon,
} from "../../../components/cap/index.js";
import { catalog, signalInfo } from "../../../lib/catalog.svelte.js";
import { locale } from "../../../lib/locale.js";
import { app, pageQuery, setQuery } from "../../../lib/state.svelte.js";
import Creature from "../../bots/Creature.svelte";
import {
  ACCOUNT_LIMITS,
  EMAIL_SIGNALS,
  LIMIT_NOUNS,
} from "../../config/form.js";
import Choice from "../Choice.svelte";
import { OBVIOUS_BOT } from "../defaults.js";
import TimeLeft from "../TimeLeft.svelte";
import CodeParts from "./CodeParts.svelte";
import { details, idOf, loadRuleCode, ruleJson } from "./details.svelte.js";
import Matches from "./Matches.svelte";
import { loadEvidence, reportUrl } from "./report.js";
import SignalList from "./SignalList.svelte";

let {
  groups,
  settings,
  activity = {},
  limits = {},
  countOf = () => null,
  draft,
} = $props();

const SCORES = [
  ["takeover", "Takeover score"],
  ["abuse", "Abuse score"],
  ["bot", "Bot score"],
];

let code = $state.raw(null);
let codeFailed = $state(false);
const fetchCode = () => {
  codeFailed = false;
  loadRuleCode().then(
    (found) => {
      code = found;
    },
    () => {
      codeFailed = true;
    },
  );
};

const row = $derived(
  details.id && groups.flatMap((g) => g.rows).find((r) => r.id === details.id),
);
const kind = $derived(row?.id.split(":")[0]);
const rules = $derived(row?.rules ?? []);
const account = $derived(
  kind === "check"
    ? row.id.slice(6)
    : kind === "email"
      ? EMAIL_SIGNALS[row.id.slice(6)]
      : null,
);
const builtIn = $derived(!!row && !rules.length);

const partsOf = (keys) => (keys ?? []).map((key) => code.snippets[key]);
const signalItem = (id) => ({
  id,
  text: signalInfo(id).text,
  count: countOf("flags", id),
  parts: partsOf(code.signals[id]),
  about: code.about.signals[id],
});
const byCount = (items) =>
  items.toSorted((a, b) => (b.count ?? 0) - (a.count ?? 0));

const COVERS = {
  obvious: () => [...OBVIOUS_BOT],
  automation: () => code.gating.filter((id) => !OBVIOUS_BOT.has(id)),
  scripted: () =>
    Object.keys(code.signals).filter((id) => id.startsWith("interaction_")),
  behavior: () =>
    Object.keys(code.signals).filter((id) => id.startsWith("bh_")),
  check: () => code.covers[account] ?? [],
};
const covered = $derived.by(() => {
  if (!code || !builtIn) return [];
  if (kind === "agents")
    return byCount(
      catalog.agents.map(([id, name]) => ({
        id: `agent:${id}`,
        agent: id,
        text: name,
        count: countOf("agents", id),
        parts: partsOf(code.agents[id]),
        about: code.about.agents[id],
      })),
    );
  return byCount((COVERS[kind]?.() ?? []).map(signalItem));
});
const parts = $derived.by(() => {
  if (!code || !builtIn) return [];
  const id = row.id.slice(kind.length + 1);
  return partsOf(
    {
      signal: code.signals[id],
      agent: code.agents[id],
      behavior: code.behaviorScore,
    }[kind] ?? code.account[account],
  );
});
const about = $derived.by(() => {
  if (!builtIn) return [];
  if (kind === "ready" || row.custom)
    return [row.hover || row.note].filter(Boolean);
  if (!code) return [];
  const id = row.id.slice(kind.length + 1);
  const told =
    code.about.builtIn[row.id] ??
    { signal: code.about.signals[id], agent: code.about.agents[id] }[kind] ??
    code.about.account[account];
  if (told) return told;
  return [
    row.hover && `${row.hover.replace(/\.$/, "")}.`,
    account &&
      !code.account[account] &&
      "A connector reports this one, so it has no code in Cap.",
  ].filter(Boolean);
});
const reportable = $derived(
  builtIn &&
    !!code &&
    kind !== "ready" &&
    !row.custom &&
    (!account || !!code.account[account]),
);
const evidenceOf = $derived(
  row?.filter
    ? [row.filter].flat()
    : covered
        .filter((item) => item.count)
        .slice(0, 20)
        .map((item) => (item.agent ? item.id : `flag:${item.id}`)),
);
let evidence = $state.raw(null);
let gathering = null;
const gather = () => {
  if (gathering?.row !== row.id)
    gathering = { row: row.id, done: loadEvidence(evidenceOf) };
  const asked = gathering;
  return asked.done.then((found) => {
    if (row?.id === asked.row) evidence = { row: asked.row, found };
    return found;
  });
};
const report = (found) => reportUrl({ row, id, text: about, code }, found);
const openReport = async (event) => {
  if (evidence?.row === row.id) return;
  event.preventDefault();
  const tab = window.open("", "_blank");
  const found = await gather();
  if (!tab) return;
  tab.opener = null;
  tab.location.href = report(found);
};
const limitRows = $derived(
  (code?.limits[account] ?? [])
    .filter((name) => LIMIT_NOUNS[name] && limits[name] != null)
    .map((name) => [LIMIT_NOUNS[name], Number(limits[name])]),
);
const weights = $derived(
  row?.settings || !row?.weights
    ? []
    : SCORES.filter(([name]) => row.weights[name]),
);
const id = $derived(row && idOf(row));
const edit = $derived(row?.menu?.find((item) => item.label === "Edit"));

const hide = async () => {
  const was = details.id;
  details.id = null;
  setQuery("");
  await tick();
  setTimeout(() => {
    const at = document.activeElement;
    if (at && at !== document.body && at.isConnected) return;
    document
      .getElementById(`row-${was}`)
      ?.querySelector("[aria-haspopup=menu]")
      ?.focus({ preventScroll: true });
  });
};

onMount(() => {
  details.id = pageQuery().get("rule");
  return () => {
    details.id = null;
  };
});

$effect(() => {
  const asked = new URLSearchParams(app.route.query).get("rule");
  if (asked) details.id = asked;
});

let shown = null;
$effect(() => {
  if (row) {
    shown = row.id;
    if (!code) untrack(fetchCode);
    return;
  }
  if (shown && shown === details.id) untrack(hide);
  shown = null;
});
</script>

{#snippet heading(text)}<h3 class="text-sm font-semibold">{text}</h3>{/snippet}

{#snippet pairs(list)}
  <dl class="flex flex-col">
    {#each list as [name, value] (name)}
      <div class="flex min-h-7 items-center justify-between gap-4"><dt class="text-muted-foreground">{name}</dt><dd class="text-end tabular-nums">{value}</dd></div>
    {/each}
  </dl>
{/snippet}

{#snippet lead()}
  {#if row?.agent}<AgentIcon id={row.agent} size={20} />{:else if row?.bot}<Creature id={row.bot} size={28} />{/if}
{/snippet}

{#snippet saveRow()}
  <div class="flex shrink-0 items-center gap-2 border-t border-border py-3 ps-5 pe-4 text-sm">
    <span class="me-auto min-w-0 text-pretty [overflow-wrap:anywhere] {draft.error ? 'text-destructive' : ''}" role="status">{draft.note ? draft.note : draft.error || "Unsaved changes"}</span>
    <Button variant="ghost" size="sm" disabled={draft.saving || (draft.note && !draft.undo)} onclick={draft.undo ?? draft.discard}>{draft.note ? "Undo" : "Discard"}</Button>
    <Button variant="primary" size="sm" disabled={!!draft.note} loading={draft.saving} onclick={draft.save}>Save changes</Button>
  </div>
{/snippet}

<Drawer bind:open={() => !!row, (v) => !v && hide()} docked title={row?.title ?? ""} titleClass="whitespace-normal! text-pretty [overflow-wrap:anywhere]" lead={row?.agent || row?.bot ? lead : undefined} footer={draft?.dirty || draft?.note ? saveRow : undefined}>
  {#if row}
    {#key row.id}
      <div class="-my-5 flex min-w-0 flex-col text-sm *:-mx-5 *:flex *:min-w-0 *:flex-col *:gap-3 *:border-t *:border-border *:px-5 *:py-4 *:first:border-t-0" data-rule-details>
        <section>
          <div class="flex items-center justify-between gap-4">
            <span class="flex flex-wrap items-center gap-2">{@render heading("Action")}{#if row.expires}<TimeLeft at={row.expires} />{/if}</span>
            <Choice value={row.value} options={row.options} label="What to do with {row.title}" why={row.why} about={row.about} factor={row.factor} points={row.points} disabled={row.disabled} onpick={(v) => v !== row.value && row.set(v)} />
          </div>
        </section>

        {#if row.count != null}
          <section><Matches {row} {activity} /></section>
        {/if}

        {#if row.settings && !account}
          <section>{@render heading("Settings")}<div>{@render settings(row.settings)}</div></section>
        {/if}
        {#if limitRows.length}
          <section>{@render heading("Limits")}{@render pairs(limitRows.map(([name, n]) => [name, n.toLocaleString(locale)]))}</section>
        {/if}
        {#if row.settings && account}
          <section>{@render heading("Points it adds")}<div>{@render settings(row.settings)}</div></section>
        {:else if weights.length}
          <section>{@render heading("Points it adds")}{@render pairs(weights.map(([name, label]) => [label, `+${row.weights[name]}`]))}</section>
        {/if}

        {#if rules.length || row.conditions}
          <section>
            <div class="flex min-h-8 items-center justify-between gap-4">
              {@render heading("Conditions")}
              {#if edit}<Button size="sm" onclick={edit.run}><Icon name="edit" size={14} />Edit</Button>{/if}
            </div>
            <CodeBlock code={ruleJson(rules.length ? rules : [row.conditions])} filename="JSON" language="json" lineNumbers={false} wrap download={false} class="flex max-h-[36rem] flex-col rounded-lg [&>div]:min-h-0 [&>div]:overflow-y-auto [&_pre]:text-xs/5" />
          </section>
        {/if}

        {#if builtIn && (about.length || parts.length || covered.length || codeFailed)}
          <section>
            <div class="flex items-baseline justify-between gap-4">
              {@render heading("How this is triggered")}
              {#if reportable}<a href={report(evidence?.row === row.id ? evidence.found : {})} target="_blank" rel="noopener" class="shrink-0 rounded-sm text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline" onpointerenter={gather} onfocus={gather} onclick={openReport}>Report false positive</a>{/if}
            </div>
            {#each about as paragraph (paragraph)}<p class="text-pretty">{paragraph}</p>{/each}
            {#if codeFailed}
              <div class="flex items-center gap-3"><span>Couldn't load the code.</span><Button size="sm" onclick={fetchCode}>Try again</Button></div>
            {/if}
            {#if covered.length}<SignalList items={covered} />{/if}
            <CodeParts {parts} />
          </section>
        {/if}

        {#if id}
          <section>{@render heading("ID")}<CopyText value={id} label="Copy ID" /></section>
        {/if}
      </div>
    {/key}
  {/if}
</Drawer>
