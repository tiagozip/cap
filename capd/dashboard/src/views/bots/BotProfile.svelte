<script>
import { laneOrder } from "../../../../src/policy/rule-order.js";
import { Button } from "../../components/cap/index.js";
import { toast } from "../../components/ui/toast.svelte.js";
import { api } from "../../lib/api.js";
import { loadCatalog, setRuleNames } from "../../lib/catalog.svelte.js";
import { nf } from "../../lib/locale.js";
import { keyHref } from "../../lib/state.svelte.js";
import Blocked from "./Blocked.svelte";
import BlockIps from "./BlockIps.svelte";
import BotSources from "./BotSources.svelte";
import { getsThrough, isStopped, tells } from "./bots.js";
import DayChart from "./DayChart.svelte";
import Disguise from "./Disguise.svelte";
import { scopeOf, sourcesPath, warm } from "./sources.js";

let {
  bot,
  history,
  span,
  siteKey,
  window,
  range,
  custom,
  long,
  ondisguise,
  onblock,
  onrules,
} = $props();

const SETTINGS = { obvious: "Obvious bots", automation: "Disguised bots" };

let editor = $state.raw(null);
let opening = $state(false);
let blockingIps = $state(false);

const warmIps = () =>
  warm(
    sourcesPath(
      `/keys/${siteKey}/bots/${bot.id}`,
      scopeOf({ by: "ip", range, custom }),
    ),
  );

const FRESH = 30_000;
let trip = null;
const fetchEditor = () => {
  if (trip && Date.now() - trip.at < FRESH) return trip.parts;
  const parts = Promise.all([
    import("../rules/RuleEditor.svelte").catch(() => null),
    api("GET", `/keys/${siteKey}/rules`),
    api("GET", `/lists?project=${siteKey}`),
    loadCatalog(),
  ]);
  trip = { at: Date.now(), parts };
  return parts;
};

const openEditor = async () => {
  if (opening) return;
  opening = true;
  const target = bot;
  const [RuleEditor, rules, lists] = await fetchEditor();
  trip = null;
  opening = false;
  if (!RuleEditor || !Array.isArray(rules))
    return toast.error("Couldn't open the rule editor, try again");
  const all = rules.map(({ stage, ...rule }) => rule);
  const index = all.findIndex((r) => r.id === target.block?.id);
  if (index < 0) return onrules?.(false);
  editor = {
    View: RuleEditor.default,
    rules: all,
    index,
    rule: all[index],
    lists: Array.isArray(lists) ? lists : [],
  };
};

const saveRule = async (rule) => {
  const { rules, index } = editor;
  const next = laneOrder(rules.map((r, i) => (i === index ? rule : r)));
  const res = await api("PUT", `/keys/${siteKey}/rules`, {
    rules: next,
    base: rules,
  });
  if (res?.success) {
    toast("Rule saved");
    setRuleNames(siteKey, res.rules ?? next);
    onrules?.(false);
  }
  return res;
};
</script>

<div class="flex flex-1 flex-col gap-7">
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      {#if bot.block}
        <Blocked block={bot.block} />
        <Button needs="rules" size="sm" aria-busy={opening} onpointerenter={fetchEditor} onfocus={fetchEditor} onclick={openEditor}>Edit rule</Button>
      {:else}
        <p class="text-[15px] leading-6 tabular-nums">
          <a href={keyHref("events", [`bot:${bot.id}`, window])} class="rounded-sm underline decoration-foreground/25 underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground"><span class="font-semibold">{nf.format(bot.n)}</span> {bot.n === 1 ? "attempt" : "attempts"}</a>{#if bot.passed}, <span class="font-semibold {isStopped(bot) ? '' : 'text-destructive'}">{bot.passed < bot.n ? nf.format(bot.passed) : bot.n === 1 ? "" : "all"} let in</span>{:else}, {bot.n === 1 ? "not" : "none"} let in{/if}
        </p>
        {#if bot.setting}<a href={keyHref("protection")} class="rounded-sm text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline">Blocked by {SETTINGS[bot.setting] ?? "one of your checks"}</a>{/if}
        <div class="ms-auto flex gap-2">
          <Button needs="rules" size="sm" aria-haspopup="dialog" onpointerenter={warmIps} onfocus={warmIps} onclick={() => (blockingIps = true)}>Block its IPs</Button>
          {#if getsThrough(bot)}
            <Button needs="rules" size="sm" variant="primary" aria-haspopup="dialog" onclick={onblock}>Block this cluster</Button>
          {/if}
        </div>
      {/if}
    </div>
    {#if bot.block?.unless}<p class="text-sm text-muted-foreground">The rule <span class="font-medium text-foreground">{bot.block.unless}</span> allows some of its attempts.</p>{/if}
    <DayChart history={bot.history} passed={bot.passedHistory} blocked={bot.blockedHistory} from={history.from} first={bot.first} since={bot.block?.since} range={span} />
  </div>

  {#if bot.block?.disguise}
    <Disguise disguise={bot.block.disguise} since={bot.block.since} onopen={ondisguise} />
  {/if}

  <section class="flex flex-col gap-2">
    <h3 class="text-sm font-semibold">Signals</h3>
    <ul class="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
      {#each tells(bot.marks) as sign (sign)}<li>{sign}</li>{/each}
    </ul>
  </section>

  <BotSources {bot} {siteKey} {range} {custom} {window} />
</div>

{#if blockingIps}
  <BlockIps {bot} {siteKey} {range} {custom} {long} onclose={() => (blockingIps = false)} />
{/if}

{#if editor}
  <editor.View rule={editor.rule} editing others={editor.rules} lists={editor.lists} onsave={saveRule} onclose={() => (editor = null)} />
{/if}
