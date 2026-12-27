<script>
import {
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { app, go, pageHref } from "../../lib/state.svelte.js";
import SearchBar from "../events/SearchBar.svelte";
import { DIRECTORY_KINDS } from "../keyTabs.js";
import { ask, warm } from "./answers.js";
import { entitiesPath, GROUP_KINDS, groupsPath, pointer } from "./directory.js";

let {
  kind,
  filters,
  query = "",
  range,
  choices = {},
  searching = false,
  onfilter,
  onquery,
} = $props();

const TYPES = [
  [
    ["users", "Users", "user"],
    ["devices", "Devices", "monitor"],
    ["ips", "IPs", "globe"],
  ],
  [
    ["networks", "Networks", "network"],
    ["countries", "Countries", "flag"],
    ["browsers", "Browsers", "window"],
    ["systems", "Operating systems", "laptop"],
  ],
  [
    ["domains", "Email domains", "mail"],
    ["endings", "Email endings", "mail"],
  ],
];
const KINDS = { ...DIRECTORY_KINDS, ...GROUP_KINDS };
const FIELDS = [
  ["country", "Two-letter code, like US"],
  ["city", "City name, like Lisbon"],
  ["asn_org", "Network name, like Hetzner"],
  ["asn", "ASN, like 24940"],
  ["browser", "Chrome, Safari, Firefox"],
  ["os", "Windows, macOS, Android"],
  ["platform", "Desktop, Phone or Tablet"],
  ["flag", "A risk signal id"],
  ["action", "What the user did, like login"],
  ["outcome", "pass, challenge or block"],
  ["rule", "A rule id"],
  ["ip", "203.0.113.7"],
  ["fp", "Pawprint id"],
  ["lang", "Language, like en-US"],
];
const DIMS =
  "country,asn_org,browser,os,platform,flag,action,outcome,rule,ip,lang";
const sk = app.key.siteKey;
const [, name, icon] = TYPES.flat().find(([tab]) => KINDS[tab] === kind);
const offered = [
  ...(choices.is ? [["is", "Risky, new, blocked"]] : []),
  ...(choices.list ? [["list", "A list they are on"]] : []),
  ...(kind === "user" ? [] : [["account", "Name or email"]]),
  ...FIELDS,
];

const shared = $derived(filters.filter((f) => !/^(is|list):/.test(f)));
const suggest = async () => {
  const res = await ask(
    `/keys/${sk}/analytics/top${qs({ range, f: ["type:account", ...shared], keys: "all", dims: DIMS, limit: 40 })}`,
  );
  return res?.error ? null : res;
};
const findUsers = async (search) => {
  const res = await api(
    "GET",
    `/keys/${sk}/entities/user${qs({ range, search, sort: "events", limit: 6 })}`,
  );
  for (const [id, label] of Object.entries(res?.labels ?? {}))
    accountLabels[id] ??= label;
  return res?.rows?.map((r) => ({ value: r.v, n: r.events }));
};

const pathOf = (tab) => `/keys/${sk}/${tab}${qs({ f: shared })}`;
const { rest, leave } = pointer();
$effect(() => leave);
const point = (tab) =>
  rest(() =>
    warm(
      DIRECTORY_KINDS[tab]
        ? entitiesPath(sk, KINDS[tab], { range, f: shared })
        : groupsPath(sk, KINDS[tab], { range, f: shared }),
    ),
  );
const single = (f) => f.match(/^(is|list):/)?.[0];
</script>

{#snippet lead()}
  <Menu align="start" width="w-52">
    {#snippet trigger(props)}
      <button {...props} type="button" class="flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-foreground/6 ps-2 pe-1.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/10" aria-label="Show {name.toLowerCase()}, change type">
        <Icon name={icon} size={14} class="text-muted-foreground" />
        {name}
        <Icon name="down" size={12} class="text-muted-foreground" />
      </button>
    {/snippet}
    {#each TYPES as group, i (i)}
      {#if i}<MenuSeparator />{/if}
      {#each group as [tab, text, glyph] (tab)}
        <MenuItem icon={glyph} href={pageHref(pathOf(tab))} onselect={(e) => { e?.preventDefault?.(); go(pathOf(tab)); }}>
          <span class="flex items-center justify-between gap-2" onpointerenter={() => point(tab)} onpointerleave={leave}>{text}{#if KINDS[tab] === kind}<Icon name="check" size={14} />{/if}</span>
        </MenuItem>
      {/each}
    {/each}
  </Menu>
{/snippet}

<label for="evSearch" class="sr-only">Search {name}</label>
<SearchBar
  {lead}
  {offered}
  {choices}
  {filters}
  {query}
  {suggest}
  {searching}
  storeKey={sk}
  recentAs="data"
  findUsers={kind === "user" ? undefined : findUsers}
  placeholder={filters.length ? "Add a filter" : "Search, or filter with country:US"}
  onclear={() => { onquery(""); onfilter([]); }}
  onadd={(f) => {
    if (filters.includes(f)) return;
    const lead = single(f);
    const bare = f.replace(/^-/, "");
    onfilter([...filters.filter((x) => x.replace(/^-/, "") !== bare && !(lead && x.startsWith(lead))), f]);
  }}
  onremove={(f) => onfilter(filters.filter((x) => x !== f))}
  ontoggle={(f) => onfilter(filters.map((x) => (x === f ? (f.startsWith("-") ? f.slice(1) : `-${f}`) : x)))}
  onreplace={(next, q) => { onquery(q); onfilter(next.filter((f) => choices[f.split(":")[0]] || !single(f))); }}
  {onquery}
/>
