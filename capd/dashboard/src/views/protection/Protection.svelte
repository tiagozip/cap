<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  Checkbox,
  Group,
  Icon,
  PageHeader,
  Row,
  Segmented,
  Select,
  Skeleton,
  Slider,
  Switch,
  Table,
  Tag,
} from "../../components/cap/index.js";
import Odometer from "../../components/cap/Odometer.svelte";
import {
  Card,
  CardContent,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  RadioGroup,
  RadioGroupItem,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tip,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { catalog, loadCatalog } from "../../lib/catalog.svelte.js";
import { compact } from "../../lib/format.js";
import { app, navigate, openEvents } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { loadSample } from "../../polish/protection/impact.js";
import { policyDiff } from "../../polish/protection/policy.js";
import BlockRules from "../config/BlockRules.svelte";
import { PRESETS, presetOf } from "../config/presets.js";
import Rules from "../rules/Rules.svelte";

const key = app.key;

const fromConfig = (c) => ({
  protocol:
    c.protocol === "sha256-pow" || (!c.protocol && !c.rsw)
      ? "sha256-pow"
      : "hashwx",
  hashwxDifficulty: c.hashwxDifficulty ?? 1_000_000,
  sha256Fallback: !!c.sha256Fallback,
  automation: c.blockAutomatedBrowsers ? "block" : "report",
  scripted: c.blockAutomatedInteractions
    ? "block"
    : c.detectAutomatedInteractions
      ? "report"
      : "off",
  behavior: c.behavior ?? "off",
  agents: c.blockAgents ?? "off",
  signedAgents: !!c.allowVerifiedAgents,
  signals: { ...(c.signalActions ?? {}) },
  agentActions: { ...(c.agentActions ?? {}) },
  threshold: c.behaviorThreshold ?? 0.75,
  strict: !!c.behaviorStrict,
  requireInteraction: c.requireInteraction === true,
});

const toPatch = (f) => ({
  instrumentation: true,
  blockAutomatedBrowsers: f.automation === "block",
  detectAutomatedInteractions: f.scripted === "report",
  blockAutomatedInteractions: f.scripted === "block",
  behavior: f.behavior,
  blockAgents: f.agents,
  allowVerifiedAgents: f.signedAgents,
  signalActions: f.signals,
  agentActions: f.agentActions,
  behaviorThreshold: Number(f.threshold) === 0.75 ? null : Number(f.threshold),
  behaviorStrict: f.strict,
  requireInteraction: f.requireInteraction,
  ...(f.protocol === "hashwx" && {
    protocol: f.protocol,
    hashwxDifficulty: Number(f.hashwxDifficulty),
    sha256Fallback: f.sha256Fallback,
  }),
});

let saved = $state(fromConfig(key.config ?? {}));
let form = $state(fromConfig(key.config ?? {}));
let saving = $state(false);
let checkQuery = $state("");
let focusRing = $state(null);
let collapsed = $state(new Set());
const sectionOpen = (label) => !!checkQuery.trim() || !collapsed.has(label);
const toggleSection = (label) => {
  const next = new Set(collapsed);
  if (next.has(label)) next.delete(label);
  else next.add(label);
  collapsed = next;
};
let narrow = $state(false);
$effect(() => {
  const mq = matchMedia("(width < 40rem)");
  const sync = () => {
    narrow = mq.matches;
  };
  sync();
  mq.addEventListener("change", sync);
  return () => mq.removeEventListener("change", sync);
});
let seen = $state(null);
let agentSeen = $state({});
Promise.all([
  loadCatalog(),
  api(
    "GET",
    `/keys/${key.siteKey}/analytics/top${qs({ range: "7d", dims: "flag,agent", limit: 100 })}`,
  ),
]).then(([, top]) => {
  seen = Object.fromEntries((top?.flag ?? []).map((r) => [r.value, r.n]));
  agentSeen = Object.fromEntries((top?.agent ?? []).map((r) => [r.value, r.n]));
});

const level = $derived(
  presetOf({
    protocol: form.protocol,
    hashwxDifficulty: Number(form.hashwxDifficulty),
    instrumentation: true,
    blockAutomatedBrowsers: form.automation === "block",
    blockAutomatedInteractions: form.scripted === "block",
    behavior: form.behavior,
  }),
);

const applyPreset = (p) => {
  const c = p.config;
  form.protocol = c.protocol;
  form.hashwxDifficulty = c.hashwxDifficulty;
  form.sha256Fallback = c.sha256Fallback;
  form.automation = c.blockAutomatedBrowsers ? "block" : "report";
  form.scripted = c.blockAutomatedInteractions
    ? "block"
    : form.scripted === "block"
      ? "report"
      : form.scripted;
  form.behavior = c.behavior;
};

const seconds = (rate, difficulty = form.hashwxDifficulty) => {
  const s = Number(difficulty) / rate;
  return s < 10 ? Number(s.toFixed(1)) : Math.round(s);
};
const solveHelp = $derived(
  `About ${seconds(1_480_000)} s on a laptop and ${seconds(600_000)} s on a phone.`,
);

const dirty = $derived(
  JSON.stringify(toPatch(form)) !== JSON.stringify(toPatch(saved)),
);

let week = $state(null);
$effect(() => {
  if (!dirty || week) return;
  loadSample(key.siteKey, "redeem", 7).then(
    (s) => {
      week = s;
    },
    () => {},
  );
});
const COVERED = [
  "signals",
  "agentActions",
  "agents",
  "signedAgents",
  "behavior",
  "threshold",
  "scripted",
];
const covered = $derived(
  COVERED.some((k) => JSON.stringify(form[k]) !== JSON.stringify(saved[k])),
);
const diff = $derived(
  week && covered ? policyDiff(week, saved, form, catalog.signedAgents) : null,
);
const diffText = $derived.by(() => {
  if (!diff) return null;
  const { more, fewer } = diff;
  if (more && fewer)
    return {
      n: more,
      after: ` more blocked, ${compact(fewer)} more let through last week`,
    };
  if (more) return { n: more, after: " more solves blocked last week" };
  if (fewer) return { n: fewer, after: " more solves let through last week" };
  return { text: "No change to last week's solves" };
});

const signals = $derived(
  catalog.signals.flatMap((g) =>
    g.signals.map(([id, text, strength]) => ({
      id,
      text,
      strength,
      def: catalog.defaultOff?.includes(id) ? "off" : "report",
      group: g.label,
      requires: g.requires,
    })),
  ),
);
const matches = (...texts) => {
  const q = checkQuery.trim().toLowerCase();
  return !q || texts.some((t) => t?.toLowerCase().includes(q));
};
const signalRelevant = (s) =>
  !!seen?.[s.id] || s.id in saved.signals || s.id in form.signals;
const agentRelevant = (id) =>
  !!agentSeen[id] || id in saved.agentActions || id in form.agentActions;
const seenCount = $derived(
  seen
    ? signals.filter(signalRelevant).length +
        catalog.agents.filter(([id]) => agentRelevant(id)).length
    : null,
);
let picked = $state(null);
const show = $derived(picked ?? (seenCount ? "fired" : "all"));
const shownSignals = $derived(
  signals.filter(
    (s) =>
      (show === "all" || !!checkQuery.trim() || signalRelevant(s)) &&
      matches(s.text, s.group, s.id),
  ),
);
const shownAgents = $derived(
  catalog.agents.filter(
    ([id, name, about]) =>
      (show === "all" || !!checkQuery.trim() || agentRelevant(id)) &&
      matches(id, name, about, "AI agents"),
  ),
);

const ROWS = [
  {
    id: "automation",
    title: "Automation tools",
    text: "Headless and remote-controlled browsers, like Puppeteer, Playwright or Selenium.",
    options: [
      ["report", "Flag"],
      ["block", "Block"],
    ],
    blockNote: "This also stops your own test scripts.",
  },
  {
    id: "scripted",
    title: "Scripted clicks",
    text: "Clicks and key presses that a script sent instead of a person.",
    options: [
      ["off", "Allow"],
      ["report", "Flag"],
      ["block", "Block"],
    ],
  },
  {
    id: "behavior",
    title: "Robotic movement",
    text: "Mouse paths and typing rhythm that don't look like a person.",
    options: [
      ["off", "Allow"],
      ["report", "Flag"],
      ["block", "Block"],
    ],
  },
  {
    id: "agents",
    title: "AI agents",
    text: "Browsers that ChatGPT, Claude, Comet and similar tools drive for someone.",
    options: [
      ["off", "Flag"],
      ["identified", "Block known"],
      ["all", "Block all"],
    ],
  },
];

async function save() {
  saving = true;
  const patch = $state.snapshot(toPatch(form));
  const res = await api("PUT", `/keys/${key.siteKey}/config`, patch);
  saving = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't save protection settings", "error");
    return;
  }
  if (app.key?.siteKey === key.siteKey)
    app.key.config = { ...app.key.config, ...patch };
  saved = fromConfig({ ...(key.config ?? {}), ...patch });
  form = fromConfig({ ...(key.config ?? {}), ...patch });
  toast("Protection settings saved");
}
const agentDefault = (id) =>
  form.signedAgents && catalog.signedAgents.includes(id)
    ? "Allow"
    : form.agents === "off"
      ? "Flag"
      : "Block";
let rulesView = $state(null);
let blockView = $state(null);
let ruleCount = $state(null);
let blockCount = $state(null);
</script>

{#snippet sectionHead(label, count)}
  {@const shown = sectionOpen(label)}
  <TableRow class="bg-muted/50 hover:bg-muted/50">
    <TableCell colspan={narrow ? 2 : 3} class="h-9! p-0!">
      <button
        type="button"
        class="flex h-9 w-full cursor-pointer items-center gap-1.5 ps-6 pe-6 text-left text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:ps-10 [.cap-card_&]:ps-5"
        aria-expanded={shown}
        onclick={() => toggleSection(label)}
      >
        <Icon name="right" size={12} class="transition-[rotate] duration-150 motion-reduce:transition-none {shown ? 'rotate-90' : ''}" />
        {label}
        <span class="text-faint-foreground tabular-nums">{count}</span>
      </button>
    </TableCell>
  </TableRow>
{/snippet}

{#snippet changedDot(changed)}
  <span
    class="size-1.5 shrink-0 rounded-full bg-primary {changed ? '' : 'scale-50 opacity-0'} motion-safe:transition-[scale,opacity] motion-safe:duration-200 motion-safe:ease-(--ease-out)"
  >{#if changed}<span class="sr-only">Unsaved change</span>{/if}</span>
{/snippet}

{#snippet seenLink(n, filter)}
  {#if n}
    <button
      type="button"
      class="cursor-pointer rounded-sm tabular-nums underline decoration-muted-foreground/50 decoration-dotted underline-offset-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-solid"
      onclick={() => openEvents([filter])}
    >
      {compact(n)}
    </button>
  {:else}
    <span class="text-faint-foreground">0</span>
  {/if}
{/snippet}

<PageHeader title="Protection" />

<div class="flex max-w-4xl flex-col gap-6 px-4 pt-5 pb-12 md:px-5">
  <Group id="protLevel" title="Defaults">
    <RadioGroup
      aria-labelledby="protLevel"
      class="gap-0 py-5 sm:grid-cols-3 sm:gap-2"
      bind:value={
        () => level,
        (id) => {
          const p = PRESETS.find((x) => x.id === id);
          if (p) applyPreset(p);
        }
      }
    >
      {#each PRESETS as p, i (p.id)}
        <label
          data-checked={level === p.id || undefined}
          data-focus-ring={focusRing === p.id || undefined}
          class="group/preset relative isolate flex cursor-pointer flex-col gap-1 rounded-xl bg-card px-3.5 py-3 max-sm:rounded-none max-sm:first-of-type:rounded-t-xl max-sm:last-of-type:rounded-b-xl data-focus-ring:z-10 shadow-control data-focus-ring:ring-2 data-focus-ring:ring-ring motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[0.98] [@media(hover:hover)]:hover:bg-muted/60 [@media(hover:hover)]:data-checked:hover:bg-card"
          onfocusin={(e) => (focusRing = e.target.matches(":focus-visible") ? p.id : null)}
          onfocusout={() => (focusRing = null)}
        >
          <span
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 -z-10 scale-[0.97] rounded-[inherit] bg-primary/[0.035] opacity-0 dark:bg-primary/[0.07] shadow-[inset_0_0_0_1.5px_var(--primary)] group-data-checked/preset:scale-100 group-data-checked/preset:opacity-100 motion-safe:transition-[scale,opacity] motion-safe:duration-200 motion-safe:ease-(--ease-out)"
          ></span>
          <span class="flex items-center justify-between gap-2 text-sm font-medium">
            <span class="flex items-center gap-2.5">
              {p.name}
              <span class="flex gap-0.5" title="Strength {i + 1} of 3">
                {#each [0, 1, 2] as j}
                  <span
                    class="h-1 w-2.5 rounded-[1px] {j > i ? 'bg-muted-foreground/15' : 'bg-muted-foreground/70 group-data-checked/preset:bg-primary'}"></span>
                {/each}
              </span>
            </span>
            <RadioGroupItem value={p.id} class="focus-visible:ring-0" />
          </span>
          <span class="text-sm text-pretty text-muted-foreground">{p.text}</span>
          <span class="mt-auto pt-1.5 text-xs text-faint-foreground tabular-nums">About {seconds(600_000, p.config.hashwxDifficulty)} s on a phone</span>
        </label>
      {/each}
      {#if level === "custom"}
        <p class="pt-3 text-xs text-pretty text-muted-foreground sm:col-span-3 sm:pt-1">These settings don't match a default. Picking one changes difficulty, automation tools, scripted clicks and robotic movement.</p>
      {/if}
    </RadioGroup>
    {#if form.protocol === "hashwx"}
      <Row label="HashWX difficulty" help={solveHelp}>
        <div class="flex w-full max-w-72 items-center gap-3">
          <Slider
            bind:value={() => Number(form.hashwxDifficulty), (v) => (form.hashwxDifficulty = v)}
            min={50000}
            max={5000000}
            step={50000}
            size="sm"
            thumbLabel="HashWX difficulty"
          />
          <output class="w-20 shrink-0 text-right text-sm tabular-nums">{Number(form.hashwxDifficulty).toLocaleString()}</output>
        </div>
      </Row>
    {:else}
      <Row label="Puzzle difficulty" help="This key uses SHA-256 puzzles. Picking a default above switches it to HashWX.">
        <Button size="sm" onclick={() => navigate({ view: "key", siteKey: key.siteKey, tab: "configuration" })}>Open puzzle settings</Button>
      </Row>
    {/if}
    {#each ROWS as row (row.id)}
      <Row label={row.title} help={row.text}>
        <Segmented
          size="sm"
          label={row.title}
          options={row.options}
          danger={["block", "identified", "all"]}
          bind:value={form[row.id]}
        />
        {#snippet below()}
          {#if row.blockNote && form[row.id] === "block"}
            <p class="text-sm text-pretty text-warning-ink @2xl/row:text-right">{row.blockNote}</p>
          {/if}
          {#if row.id === "behavior" && form.behavior !== "off"}
            <div class="flex w-full flex-col gap-3 rounded-lg border border-border p-3 @2xl/row:max-w-md">
              <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
                <span class="min-w-0">{form.behavior === "block" ? "Block" : "Flag"} when Cap is this sure</span>
                <div class="flex w-full items-center gap-3 sm:w-44">
                  <Slider bind:value={form.threshold} min={0.4} max={1} step={0.05} size="sm" thumbLabel="{form.behavior === 'block' ? 'Block' : 'Flag'} when Cap is this sure" />
                  <output class="w-9 shrink-0 text-right tabular-nums">{Math.round(form.threshold * 100)}%</output>
                </div>
              </div>
              <label class="flex cursor-pointer items-center justify-between gap-4 text-sm" title="Catches more bots, and some people using voice control">
                Count weak signals
                <Switch bind:checked={form.strict} label="Count weak signals" />
              </label>
              {#if form.behavior === "block"}
                <label class="flex cursor-pointer items-center justify-between gap-4 text-sm" title="Leave off for invisible widgets">
                  Require a click or key press
                  <Switch bind:checked={form.requireInteraction} label="Require a click or key press" />
                </label>
              {/if}
            </div>
          {/if}
          {#if row.id === "agents"}
            <label class="flex cursor-pointer items-start gap-2.5 text-sm text-muted-foreground">
              <span class="flex h-[1lh] items-center"><Checkbox bind:checked={form.signedAgents} label="Let in agents that sign their requests" /></span>
              Let in agents that sign their requests
            </label>
          {/if}
        {/snippet}
      </Row>
    {/each}
  </Group>

  <Card variant="layered" class="cap-card">
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-2.5 pb-3">
      <span class="flex min-w-0 items-center gap-1.5 text-sm">
        <span class="font-semibold">Rules</span>{#if ruleCount}<span class="text-muted-foreground tabular-nums">{ruleCount}</span>{/if}
      </span>
      <span class="flex flex-wrap items-center gap-2">
        <Button size="sm" class="ps-2" onclick={() => rulesView?.openHistory()}><Icon name="clock" size={14} />History</Button>
        {#if ruleCount}<Button size="sm" onclick={() => rulesView?.pickTemplate()}>Start from a template</Button>{/if}
        <Button variant="primary" size="sm" class="ps-2" onclick={() => rulesView?.newRule()}><Icon name="plus" size={14} />New rule</Button>
      </span>
    </div>
    <CardContent class="px-0"><Rules bind:this={rulesView} bind:count={ruleCount} /></CardContent>
  </Card>

  <Card variant="layered" class="cap-card">
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-2.5 pb-3">
      <span class="flex min-w-0 items-center gap-1.5 text-sm">
        <span class="font-semibold">Blocked networks</span>{#if blockCount}<span class="text-muted-foreground tabular-nums">{blockCount}</span>{/if}
      </span>
      <span class="flex flex-wrap items-center gap-2">
        <Button size="sm" class="ps-2" onclick={() => blockView?.add()}><Icon name="plus" size={14} />Block a network</Button>
      </span>
    </div>
    <CardContent class="px-0"><BlockRules bind:this={blockView} bind:count={blockCount} /></CardContent>
  </Card>


  <Card variant="layered" class="cap-card">
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-2.5 pb-3">
      <span class="flex min-w-0 items-center gap-1.5 text-sm">
        <span class="font-semibold">Single checks</span>
      </span>
      <span class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      {#if seenCount}
        <Segmented
          size="sm"
          label="Which checks to show"
          options={[
            ["fired", `Fired or changed, ${seenCount}`],
            ["all", `All, ${signals.length + catalog.agents.length}`],
          ]}
          bind:value={() => show, (v) => (picked = v)}
        />
      {/if}
      <InputGroup class="w-full sm:w-56">
        <InputGroupAddon><Icon name="search" size={15} /></InputGroupAddon>
        <InputGroupInput bind:value={checkQuery} placeholder="Search checks" aria-label="Search checks" />
      </InputGroup>
      </span>
    </div>
    <Skeleton data={seen} sample={{}} label="Loading checks">
      {#snippet children(counts)}
        <CardContent class="max-h-[36rem] overflow-y-auto px-0">
        <Table flush class="max-sm:[&>table]:table-fixed">
          <TableHeader class="sticky top-0 z-10 bg-background!">
            <TableRow>
              <TableHead>Check</TableHead>
              <TableHead class="w-px text-right! whitespace-nowrap max-lg:hidden">This week</TableHead>
              <TableHead class="w-48"><span class="ps-3.5">Action</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {#each shownSignals as s, i (s.id)}
              {#if s.group !== shownSignals[i - 1]?.group}
                {@render sectionHead(s.group, shownSignals.filter((x) => x.group === s.group).length)}
              {/if}
              {#if sectionOpen(s.group)}
              <TableRow>
                <TableCell class="whitespace-normal">
                  <span class="flex min-w-0 flex-col">
                    <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span class="text-pretty [overflow-wrap:anywhere]">{s.text}</span>
                      {#if s.strength === "strong"}<Tag tone="warning">Strong</Tag>{/if}
                    </span>
                    {#if s.requires === "behavior" && form.behavior === "off"}
                      <span class="text-xs text-muted-foreground">Runs once robotic movement is set to Flag or Block</span>
                    {/if}
                    <span class="text-xs text-muted-foreground tabular-nums lg:hidden">{compact(counts[s.id] ?? 0)} this week</span>
                  </span>
                </TableCell>
                <TableCell class="text-right whitespace-nowrap max-lg:hidden">{@render seenLink(counts[s.id], `flag:${s.id}`)}</TableCell>
                <TableCell>
                  <span class="flex items-center gap-2">
                  {@render changedDot((form.signals[s.id] ?? s.def) !== (saved.signals[s.id] ?? s.def))}
                  <Select
                    size="sm"
                    class="w-36 shrink-0"
                    aria-label="What to do with: {s.text}"
                    options={[
                      ["off", "Allow"],
                      ["report", "Flag"],
                      ["block", "Block"],
                    ]}
                    bind:value={() => form.signals[s.id] ?? s.def, (v) => {
                      if (v === s.def) delete form.signals[s.id];
                      else form.signals[s.id] = v;
                    }}
                  />
                  </span>
                </TableCell>
              </TableRow>
              {/if}
            {/each}
            {#if shownAgents.length}{@render sectionHead("AI agents", shownAgents.length)}{/if}
            {#each sectionOpen("AI agents") ? shownAgents : [] as [id, name, about] (id)}
              <TableRow>
                <TableCell class="whitespace-normal">
                  <span class="flex min-w-0 flex-col">
                    <span class="flex min-w-0 items-center gap-2.5"><AgentIcon {id} /><span class="min-w-0 text-pretty [overflow-wrap:anywhere]">{name.slice(0, name.lastIndexOf(" ") + 1)}<span class="whitespace-nowrap">{name.slice(name.lastIndexOf(" ") + 1)}{#if catalog.signedAgents.includes(id)}
                      <Tip label="Signs requests">
                        {#snippet children(props)}
                          <button {...props} type="button" class="relative ms-1.5 inline-flex cursor-default rounded-full align-[-3px] text-info after:absolute after:-inset-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                              <path fill="currentColor" d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" />
                              <path d="m9 12 2 2 4-4" fill="none" stroke="#fff" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" />
                            </svg>
                            <span class="sr-only">Signs requests</span>
                          </button>
                        {/snippet}
                      </Tip>
                    {/if}</span></span></span>
                    {#if about}<span class="ps-[26px] text-xs text-pretty text-muted-foreground">{about}</span>{/if}
                    <span class="text-xs text-muted-foreground tabular-nums lg:hidden">{compact(agentSeen[id] ?? 0)} this week</span>
                  </span>
                </TableCell>
                <TableCell class="text-right whitespace-nowrap max-lg:hidden">{@render seenLink(agentSeen[id], `agent:${id}`)}</TableCell>
                <TableCell>
                  <span class="flex items-center gap-2">
                  {@render changedDot((form.agentActions[id] ?? "default") !== (saved.agentActions[id] ?? "default"))}
                  <Select
                    size="sm"
                    class="w-36 shrink-0"
                    aria-label="What to do with {name}"
                    options={[
                      ["default", `Default, ${agentDefault(id)}`],
                      ["allow", "Allow"],
                      ["report", "Flag"],
                      ["block", "Block"],
                    ]}
                    bind:value={() => form.agentActions[id] ?? "default", (v) => {
                      if (v === "default") delete form.agentActions[id];
                      else form.agentActions[id] = v;
                    }}
                  />
                  </span>
                </TableCell>
              </TableRow>
            {/each}
            {#if !shownSignals.length && !shownAgents.length}
              <TableRow><TableCell colspan="3" class="text-muted-foreground">{checkQuery.trim() ? `No checks match "${checkQuery.trim()}".` : "No checks fired this week."}</TableCell></TableRow>
            {/if}
          </TableBody>
        </Table>
        </CardContent>
      {/snippet}
    </Skeleton>
  </Card>
  {#if dirty}
    <div
      class="sticky bottom-5 z-40 flex w-full max-w-md items-center gap-2 self-center rounded-xl bg-popover py-2 ps-4 pe-2 text-sm text-popover-foreground shadow-overlay transition-[translate,opacity] duration-200 ease-(--ease-out) starting:translate-y-3 starting:opacity-0 motion-reduce:transition-none"
      role="status"
    >
      <span class="me-auto flex min-w-0 flex-col">
        <span>Unsaved changes</span>
        {#if diffText}
          <span class="text-xs text-pretty text-muted-foreground tabular-nums transition-[opacity,translate] duration-200 ease-(--ease-out) starting:-translate-y-0.5 starting:opacity-0 motion-reduce:transition-none">
            {#if diffText.text}{diffText.text}{:else}<Odometer class="text-popover-foreground" value={diffText.n} format={compact} />{diffText.after}{/if}
          </span>
        {/if}
      </span>
      <Button variant="ghost" size="sm" onclick={() => (form = fromConfig({ ...(key.config ?? {}) }))}>Discard</Button>
      <Button variant="primary" size="sm" loading={saving} onclick={save}>Save changes</Button>
    </div>
  {/if}
</div>
