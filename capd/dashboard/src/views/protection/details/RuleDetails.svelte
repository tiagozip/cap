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
import TimeLeft from "../TimeLeft.svelte";
import CodeParts from "./CodeParts.svelte";
import { details, idOf, loadRuleCode, ruleJson } from "./details.svelte.js";
import Matches from "./Matches.svelte";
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
const SENTENCES = {
  automation:
    "Cap runs these checks in the browser, and any one of them is enough.",
  scripted:
    "Cap counts the clicks and key presses that a script sent instead of a person.",
  behavior:
    "Each signal adds to a score, and Cap acts when the score gets high enough.",
  agents:
    "Cap looks for the marks an agent leaves in the page, in its user agent and in signed requests.",
};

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
  note: code.without[id],
});
const byCount = (items) =>
  items.toSorted((a, b) => (b.count ?? 0) - (a.count ?? 0));

const COVERS = {
  automation: () => code.gating,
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
const sentence = $derived.by(() => {
  if (!builtIn) return "";
  if (SENTENCES[row.id]) return SENTENCES[row.id];
  if (kind === "signal") return code?.without[row.id.slice(7)] ?? "";
  if (kind === "ready" || row.custom) return row.hover || row.note;
  if (account && code && !code.account[account])
    return `${row.hover ? `${row.hover.replace(/\.$/, "")}. ` : ""}A connector reports this one, so it has no code in Cap.`;
  const tuned = code?.limits[account]?.some(
    (name) =>
      ACCOUNT_LIMITS[name] && Number(limits[name]) !== ACCOUNT_LIMITS[name][0],
  );
  return (tuned && row.note) || row.hover || "";
});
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
    <span class="me-auto min-w-0 text-pretty [overflow-wrap:anywhere] {draft.error ? 'text-destructive' : ''}" role="status">{draft.error || "Unsaved changes"}</span>
    <Button variant="ghost" size="sm" disabled={draft.saving} onclick={draft.discard}>Discard</Button>
    <Button variant="primary" size="sm" loading={draft.saving} onclick={draft.save}>{draft.error ? "Try again" : "Save changes"}</Button>
  </div>
{/snippet}

<Drawer bind:open={() => !!row, (v) => !v && hide()} docked title={row?.title ?? ""} titleClass="whitespace-normal! text-pretty [overflow-wrap:anywhere]" lead={row?.agent || row?.bot ? lead : undefined} footer={draft?.dirty ? saveRow : undefined}>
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

        {#if builtIn && (sentence || parts.length || covered.length || codeFailed)}
          <section>
            {@render heading("How this is triggered")}
            {#if sentence}<p class="text-pretty text-muted-foreground">{sentence}</p>{/if}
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
