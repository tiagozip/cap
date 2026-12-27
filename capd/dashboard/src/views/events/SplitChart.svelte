<script>
import { untrack } from "svelte";
import { LoadError } from "../../components/cap/index.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { OUTCOMES, ruleNames } from "../../lib/catalog.svelte.js";
import { ask, recall } from "../explore/answers.js";
import ExploreChart from "../explore/ExploreChart.svelte";
import ExploreTop from "../explore/ExploreTop.svelte";
import { valueLabel } from "../explore/fields.js";
import { splitRequest } from "./grouped.js";

let {
  siteKey,
  tree,
  range,
  field,
  limit = 5,
  style,
  beat = 0,
  onpick,
  onfilter,
} = $props();

const STACK = ["pass", "flagged", "block", "fail", "limit", "challenge"];

let data = $state.raw(null);
let failed = $state(false);
let seq = 0;

async function load() {
  const my = ++seq;
  const path = `/keys/${siteKey}/explore`;
  const split = field;
  const body = splitRequest({ field, tree, range, limit, style });
  const show = (res) => {
    failed = false;
    data = { series: res.series, chart: res.chart, split };
    if (split === "account")
      wantLabels(
        siteKey,
        res.series?.keys ?? res.chart.rows.map((r) => r.value),
      );
  };
  const known = recall("POST", path, body);
  if (known) show(known);
  const res = await ask("POST", path, body);
  if (my !== seq || (res && res === known)) return;
  if (!res || res.error) failed = true;
  else show(res);
}

$effect(() => {
  JSON.stringify([tree, range, field, limit]);
  style === "top";
  beat;
  untrack(load);
});

const label = (k) =>
  k === "__other"
    ? "Everything else"
    : data.split === "signal" || data.split === "flag"
      ? valueLabel("flag", k)
      : valueLabel(data.split, k, { ...ruleNames.names, ...accountLabels });
</script>

<div class="min-h-38">
  {#if failed}
    <LoadError class="py-0" message="Couldn't load the chart." onretry={load} />
  {:else if data?.series}
    <ExploreChart
      height={128}
      points={data.series.points}
      keys={data.split === "outcome" ? data.series.keys.toSorted((a, b) => STACK.indexOf(a) - STACK.indexOf(b)) : data.series.keys}
      bucket={data.series.bucket}
      mode={style === "line" ? "line" : "bar"}
      labelOf={label}
      colorOf={(k) => (data.split === "outcome" ? OUTCOMES[k]?.color : null)}
      {onpick}
    />
  {:else if data?.chart}
    <ExploreTop field={data.chart.field} rows={data.chart.rows} other={data.chart.other} onpick={onfilter} />
  {/if}
</div>
