<script>
import { tick } from "svelte";
import { botId } from "../../../../src/policy/bots.js";
import { splitActions } from "../../../../src/policy/split-signals.js";
import {
  Button,
  Icon,
  Menu,
  MenuItem,
  MenuSub,
  PageHeader,
  SectionNav,
  Slider,
} from "../../components/cap/index.js";
import {
  Card,
  CardContent,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { catalog, loadCatalog } from "../../lib/catalog.svelte.js";
import { firstRows } from "../../lib/first-rows.svelte.js";
import { compact } from "../../lib/format.js";
import { lockState } from "../../lib/locked.js";
import { trackSections } from "../../lib/sections.svelte.js";
import { app, navigate } from "../../lib/state.svelte.js";
import SaveBar from "../../polish/key-settings/SaveBar.svelte";
import {
  compileRule,
  estimate,
  lastSample,
  loadSample,
  stageOf,
} from "../../polish/protection/impact.js";
import { blockCounts, replay } from "../../polish/protection/policy.js";
import StrictFor from "../../polish/protection/StrictFor.svelte";
import ListFormDialog from "../accounts/ListFormDialog.svelte";
import { runsInstrumentation } from "../config/form.js";
import { PRESETS } from "../config/presets.js";
import { warmHistory } from "../rules/history-ahead.js";
import RuleEditor from "../rules/RuleEditor.svelte";
import RuleHistory from "../rules/RuleHistory.svelte";
import { ACTION_LABELS } from "../rules/rules.js";
import { REQUEST_TEMPLATES } from "../rules/templates.js";
import ChoiceHint from "./ChoiceHint.svelte";
import DefaultSettings from "./DefaultSettings.svelte";
import {
  actionOf,
  BLOCKED_WITH,
  DEFAULTS,
  DIFFICULTIES,
  difficultyStep,
  EXAMPLES,
  HARDER_FACTOR,
  laptopTime,
  levelForm,
  matchingLevel,
  OBVIOUS_BOT,
  phoneTime,
  toolTags,
  withAction,
} from "./defaults.js";
import { details } from "./details/details.svelte.js";
import RuleDetails from "./details/RuleDetails.svelte";
import { checkCounts, protectionDraft } from "./draft.js";
import RuleGroup from "./RuleGroup.svelte";
import {
  bySeen,
  createRuleBook,
  optionsFor,
  SECOND_PUZZLE,
  search,
  shapeOf,
} from "./rule-book.svelte.js";

const key = app.key;
const sk = key.siteKey;

const fromConfig = (c) => {
  const form = withLists(c);
  return { ...form, obvious: c.obviousBots ?? form.automation };
};
const withLists = (c) => ({
  ...configOnly(c),
  ...Object.fromEntries(
    (c.ignore ?? []).map((id) => [id, id === "agents" ? "ignore" : "off"]),
  ),
  ...Object.fromEntries((c.harder ?? []).map((id) => [id, "harder"])),
  ...Object.fromEntries((c.bypass ?? []).map((id) => [id, "allow"])),
});
const configOnly = (c) => ({
  instrumentation: runsInstrumentation(c),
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
  signals: { ...splitActions(c.signalActions) },
  agentActions: { ...(c.agentActions ?? {}) },
  threshold: c.behaviorThreshold ?? 0.75,
  strict: !!c.behaviorStrict,
  requireInteraction: c.requireInteraction === true,
});

const LISTED = DEFAULTS.map((d) => d.id).filter((id) => id !== "obvious");
const toPatch = (f) => ({
  instrumentation: f.instrumentation || f.behavior !== "off",
  blockAutomatedBrowsers: f.automation === "block",
  obviousBots: f.obvious === f.automation ? null : f.obvious,
  detectAutomatedInteractions: ["report", "allow", "harder"].includes(
    f.scripted,
  ),
  blockAutomatedInteractions: f.scripted === "block",
  behavior: ["allow", "harder"].includes(f.behavior) ? "report" : f.behavior,
  blockAgents: ["identified", "all"].includes(f.agents) ? f.agents : "off",
  bypass: LISTED.filter((id) => f[id] === "allow"),
  harder: LISTED.filter((id) => f[id] === "harder"),
  ignore: [
    ...(f.automation === "off" ? ["automation"] : []),
    ...(f.agents === "ignore" ? ["agents"] : []),
  ],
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

const kept = protectionDraft.get(sk);
const locked = lockState();
let saved = $state.raw(fromConfig(key.config ?? {}));
let form = $state({ ...fromConfig(key.config ?? {}), ...kept?.form });
let added = $state({ ...kept?.added });
let saving = $state(false);
let failure = $state("");
let saveBar = $state();
let undo = $state(null);
let note = $state("");
let dropped = $state([]);

const rulebook = createRuleBook(sk, { kept: kept?.moves });
const { store, book } = rulebook;

const counted = checkCounts.get(sk);
let activity = $state.raw(counted?.activity ?? null);
let reasons = $state.raw(counted?.reasons ?? null);
Promise.all([
  loadCatalog(),
  api("GET", `/keys/${sk}/analytics/checks${qs({ range: "7d" })}`),
  api(
    "GET",
    `/keys/${sk}/analytics/top${qs({ range: "7d", dims: "reason", f: ["type:redeem", "outcome:block"], limit: 100 })}`,
  ),
]).then(([, found, blocks]) => {
  reasons = blocks?.reason ?? reasons;
  if (!found?.flags) return;
  activity = found;
  checkCounts.set(sk, { activity, reasons });
});
const countOf = (kind, id) => activity && (activity[kind][id]?.n ?? 0);

let strictUntil = $state(key.strictUntil ?? null);
const view = $derived(
  strictUntil ? { ...form, ...levelForm("strict", form) } : form,
);
const shownLevel = $derived(strictUntil ? "strict" : matchingLevel(form));

const configDirty = $derived(
  JSON.stringify(toPatch(form)) !== JSON.stringify(toPatch(saved)),
);
const moved = $derived(
  rulebook.moved.length + Object.keys(added).length + dropped.length,
);
const dirty = $derived(configDirty || moved > 0);
const changed = (...fields) =>
  fields.some((k) => JSON.stringify(form[k]) !== JSON.stringify(saved[k]));

$effect(() => {
  if (!dirty) {
    protectionDraft.delete(sk);
    return;
  }
  const was = $state.snapshot(saved);
  protectionDraft.set(sk, {
    moves: $state.snapshot(book.moves),
    added: $state.snapshot(added),
    form: Object.fromEntries(
      Object.entries($state.snapshot(form)).filter(
        ([field, value]) =>
          JSON.stringify(value) !== JSON.stringify(was[field]),
      ),
    ),
  });
});
$effect(() => {
  if (!dirty) return;
  const warn = (e) => e.preventDefault();
  addEventListener("beforeunload", warn);
  return () => removeEventListener("beforeunload", warn);
});

const placed = new Map(
  REQUEST_TEMPLATES.filter((t) => t.section).map((t) => [shapeOf(t.rule), t]),
);
let challenges = $state.raw(lastSample(sk, "challenge", 7));
const needsChallenges = $derived(
  store.ready &&
    [...placed].some(
      ([shape, { rule }]) =>
        !rulebook.shapes.has(shape) &&
        stageOf(rule) === "challenge" &&
        !compileRule(rule).skipped.length,
    ),
);
let week = $state.raw(lastSample(sk, "redeem", 7));
loadSample(sk, "redeem", 7).then(
  (s) => {
    week = s;
  },
  () => {},
);
$effect(() => {
  if (!needsChallenges) return;
  loadSample(sk, "redeem", 7)
    .catch(() => {})
    .then(() => loadSample(sk, "challenge", 7))
    .then(
      (s) => {
        challenges = s;
      },
      () => {},
    );
});
const templateHits = $derived(
  Object.fromEntries(
    [...placed.values()].map((t) => {
      const sample = stageOf(t.rule) === "challenge" ? challenges : week;
      const { test, skipped } = compileRule(t.rule);
      return [
        t.id,
        sample && test && !skipped.length
          ? estimate(sample, test).matched
          : undefined,
      ];
    }),
  ),
);
const counts = $derived(reasons && blockCounts(reasons, saved));
const after = $derived(
  week && counts && configDirty
    ? replay(week, saved, form, catalog.signedAgents, counts)
    : null,
);
const BY_FLAGS = new Set(["obvious", "automation"]);
const isObvious = (e) => !!e.flags?.some((f) => OBVIOUS_BOT.has(f));
const catches = $derived.by(() => {
  const quiet = {
    ...saved,
    scripted: "off",
    behavior: "off",
    agents: "off",
    signals: {},
    agentActions: {},
  };
  const own = (patch, layer) => (sample) =>
    replay(sample, saved, { ...quiet, ...patch }, catalog.signedAgents).layers[
      layer
    ];
  return {
    obvious: (sample) => estimate(sample, isObvious).matched,
    automation: (sample) =>
      estimate(sample, (e) => !!botId(e.flags) && !isObvious(e)).matched,
    scripted: own({ scripted: "block" }, "scripted"),
    behavior: own({ behavior: "block" }, "behavior"),
    agents: own({ agents: "all" }, "agents"),
  };
});
const COUNTED = { obvious: [...OBVIOUS_BOT], scripted: BLOCKED_WITH.scripted };
const caught = $derived.by(() => {
  if (!week || !counts) return {};
  return Object.fromEntries(
    DEFAULTS.map(({ id }) => [
      id,
      actionOf(saved, id) === "block" && !BY_FLAGS.has(id)
        ? counts[id]
        : Math.max(
            Math.round(catches[id](week)),
            ...(COUNTED[id] ?? []).map((f) => activity?.flags[f]?.n ?? 0),
          ),
    ]),
  );
});
const caughtWeek = (id) => {
  const blocks = actionOf(saved, id) === "block" && !BY_FLAGS.has(id);
  const parts = week.windows.map((w) => {
    const sample = { ...week, windows: [w] };
    if (!blocks) return catches[id](sample);
    const blocked = w.events
      .filter((e) => e.outcome === "block")
      .map((e) => ({ value: e.reason ?? "", n: w.total / w.events.length }));
    return blockCounts(blocked, saved)[id];
  });
  const sum = parts.reduce((a, b) => a + b, 0);
  return sum ? parts.map((n) => (n / sum) * caught[id]) : null;
};

const diffText = $derived.by(() => {
  if (!configDirty) return "";
  const more = Math.round(after?.more ?? 0);
  const fewer = Math.round(after?.fewer ?? 0);
  const parts = [
    more && `${compact(more)} more blocked last week`,
    fewer && `${compact(fewer)} fewer blocked last week`,
  ].filter(Boolean);
  if (saved.obvious !== "block" && form.obvious === "block")
    parts.push("also stops your own test scripts");
  return parts.join(", ");
});

const FROM_CONFIG = {
  off: "none",
  report: "flag",
  harder: "harder",
  block: "block",
  allow: "allow",
};
const TO_CONFIG = {
  none: "off",
  flag: "report",
  harder: "harder",
  block: "block",
  allow: "allow",
};
const SKIPS = {
  allow: "Lets the visitor through and skips your other detections",
  harder: SECOND_PUZZLE,
};
const FIELDS_OF = {
  behavior: ["behavior", "threshold", "strict", "requireInteraction"],
  agents: ["agents", "signedAgents"],
};
const SECTION_NAMES = {
  "Headless browser detection": ["headless", "Headless browsers"],
  "Privacy tools": ["privacy", "Privacy tools"],
  "Interaction flags": ["interaction", "Clicks and typing"],
};

let historyOpen = $state(false);
let listing = $state(false);
let query = $state("");

const presets = $derived(
  rulebook.unused(REQUEST_TEMPLATES).filter((t) => !t.section),
);
const chosen = {};
async function setTemplate(t, value) {
  chosen[t.id] = value;
  if (value === "none") {
    delete added[t.id];
    return;
  }
  const rule = added[t.id] ?? (await store.fromTemplate(t));
  if (!rule || chosen[t.id] !== value) return;
  added[t.id] = {
    ...rule,
    action: value,
    ...(value === "harder" && { factor: rule.factor ?? 2 }),
  };
}

const templateRow = (t) => ({
  id: `ready:${t.id}`,
  title: t.title,
  hover: t.description,
  conditions: t.rule,
  value: added[t.id]?.action ?? "none",
  was: "none",
  options: optionsFor(stageOf(t.rule)),
  set: (v) => setTemplate(t, v),
  factor: added[t.id]?.action === "harder" ? added[t.id].factor : null,
  about: stageOf(t.rule) === "redeem" ? { harder: SECOND_PUZZLE } : {},
  count: templateHits[t.id],
  estimated: true,
  week: async () => {
    const sample = await loadSample(sk, stageOf(t.rule), 7);
    return estimate(sample, compileRule(t.rule).test).bars.map(
      (b) => b.matched,
    );
  },
  changed: !!added[t.id],
});

const builtInRow = (d) => {
  const held = !!strictUntil && d.id !== "agents";
  return {
    id: d.id,
    title: d.title,
    hover: d.hover,
    pieces: toolTags(d.examples),
    value: FROM_CONFIG[actionOf(view, d.id)],
    was: FROM_CONFIG[actionOf(saved, d.id)],
    options: d.options.map((id) => FROM_CONFIG[id]),
    about: SKIPS,
    factor: HARDER_FACTOR,
    set: (v) => {
      const together =
        d.id === "automation" && form.obvious === form.automation;
      Object.assign(form, withAction(saved, d.id, TO_CONFIG[v]));
      if (together) form.obvious = form.automation;
    },
    disabled: held,
    count: caught[d.id],
    estimated: actionOf(saved, d.id) !== "block",
    week: () => caughtWeek(d.id),
    changed: !strictUntil && changed(...(FIELDS_OF[d.id] ?? [d.id])),
    settings:
      FIELDS_OF[d.id] && !held && actionOf(form, d.id) !== "off" ? d.id : null,
  };
};

const placedRows = (section) =>
  [...placed].flatMap(([key, t]) => {
    if (t.section !== section) return [];
    const own = rulebook.shapes.get(key);
    return own ? own.map(rulebook.ruleRow) : [templateRow(t)];
  });

const signalRow = (group) => {
  const muted = group.requires === "behavior" && form.behavior === "off";
  return ([id, text, strength]) => {
    const parent = DEFAULTS.find(
      (d) =>
        (OBVIOUS_BOT.has(id)
          ? d.id === "obvious"
          : BLOCKED_WITH[d.id]?.includes(id)) &&
        view[d.id] === "block" &&
        !["block", "allow"].includes(form.signals[id]),
    );
    const def = catalog.defaultOff?.includes(id) ? "off" : "report";
    const at = (f) => f.signals[id] ?? def;
    return {
      id: `signal:${id}`,
      title: text,
      note: muted ? "Runs once Robotic movement is on" : "",
      pieces: toolTags(EXAMPLES[id]),
      tag: strength === "strong" ? "Strong" : "",
      value: parent ? "block" : FROM_CONFIG[at(form)],
      was: FROM_CONFIG[at(saved)],
      options: parent
        ? ["allow", "block"]
        : ["allow", "none", "flag", "harder", "block"],
      why: parent && `${parent.title} is set to Block, so this blocks too`,
      about: SKIPS,
      factor: HARDER_FACTOR,
      set: (v) => {
        if (TO_CONFIG[v] === def) delete form.signals[id];
        else form.signals[id] = TO_CONFIG[v];
      },
      count: countOf("flags", id),
      week: () => activity?.flags[id]?.series,
      filter: `flag:${id}`,
      changed: at(form) !== at(saved),
    };
  };
};

const agentRow = ([id, name]) => {
  const def = (f) =>
    f.signedAgents && catalog.signedAgents.includes(id)
      ? "allow"
      : f.agents === "allow"
        ? catalog.signedAgents.includes(id)
          ? "report"
          : "allow"
        : actionOf(f, "agents");
  return {
    id: `agent:${id}`,
    agent: id,
    title: name,
    value: FROM_CONFIG[form.agentActions[id] ?? def(form)],
    was: FROM_CONFIG[saved.agentActions[id] ?? def(saved)],
    options: ["allow", "none", "flag", "harder", "block"],
    about: SKIPS,
    factor: HARDER_FACTOR,
    set: (v) => {
      if (TO_CONFIG[v] === def(form)) delete form.agentActions[id];
      else form.agentActions[id] = TO_CONFIG[v];
    },
    count: countOf("agents", id),
    week: () => activity?.agents[id]?.series,
    filter: `agent:${id}`,
    changed: form.agentActions[id] !== saved.agentActions[id],
  };
};

const ICONS = {
  headless: "terminal",
  privacy: "lock",
  interaction: "pointer",
};

const ruleRows = $derived.by(() => {
  const elsewhere = new Set(
    [...placed.keys()].flatMap((shape) => rulebook.shapes.get(shape) ?? []),
  );
  return rulebook.rowsOf(rulebook.own.filter((r) => !elsewhere.has(r)));
});
const groups = $derived(
  [
    {
      id: "bots",
      label: "Bots",
      icon: "bot",
      rows: DEFAULTS.filter((d) => d.id !== "agents").map(builtInRow),
    },
    {
      id: "rules",
      label: "Your rules",
      icon: "sliders",
      rows: ruleRows,
    },
    {
      id: "agents",
      label: "AI agents",
      icon: "bolt",
      rows: [
        builtInRow(DEFAULTS.find((d) => d.id === "agents")),
        ...placedRows("agents"),
        ...bySeen(catalog.agents.map(agentRow)),
      ],
    },
    ...catalog.signals.map((g) => {
      const [id, label] = SECTION_NAMES[g.label] ?? [g.label, g.label];
      return {
        id,
        label,
        icon: ICONS[id] ?? "flag",
        rows: [...placedRows(id), ...bySeen(g.signals.map(signalRow(g)))],
      };
    }),
  ]
    .slice(0, store.ready || store.failed ? undefined : 1)
    .filter((g) => g.rows.length),
);
const actionName = (value) =>
  value === "none" ? "Do nothing" : (ACTION_LABELS[value] ?? "Mixed");
const items = $derived.by(() => {
  const level = matchingLevel(form);
  const before = matchingLevel(saved);
  const nameOf = (id) => PRESETS.find((p) => p.id === id)?.name ?? "Custom";
  const wholeLevel = level && level !== before;
  const own = new Set(wholeLevel ? DEFAULTS.map((d) => d.id) : []);
  return [
    ...(wholeLevel
      ? [
          {
            key: "level",
            label: "Protection level",
            target: "levelTitle",
            from: nameOf(before),
            to: nameOf(level),
          },
        ]
      : []),
    ...(form.instrumentation !== saved.instrumentation
      ? [
          {
            key: "instrumentation",
            label: "Instrumentation",
            from: "Off",
            to: "On",
          },
        ]
      : []),
    ...(!wholeLevel && form.hashwxDifficulty !== saved.hashwxDifficulty
      ? [
          {
            key: "difficulty",
            label: "Puzzle difficulty",
            target: "levelTitle",
            from: `${phoneTime(saved.hashwxDifficulty)} s`,
            to: `${phoneTime(form.hashwxDifficulty)} s`,
          },
        ]
      : []),
    ...groups.flatMap((g) =>
      g.rows
        .filter((row) => row.changed && !own.has(row.id))
        .map((row) => ({
          key: row.id,
          label: row.title,
          target: `row-${row.id}`,
          folded: `group-${g.id}`,
          from: actionName(row.was),
          to: row.value === row.was ? "Edited" : actionName(row.value),
        })),
    ),
    ...dropped.map((id) => ({
      key: `dropped:${id}`,
      label: store.rules.find((r) => r.id === id)?.name ?? "Rule",
      from: "On",
      to: "Removed",
    })),
  ];
});
const drawn = firstRows(2, () => groups.length);
drawn.restart();
const found = $derived(
  query.trim()
    ? new Map(search(groups, query).map((g) => [g.id, g.rows]))
    : null,
);
const top = $derived(found ? found.keys().next().value : groups[0]?.id);
const groupIds = $derived(groups.map((g) => g.id).join("\n"));
const spy = trackSections({
  ids: () => groupIds.split("\n"),
  path: () => `/keys/${sk}/protection`,
  body: "protectionBody",
  top: false,
});

async function show(id) {
  query = "";
  await tick();
  spy.show(id);
}

const LEVEL_EFFECT = {
  relaxed: "Flags bots",
  balanced: "Blocks obvious bots",
  strict: "Blocks disguised bots too",
};
const SCALE = [
  ...PRESETS.map((p) => [p.name, p.config.hashwxDifficulty]),
  ["Longest", DIFFICULTIES.at(-1)],
].map(([name, d]) => ({
  name,
  step: difficultyStep(d),
  time: `${phoneTime(d)} s`,
}));

const pickLevel = (id) => Object.assign(form, levelForm(id, form));
const stepLevel = (event, i) => {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
    event.key
  ];
  const next = PRESETS[i + by];
  if (!next) return;
  event.preventDefault();
  event.currentTarget.parentElement.children[i + by].focus();
  pickLevel(next.id);
};

const blank = () => ({
  name: "",
  enabled: true,
  match: "all",
  action: "flag",
  conditions: [{ field: "country", op: "eq", value: "" }],
});

const failedSave = (error) => {
  failure = error || "Couldn't save protection settings";
};
$effect(() => {
  JSON.stringify([form, book.moves, added, dropped]);
  failure = "";
});

async function save() {
  if (saving || !dirty) return;
  failure = "";
  saving = true;
  const before = $state.snapshot(saved);
  const moves = rulebook.beforeMoves();
  const known = new Set(store.rules.map((r) => r.id));
  const shapes = new Set(Object.values($state.snapshot(added)).map(shapeOf));
  if (moved) {
    const res = (await rulebook.ready())
      ? await store.put([
          ...$state
            .snapshot(rulebook.rules)
            .filter((r) => !dropped.includes(r.id)),
          ...Object.values($state.snapshot(added)),
        ])
      : { error: "Couldn't load this key's rules, so nothing was saved" };
    if (!res?.success) {
      saving = false;
      failedSave(res?.error);
      return;
    }
    book.moves = {};
    added = {};
    dropped = [];
  }
  if (configDirty) {
    const patch = $state.snapshot(toPatch(form));
    const res = await api("PUT", `/keys/${sk}/config`, patch);
    if (!res?.success) {
      saving = false;
      failedSave(res?.error);
      return;
    }
    if (app.key?.siteKey === sk)
      app.key.config = { ...app.key.config, ...patch };
    saved = fromConfig({ ...(key.config ?? {}), ...patch });
  }
  await tick();
  undo = () => {
    form = before;
    book.moves = moves;
    dropped = store.rules
      .filter((r) => !known.has(r.id) && shapes.has(shapeOf(r)))
      .map((r) => r.id);
  };
  saving = false;
}

function discard() {
  const was = $state.snapshot({ form, moves: book.moves, added, dropped });
  form = $state.snapshot(saved);
  book.moves = {};
  added = {};
  dropped = [];
  return () => {
    ({ form, added, dropped } = was);
    book.moves = was.moves;
  };
}
</script>

<svelte:window
  oncap:protection-changed={(e) => {
    if (e.detail?.siteKey !== sk) return;
    strictUntil = app.key.strictUntil ?? null;
    store.reload();
  }}
/>

{#snippet settings(id)}
  <DefaultSettings {id} bind:form />
{/snippet}

<PageHeader title="Protection">
  {#snippet actions()}
    <Button view size="sm" variant="ghost" onpointerenter={() => warmHistory(sk)} onfocus={() => warmHistory(sk)} onclick={() => (historyOpen = true)}><Icon name="clock" size={15} />History</Button>
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-6 px-4 pt-5 pb-28 md:px-5">
  <Card variant="layered">
    <div class="flex min-h-11 items-center justify-between gap-4 px-4 pb-1 sm:px-5">
      <h2 id="levelTitle" class="font-semibold">Protection level</h2>
      <StrictFor siteKey={sk} bind:until={strictUntil} />
    </div>
    <CardContent class="gap-6 p-4! sm:p-5!">
      <div role="radiogroup" aria-labelledby="levelTitle" class="grid gap-2 sm:grid-cols-3 sm:gap-3 {strictUntil ? 'opacity-50' : ''}">
        {#each PRESETS as p, i (p.id)}
          {@const on = p.id === shownLevel}
          <button
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!!strictUntil || locked()}
            tabindex={on || (!shownLevel && !i) ? 0 : -1}
            class="flex flex-col gap-1 rounded-lg border p-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring {on ? 'border-foreground/70 bg-foreground/[0.06]' : 'border-border bg-card'} {strictUntil ? '' : `cursor-pointer motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:active:scale-[0.98] ${on ? '' : '[@media(hover:hover)]:hover:bg-muted/60'}`}"
            onclick={() => pickLevel(p.id)}
            onkeydown={(e) => stepLevel(e, i)}
          >
            <span class="flex min-h-6 w-full items-center gap-2.5">
              <span class="text-base font-semibold">{p.name}</span>
              <span class="ms-auto flex items-end gap-[3px]" aria-hidden="true">
                {#each PRESETS as bar, j (bar.id)}
                  <span class="w-1 rounded-[1px] {['h-2', 'h-3', 'h-4'][j]} {j > i ? 'bg-foreground/15' : on ? 'bg-foreground' : 'bg-foreground/50'}"></span>
                {/each}
              </span>
            </span>
            <span class="text-[13px] text-muted-foreground">{LEVEL_EFFECT[p.id]}</span>
          </button>
        {/each}
      </div>
      <div class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <h3 class="font-medium">Puzzle difficulty</h3>
          {#if view.protocol === "hashwx"}
            <dl class="flex gap-5 text-[13px]">
              {#each [["laptop", "Laptop", laptopTime], ["phone", "Phone", phoneTime]] as [icon, name, time] (icon)}
                <div class="flex items-center gap-1.5"><dt class="flex items-center gap-1.5 text-muted-foreground"><Icon name={icon} size={15} />{name}</dt><dd class="min-w-8 text-end font-medium tabular-nums">{time(view.hashwxDifficulty)} s</dd></div>
              {/each}
            </dl>
          {:else}
            <span class="flex items-center gap-2">SHA-256 <Button size="sm" onclick={() => navigate({ view: "key", siteKey: sk, tab: "configuration" })}>Change</Button></span>
          {/if}
        </div>
        {#if view.protocol === "hashwx"}
          <div class="relative py-1">
            <Slider
              bind:value={() => difficultyStep(view.hashwxDifficulty), (v) => (form.hashwxDifficulty = DIFFICULTIES[v])}
              min={0}
              max={DIFFICULTIES.length - 1}
              step={1}
              disabled={!!strictUntil || locked()}
              thumbLabel="Puzzle difficulty"
            />
          </div>
          <div class="@container relative mx-2.5 -mt-1.5 h-6 text-xs leading-4 tabular-nums" aria-hidden="true">
            {#each SCALE as { name, step, time } (name)}
              {@const last = step === DIFFICULTIES.length - 1}
              {@const here = step === difficultyStep(view.hashwxDifficulty)}
              <span class="absolute top-0 h-1.5 w-px -translate-x-1/2 bg-foreground/25" style:left="{(step / (DIFFICULTIES.length - 1)) * 100}%"></span>
              <span class="absolute top-2 whitespace-nowrap {last ? '-end-2.5' : '-translate-x-1/2'} {here ? 'text-foreground' : 'text-muted-foreground'}" style:left={last ? undefined : `${(step / (DIFFICULTIES.length - 1)) * 100}%`}><span class="me-1.5 hidden @min-[640px]:inline {here ? 'font-medium' : ''}">{name}</span>{time}</span>
            {/each}
          </div>
        {/if}
      </div>
    </CardContent>
  </Card>

  <section class="flex flex-col gap-4" aria-labelledby="rulesTitle">
    <h2 id="rulesTitle" class="sr-only">Rules</h2>
    <div id="protectionBody" class="flex items-start gap-8 lg:max-xl:gap-5 max-lg:flex-col max-lg:gap-4">
      <SectionNav label="Kinds of rules" class="lg:w-40 xl:w-52 max-md:sticky max-md:top-12 max-md:z-20 max-md:-mx-4 max-md:-my-2 max-md:w-auto! max-md:self-stretch! max-md:bg-background max-md:px-4 max-md:py-2" items={groups.map((g) => ({ ...g, dot: g.rows.some((r) => r.changed) }))} href={spy.href} bind:current={spy.current} onselect={show} />
      <div class="flex w-full min-w-0 flex-1 flex-col gap-4">
        <div class="flex items-center gap-2">
          <InputGroup class="h-9 min-w-0 flex-1">
            <InputGroupAddon><Icon name="search" size={15} /></InputGroupAddon>
            <InputGroupInput bind:value={query} type="search" placeholder="Search rules" aria-label="Search rules" />
          </InputGroup>
          <Menu width="w-52">
            {#snippet trigger(props)}<Button {...props} class="px-2.5" loading={book.preparing}><Icon name="plus" size={14} />New rule<Icon name="down" size={14} class="text-muted-foreground" /></Button>{/snippet}
            <MenuItem icon="edit" onselect={() => (book.editor = { rule: blank(), fresh: true })}>Custom rule</MenuItem>
            <MenuItem icon="list" onselect={() => (listing = true)}>List</MenuItem>
            {#if presets.length}
              <MenuSub icon="rules" label="Presets">
                {#each presets as t (t.id)}<MenuItem onselect={() => rulebook.usePreset(t)}>{t.title}</MenuItem>{/each}
              </MenuSub>
            {/if}
          </Menu>
        </div>
        {#if !form.instrumentation && form.behavior === "off" && !strictUntil}
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-border py-2 ps-4 pe-2 text-sm">
            <p class="flex min-w-0 items-center gap-2.5 text-pretty"><Icon name="alert" size={15} class="shrink-0 text-warning" />Instrumentation is off, so the bot and AI agent checks don't run.</p>
            <Button size="sm" onclick={() => (form.instrumentation = true)}>Turn on</Button>
          </div>
        {/if}
        {#if store.failed}
          <p class="text-sm text-destructive" role="alert">Couldn't load the rules for this key.</p>
        {/if}
        {#each groups as group, i (group.id)}
          <RuleGroup {group} eager={i < 2 || !!found} ready={i < drawn.room} {settings} hits={found && (found.get(group.id) ?? [])} whole={!!found} week={group.id === top} />
        {/each}
        {#if found && !found.size}
          <p class="py-6 text-sm text-muted-foreground">No rules match "{query.trim()}".</p>
        {/if}
      </div>
    </div>
  </section>

  <SaveBar bind:this={saveBar} bind:undo bind:note class={details.id ? "xl:me-[30rem] 2xl:me-[34rem]" : ""} {dirty} {items} detail={diffText} error={failure} {saving} onsave={save} ondiscard={discard} />
</div>

<RuleHistory bind:open={historyOpen} siteKey={sk} lists={store.lists} onrestored={store.reload} />

<ChoiceHint />
<RuleDetails {groups} {settings} activity={store.activity} {countOf} draft={{ dirty, error: failure, saving, save, note, undo: undo && saveBar.restore, discard: () => saveBar.discard() }} />
{#if listing}
  <ListFormDialog kind="ip" onclose={() => (listing = false)} onsaved={(id) => navigate({ view: "key", siteKey: sk, tab: "lists", id })} />
{/if}
{#if book.editor}{#key book.editor}
  <RuleEditor rule={book.editor.rule} editing={!book.editor.fresh} others={rulebook.others()} lists={store.lists} onsave={rulebook.saveRule} onclose={() => (book.editor = null)} />
{/key}{/if}
