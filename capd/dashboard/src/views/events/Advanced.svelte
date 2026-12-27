<script>
import { untrack } from "svelte";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { qs } from "../../lib/api.js";
import { ruleNames } from "../../lib/catalog.svelte.js";
import { ask, recall } from "../explore/answers.js";
import FilterBar from "../explore/FilterBar.svelte";
import { emptyRoot, fromTree, toTree, uid } from "../explore/fields.js";
import { accountsOn } from "../keyTabs.js";

let { siteKey, tree, scope, start = false, onchange, onclose } = $props();

const HIDDEN = new Set(["site_key", "bot"]);
const PEOPLE = new Set([
  "account",
  "action",
  "signal",
  "risk_ato",
  "risk_abuse",
]);
const TOP = new Set([
  "country",
  "city",
  "asn",
  "asn_org",
  "ip",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "reason",
  "verdict",
  "agent",
  "rule",
  "fp",
  "flag",
  "action",
]);

const boxed = (root) =>
  root.join === "or"
    ? { ...emptyRoot(), items: root.items.length ? [root] : [] }
    : root;

let root = $state(untrack(() => boxed(fromTree(tree))));
let sent = untrack(() => JSON.stringify(tree));
const schema = untrack(() => `/keys/${siteKey}/explore/schema`);
const usable = (res) => {
  const people = accountsOn(siteKey);
  return (res?.fields ?? []).filter(
    (f) => !HIDDEN.has(f.id) && (people || !PEOPLE.has(f.id)),
  );
};
let fields = $state.raw(usable(recall("GET", schema)));

ask("GET", schema).then((res) => {
  if (res && !res.error) fields = usable(res);
});

$effect(() => {
  const next = JSON.stringify(tree);
  untrack(() => {
    if (next === sent) return;
    sent = next;
    root = boxed(fromTree(tree));
  });
});

const changed = () => {
  if (root.join === "or")
    root =
      root.items.length > 1
        ? boxed({ ...root, id: uid() })
        : { ...root, join: "and" };
  const next = toTree(root);
  const kept = onchange(next);
  sent = JSON.stringify(kept);
  if (sent !== JSON.stringify(next)) root = boxed(fromTree(kept));
};

const suggest = async (field, q = "") => {
  if (field === "account") {
    const res = await ask(
      "GET",
      `/keys/${siteKey}/entities/user${qs({ ...scope, keys: undefined, search: q || undefined, sort: "events", limit: 30 })}`,
    );
    const rows = res?.error ? [] : (res?.rows ?? []);
    for (const [id, name] of Object.entries(res?.labels ?? {}))
      accountLabels[id] ??= name;
    wantLabels(
      siteKey,
      rows.map((r) => r.v),
    );
    return rows.map((r) => ({ value: r.v, n: r.events }));
  }
  const dim = field === "signal" ? "flag" : field;
  if (!TOP.has(dim)) return [];
  const res = await ask(
    "GET",
    `/keys/${siteKey}/analytics/top${qs({ ...scope, dims: dim, limit: 40 })}`,
  );
  const rows = res?.error ? [] : (res?.[dim] ?? []);
  if (field === "signal")
    return rows
      .filter((r) => String(r.value).startsWith("signal:"))
      .map((r) => ({ value: String(r.value).slice(7), n: r.n }));
  if (field === "city")
    return rows.map(({ label, ...r }) => ({ ...r, note: label }));
  if (field === "rule")
    return rows.map((r) => ({ ...r, label: ruleNames.names[r.value] }));
  return rows;
};
</script>

<FilterBar bind:root {fields} {suggest} rules={ruleNames.names} {start} onchange={changed} {onclose} />
