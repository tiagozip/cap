<script>
import { untrack } from "svelte";
import {
  Button,
  Empty,
  Icon,
  Menu,
  MenuItem,
  PageHeader,
  RangePicker,
  Table,
} from "../../components/cap/index.js";
import {
  Badge,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { flagUrl } from "../../lib/geo.js";
import { locale, nf } from "../../lib/locale.js";
import { app, go, pageHref, pageQuery, swap } from "../../lib/state.svelte.js";
import OsIcon from "../activity/OsIcon.svelte";
import NetworkLogo from "../events/NetworkLogo.svelte";
import { PEOPLE_KINDS } from "../keyTabs.js";
import PageTabs from "../PageTabs.svelte";
import AccountListDialog from "./AccountListDialog.svelte";
import { ask, recall, warm } from "./answers.js";
import DataSearch from "./DataSearch.svelte";
import { entitiesPath, GROUP_KINDS, groupsPath, pointer } from "./directory.js";
import { BROWSER_LOGOS, LOGOS } from "./logos.js";
import { RANGES } from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import TrendBars from "./TrendBars.svelte";

let { kind } = $props();

const PAGE = 50;
const VIEWS = {
  network: { title: "Network", noun: ["network", "networks"], entry: "asn" },
  country: {
    title: "Country",
    noun: ["country", "countries"],
    entry: "country",
  },
  browser: { title: "Browser", noun: ["browser", "browsers"] },
  os: {
    title: "Operating system",
    noun: ["operating system", "operating systems"],
  },
  domain: {
    title: "Email domain",
    noun: ["email domain", "email domains"],
    entry: "email_domain",
  },
  ending: { title: "Email ending", noun: ["email ending", "email endings"] },
};
const FIELD = {
  network: "asn",
  country: "country",
  browser: "browser",
  os: "os",
};
const COLUMNS = [
  ["users", "Users", "w-18", "Sort by number of users"],
  ["signups", "Signups", "w-20 @max-[479px]:hidden", "Sort by signups"],
  ["logins", "Logins", "w-20 @max-[599px]:hidden"],
  ["blocked", "Blocked", "w-20", "Sort by share of users blocked"],
  ["last", "Last seen", "w-24 @max-[599px]:hidden", "Sort by last seen"],
];
const KINDS = {
  disposable: ["Disposable", "amber"],
  relay: ["Relay", "neutral"],
  free: ["Free", "neutral"],
};
const percent = new Intl.NumberFormat(locale, { style: "percent" });
const sk = app.key.siteKey;
const view = VIEWS[kind];
const field = FIELD[kind];
const tab = Object.keys(GROUP_KINDS).find((t) => GROUP_KINDS[t] === kind);

const params = pageQuery();
let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let filters = $state(params.getAll("f"));
let sort = $state(
  COLUMNS.some(([id, , , hint]) => hint && id === params.get("sort"))
    ? params.get("sort")
    : "users",
);
let search = $state(params.get("q")?.trim() ?? "");
let page = $state(1);
let data = $state.raw(null);
let error = $state(null);
let loading = $state(true);
let adding = $state(null);
let shownPath = null;
let seq = 0;

const pathOf = (at, change) =>
  groupsPath(sk, kind, {
    range,
    sort,
    search,
    f: filters,
    page: at,
    ...change,
  });
const { rest, leave } = pointer();
$effect(() => leave);

const show = (res, path) => {
  shownPath = path;
  data = res;
  error = null;
};

const load = async () => {
  const my = ++seq;
  const path = pathOf(page);
  const kept = recall(path);
  if (kept) show(kept, path);
  loading = true;
  const res = await ask(path);
  if (my !== seq) return;
  loading = false;
  if (!res?.rows) {
    error = res?.error ?? "Check your connection, then try again.";
    if (path !== shownPath) data = null;
    return;
  }
  if (!res.rows.length && page > 1) {
    page = Math.min(page - 1, Math.max(1, Math.ceil(res.total / PAGE)));
    return;
  }
  show(res, path);
};

$effect(() => {
  range;
  filters;
  sort;
  search;
  page;
  untrack(load);
});

$effect(() => {
  const q = new URLSearchParams();
  for (const f of filters) q.append("f", f);
  if (sort !== "users") q.set("sort", sort);
  if (search) q.set("q", search);
  swap(`/keys/${sk}/${tab}${q.size ? `?${q}` : ""}`);
});

const turn = (step) => {
  page += step;
  document.getElementById("main")?.scrollTo({ top: 0 });
};

const long = $derived(RANGES.find((r) => r.id === range)?.long);
const pages = $derived(Math.max(1, Math.ceil((data?.total ?? 0) / PAGE)));
const found = $derived(!!search || filters.length > 0);
const picked = (row) =>
  field
    ? {
        f: [
          ...filters.filter((f) => !f.startsWith(`${field}:`)),
          `${field}:${row.value}`,
        ],
      }
    : { search: kind === "ending" ? row.name : `@${row.name}`, f: filters };
const usersPath = (row) => {
  const { search: q, f } = picked(row);
  return `/keys/${sk}/users${qs({ q, f })}`;
};
const eventsPath = (row) =>
  `/keys/${sk}/events${qs({ f: ["type:account", ...picked(row).f], range })}`;
const pointRow = (row) =>
  rest(() => warm(entitiesPath(sk, "user", { range, ...picked(row) })));
const shareOf = ({ blocked, users }) =>
  blocked && blocked / users < 0.01 ? "<1%" : percent.format(blocked / users);
</script>

<PageHeader title="Data">
  {#snippet nav()}<span class="flex self-stretch max-md:hidden"><PageTabs items={PEOPLE_KINDS} label="Data" /></span>{/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onpeek={(id) => (id && id !== range ? rest(() => warm(pathOf(1, { range: id }))) : leave())} onchange={(r) => { range = r; page = 1; }} />
  {/snippet}
</PageHeader>
<div class="overflow-x-auto border-b border-border px-2 md:hidden"><PageTabs items={PEOPLE_KINDS} label="Data" compact /></div>

{#if adding}
  <AccountListDialog kind={view.entry} value={adding.value ?? adding.name} name={adding.name} onclose={() => (adding = null)} />
{/if}

<div class="@container flex flex-col">
  <div class="relative z-20 flex items-center gap-2 bg-muted px-4 pt-2 pb-1 md:-mt-11 md:px-5 md:pt-13 {data && !data.rows.length ? 'border-b border-border pb-2' : ''}">
    <div class="min-w-0 flex-1">
      <DataSearch {kind} {filters} query={search} {range} searching={loading && !!data} onfilter={(next) => { filters = next; page = 1; }} onquery={(q) => { if (q === search) return; search = q; page = 1; }} />
    </div>
  </div>

  {#if error && !data}
    <div class="px-4 md:px-5">
      <Empty art="offline" title="Couldn't load {view.noun[1]}">
        {error}
        {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
      </Empty>
    </div>
  {:else if data && !data.rows.length}
    <div class="px-4 md:px-5">
      <Empty art={found ? "search" : field ? "location" : "people"} variant={found ? "filtered" : "full"} title={found ? "No results" : `No ${view.noun[1]} in ${long}`}>
        {found ? `No ${view.noun[1]} match in ${long}.` : field ? "They show up once your backend sends logins and signups to siteverify." : "They show up once your backend sends each user's email with their account."}
        {#snippet action()}
          {#if found}
            <Button size="sm" onclick={() => { search = ""; filters = []; page = 1; }}>Clear filters</Button>
          {:else if range !== "all"}
            <Button size="sm" onclick={() => (range = "all")}>Show all time</Button>
          {/if}
        {/snippet}
      </Empty>
    </div>
  {:else}
    <Table flush class="table-fixed text-[13px] [&_[data-slot=table-cell]]:h-11 [&_[data-slot=table-cell]]:px-2.5 [&_[data-slot=table-cell]]:py-0 [&_[data-slot=table-head]]:h-9 [&_[data-slot=table-head]]:px-2.5">
      <TableHeader>
        <TableRow>
          <TableHead class="ps-4! md:ps-5!">{view.title}</TableHead>
          {#each COLUMNS as [id, text, width, hint] (id)}
            <TableHead class="{width} text-end" aria-sort={sort === id ? "descending" : undefined}>
              {#if hint}
                <button type="button" class="inline-flex cursor-pointer items-center gap-1 rounded-sm align-middle outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" title={hint} onpointerenter={() => sort !== id && rest(() => warm(pathOf(1, { sort: id })))} onpointerleave={leave} onclick={() => { sort = id; page = 1; }}>
                  {#if sort === id}<Icon name="down" size={12} />{/if}{text}
                </button>
              {:else}{text}{/if}
            </TableHead>
          {/each}
          {#if field}<TableHead class="w-44 @max-[899px]:hidden">Users over time</TableHead>{/if}
          <TableHead class="w-13 pe-4! md:pe-5!"><span class="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody aria-busy={loading}>
        {#each data?.rows ?? [] as row (row.value ?? row.name)}
          <TableRow class="cursor-pointer [@media(hover:hover)]:hover:bg-nav-hover" onpointerenter={() => pointRow(row)} onpointerleave={leave} onclick={(e) => { if (!e.target.closest("a, button, [role=menu]")) go(usersPath(row)); }}>
            <TableCell class="max-w-0 ps-4! md:ps-5!">
              <span class="flex min-w-0 items-center gap-2">
                {#if kind === "country"}
                  {#if flagUrl(row.value)}<img src={flagUrl(row.value)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
                {:else if kind === "network"}<NetworkLogo asn={row.value} />
                {:else if kind === "os"}<OsIcon name={row.value} />
                {:else if kind === "browser"}
                  {@const logo = LOGOS[BROWSER_LOGOS[row.value]]}
                  {#if logo}<svg class="shrink-0 text-muted-foreground" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={logo} /></svg>{:else}<Icon name="globe" size={15} class="text-muted-foreground" />{/if}
                {/if}
                <a href={pageHref(usersPath(row))} title={row.name} class="truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline">{row.name}</a>
                {#if kind === "network"}<span class="shrink-0 text-xs text-muted-foreground tabular-nums @max-[599px]:hidden">AS{row.value}</span>{/if}
                {#if row.kind}<Badge variant={KINDS[row.kind][1]} size="sm">{KINDS[row.kind][0]}</Badge>{/if}
              </span>
            </TableCell>
            <TableCell class="text-end">{nf.format(row.users)}</TableCell>
            <TableCell class="text-end @max-[479px]:hidden {row.signups ? '' : 'text-faint-foreground'}">{nf.format(row.signups)}</TableCell>
            <TableCell class="text-end @max-[599px]:hidden {row.logins ? '' : 'text-faint-foreground'}">{nf.format(row.logins)}</TableCell>
            <TableCell class="text-end {row.blocked ? '' : 'text-faint-foreground'}" title="{nf.format(row.blocked)} of {nf.format(row.users)} users">{shareOf(row)}</TableCell>
            <TableCell class="text-end text-muted-foreground @max-[599px]:hidden" title={new Date(row.last).toLocaleString(locale)}>{ago(row.last)}</TableCell>
            {#if field}<TableCell class="@max-[899px]:hidden"><TrendBars series={row.trend} tone="var(--foreground)" class="h-6 opacity-35" /></TableCell>{/if}
            <TableCell class="pe-4! text-end md:pe-5!">
              <Menu width="w-44">
                {#snippet trigger(props)}
                  <Button variant="ghost" size="sm" icon aria-label="Actions for {row.name}" {...props}><Icon name="more" size={16} /></Button>
                {/snippet}
                <MenuItem icon="user" onselect={() => go(usersPath(row))}>Show users</MenuItem>
                {#if field}<MenuItem icon="activity" onselect={() => go(eventsPath(row))}>Show events</MenuItem>{/if}
                {#if view.entry}<MenuItem icon="list" onselect={() => (adding = row)}>Add to list</MenuItem>{/if}
              </Menu>
            </TableCell>
          </TableRow>
        {/each}
      </TableBody>
    </Table>

    {#if data}
      <div class="flex items-center gap-3 border-t border-border px-4 py-2 text-[13px] md:px-5">
        <span role="status" class="me-auto text-muted-foreground tabular-nums">{nf.format((data.page - 1) * PAGE + 1)} to {nf.format((data.page - 1) * PAGE + data.rows.length)} of {nf.format(data.total)} {view.noun[data.total === 1 ? 0 : 1]}{data.truncated ? `, from the latest ${nf.format(data.accounts)} users` : ""}</span>
        {#if pages > 1}
          <Pagination class="mx-0 w-auto">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious disabled={page <= 1} onpointerenter={() => page > 1 && warm(pathOf(page - 1))} onclick={() => turn(-1)} />
              </PaginationItem>
              <PaginationItem>
                <PaginationNext disabled={page >= pages} onpointerenter={() => page < pages && warm(pathOf(page + 1))} onclick={() => turn(1)} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        {/if}
      </div>
    {/if}
  {/if}
</div>
