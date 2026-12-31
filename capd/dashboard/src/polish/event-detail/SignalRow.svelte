<script module>
import { api, qs } from "../../lib/api.js";
import { loadRuleCode } from "../../views/protection/details/details.svelte.js";

const PATIENCE = 400;
const HOLD = 60_000;
const asked = new Map();

const loadChecks = (siteKey) => {
  const held = asked.get(siteKey);
  if (held && Date.now() - held.at < HOLD) return held.found;
  const found = api(
    "GET",
    `/keys/${siteKey}/analytics/checks${qs({ range: "7d" })}`,
  );
  asked.set(siteKey, { at: Date.now(), found });
  return found;
};
const ACTIONS = {
  allow: "Allow",
  off: "Do nothing",
  report: "Flag",
  harder: "Harder puzzle",
  block: "Block",
};
const AGENT_DEFAULTS = {
  allow: "allow",
  ignore: "off",
  off: "report",
  harder: "harder",
};
</script>

<script>
import {
  BLOCKED_WITH,
  OBVIOUS_BOT,
} from "../../../../src/policy/signals.js";
import { splitActions } from "../../../../src/policy/split-signals.js";
import { Button, CopyButton, Icon } from "../../components/cap/index.js";
import { catalog } from "../../lib/catalog.svelte.js";
import { compact } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { EMAIL_SIGNALS } from "../../views/config/form.js";
import { EXAMPLES } from "../../views/protection/defaults.js";
import CodeParts from "../../views/protection/details/CodeParts.svelte";
import ToolBadge from "../../views/protection/ToolBadge.svelte";
import WeekChart from "../../views/protection/details/WeekChart.svelte";
import { ruleDraft } from "../../views/rules/draft.svelte.js";
import Unfold from "../settings-c/Unfold.svelte";

let { id, siteKey, title, sub = "", strong = false, mark, onfilter } = $props();

const panel = $props.id();
let open = $state(false);
let code = $state.raw(null);
let checks = $state.raw(null);

const [kind, rest] = $derived.by(() => {
  const at = id.indexOf(":");
  return at < 0 ? ["flag", id] : [id.slice(0, at), id.slice(at + 1)];
});
const ref = $derived(kind === "rule" ? rest : id);
const account = $derived(
  kind === "signal" ? rest : kind === "email" ? EMAIL_SIGNALS[rest] : null,
);
const known = $derived(
  kind === "flag" &&
    catalog.signals.some((g) => g.signals.some(([name]) => name === id)),
);
const place = $derived(
  known
    ? ["protection", `signal:${id}`]
    : kind === "agent"
      ? ["protection", id]
      : kind === "signal"
        ? ["account-settings", `check:${rest}`]
        : kind === "email"
          ? ["account-settings", id]
          : null,
);
const about = $derived(
  (kind === "agent"
    ? code?.about.agents[rest]
    : account
      ? code?.about.account[account]
      : code?.about.signals[id]) ?? [],
);
const parts = $derived(
  (
    (kind === "agent"
      ? code?.agents[rest]
      : account
        ? code?.account[account]
        : code?.signals[id]) ?? []
  ).map((name) => code.snippets[name]),
);
const week = $derived(
  kind === "agent" ? checks?.agents?.[rest] : checks?.flags?.[id],
);
const setting = $derived.by(() => {
  const c = app.key?.siteKey === siteKey && app.key.config;
  if (!c || (!known && kind !== "agent")) return null;
  if (kind === "agent") {
    const signed = catalog.signedAgents.includes(rest);
    const all = AGENT_DEFAULTS[c.blockAgents ?? "off"] ?? "block";
    const usual =
      signed && c.allowVerifiedAgents
        ? "allow"
        : all === "allow" && signed
          ? "report"
          : all;
    return ACTIONS[c.agentActions?.[rest] ?? usual];
  }
  const own = splitActions(c.signalActions)[id];
  if (own === "block" || own === "allow") return ACTIONS[own];
  const strict = app.key.strictUntil > Date.now();
  const blocks = {
    automation: strict || c.blockAutomatedBrowsers,
    scripted: strict || c.blockAutomatedInteractions,
    behavior: strict || c.behavior === "block",
  };
  const obvious =
    strict ||
    (c.obviousBots ? c.obviousBots === "block" : c.blockAutomatedBrowsers);
  const held = OBVIOUS_BOT.has(id)
    ? obvious
    : Object.keys(blocks).some(
        (name) => blocks[name] && BLOCKED_WITH[name]?.includes(id),
      );
  if (held) return ACTIONS.block;
  return ACTIONS[own ?? (catalog.defaultOff?.includes(id) ? "off" : "report")];
});
const facts = $derived(
  [
    setting && ["Action", setting],
    week?.n != null && ["Matches in 7 days", compact(week.n), nf.format(week.n)],
  ].filter(Boolean),
);

const fetchAll = () =>
  Promise.all([
    loadRuleCode().then(
      (found) => {
        code = found;
      },
      () => {},
    ),
    loadChecks(siteKey).then((found) => {
      if (found?.flags) checks = found;
    }),
  ]);
const toggle = async () => {
  if (!open && !(code && checks))
    await Promise.race([
      fetchAll(),
      new Promise((done) => setTimeout(done, PATIENCE)),
    ]);
  open = !open;
};
</script>

<li>
  <button type="button" class="trail grid min-h-10 w-full cursor-pointer grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-[calc(var(--radius)-4px)] px-2 py-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/6" aria-expanded={open} aria-controls={panel} onpointerenter={fetchAll} onfocus={fetchAll} onclick={toggle}>
    <span class="flex justify-center">{@render mark()}</span>
    <span class="min-w-0">
      <span class="block text-pretty {strong ? 'font-medium' : ''}">{title}</span>
      {#if sub}<span class="block break-words text-muted-foreground">{sub}</span>{/if}
    </span>
    <Icon name="down" size={14} class="text-muted-foreground transition-[rotate] duration-150 motion-reduce:transition-none {open ? 'rotate-180' : ''}" />
  </button>
  <Unfold {open} id={panel}>
    <div class="flex min-w-0 flex-col gap-3 ps-12 pe-2 pt-1 pb-4">
      {#each about as paragraph (paragraph)}<p class="text-pretty">{paragraph}</p>{/each}
      {#if EXAMPLES[id]}
        <div class="flex flex-wrap gap-1.5">{#each EXAMPLES[id] as name (name)}<ToolBadge {name} />{/each}</div>
      {/if}
      <dl class="grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
        {#each facts as [name, value, full] (name)}<dt class="text-muted-foreground">{name}</dt><dd class="tabular-nums" title={full}>{value}</dd>{/each}
        <dt class="text-muted-foreground">ID</dt><dd class="flex min-w-0 items-center gap-1.5"><span class="min-w-0 truncate" title={ref}>{ref}</span><CopyButton text={ref} label="Copy ID" size="icon-xs" class="-my-0.5 text-muted-foreground" /></dd>
      </dl>
      {#if week?.n > 1}<WeekChart row={{ title, week: () => week.series }} height={84} />{/if}
      <CodeParts {parts} />
      <div class="flex flex-wrap gap-2">
        <Button size="sm" onclick={() => onfilter(kind === "agent" ? id : `flag:${id}`)}>Show events</Button>
        <Button size="sm" onclick={() => onfilter(`-${kind === "agent" ? id : `flag:${id}`}`)}>Hide events</Button>
        {#if kind === "rule"}
          <Button size="sm" href={pageHref(`/keys/${siteKey}/protection`)} onclick={() => (ruleDraft.edit = rest)}>Open rule</Button>
        {:else if place}
          <Button size="sm" href={pageHref(`/keys/${siteKey}/${place[0]}?rule=${encodeURIComponent(place[1])}`)}>Show in Protection</Button>
        {/if}
      </div>
    </div>
  </Unfold>
</li>
