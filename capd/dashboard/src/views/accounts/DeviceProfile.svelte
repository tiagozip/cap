<script>
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  Menu,
  MenuItem,
  MenuSeparator,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { api, qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import ActivityChart from "./ActivityChart.svelte";
import Avatar from "./Avatar.svelte";
import BlockActions from "./BlockActions.svelte";
import BlockStatus from "./BlockStatus.svelte";
import { blockOf, isKeyList, openBlock } from "./blocking.svelte.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import IpRows from "./IpRows.svelte";
import ListMembership from "./ListMembership.svelte";
import LocationMap from "./LocationMap.svelte";
import ProfileEvents from "./ProfileEvents.svelte";
import ProfileSummary from "./ProfileSummary.svelte";
import { drill, RANGES, userName } from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import ScoreStory from "./ScoreStory.svelte";
import Section from "./Section.svelte";

const OUTCOMES = {
  denied: ["Denied", "text-destructive"],
  challenged: ["Asked for a code", "text-warning-ink"],
  failed: ["Failed", "text-destructive"],
  succeeded: ["Logged in", "text-muted-foreground"],
  checked: ["Checked", "text-muted-foreground"],
};

const siteKey = app.key.siteKey;
const fp = app.route.id;
const path = `/keys/${siteKey}/devices/${encodeURIComponent(fp)}`;

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let data = $state(null);
let missing = $state(false);
let failed = $state(null);
let loading = $state(false);
let listing = $state(false);
let userList = $state(null);
let focusEvent = $state(null);
let rules = $state({});
let suggested = $state([]);

const load = async () => {
  loading = true;
  const r = await api("GET", `${path}${qs({ range })}`);
  loading = false;
  if (r?.fp) {
    data = r;
    missing = false;
    failed = null;
  } else if (r?.error === "Device not found") missing = true;
  else failed = r?.error ?? "Couldn't load this device";
};

$effect(() => {
  range;
  load();
});

const title = $derived(pawName(fp));
const rangeFilter = $derived(`range:${range}`);
const rangeLong = $derived(RANGES.find((r) => r.id === range)?.long);
const block = $derived(data ? blockOf(siteKey, data) : null);
const picks = $derived(block ? [] : suggested.filter((x) => x.menu));
const blockTarget = { kind: "device", value: fp };
const startBlock = (action, targets = [blockTarget], name = "this device") =>
  openBlock({
    siteKey,
    action,
    targets,
    name,
    onapplied: load,
  });
const why = (id) =>
  jump(document.getElementById(`why-${id}`) ? `why-${id}` : "deviceWhy");
const jump = (id) =>
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
const facts = $derived(
  data
    ? [
        ["Platform", data.device.platform ?? "Unknown"],
        [
          "Trusted by",
          data.trustedBy.length
            ? `${data.trustedBy.length} ${data.trustedBy.length === 1 ? "user" : "users"}`
            : "Nobody",
        ],
      ]
    : [],
);

const nameOf = (a) => userName(a.label, a.account);

const untrust = async (a, kind) => {
  const what = kind === "browser" ? "this device" : "the network it proved";
  const ok = await confirm({
    title: `Stop trusting ${what} for ${nameOf(a)}?`,
    message: `${kind === "browser" ? title : "That network"} stops skipping Cap's checks for ${nameOf(a)}. The next login from there is checked like any other and may be asked for a code. It doesn't sign anyone out of your site.`,
    confirmText: "Stop trusting",
    danger: true,
  });
  if (!ok) return;
  const items = (kind === "browser" ? a.trust.browsers : a.trust.networks).map(
    (value) => ({ kind, value }),
  );
  const results = await Promise.all(
    items.map((body) =>
      api(
        "DELETE",
        `/keys/${siteKey}/accounts/${encodeURIComponent(a.account)}/trust`,
        body,
      ),
    ),
  );
  const bad = results.find((r) => !r?.success);
  if (bad) return toast(bad?.error || "Couldn't revoke it", "error");
  toast(`Cap no longer trusts ${what} for ${nameOf(a)}`);
  load();
};
let allUsers = $state(false);
</script>

<PageHeader {title} back={{ href: pageHref(`/keys/${siteKey}/devices`), label: "All devices" }}>
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
    <Menu width="w-64">
      {#snippet trigger(props)}
        <Button {...props} size="md" class="pe-3 max-sm:px-2 @max-2xl/header:px-2" aria-label="Actions" disabled={!data}>
          <span class="max-sm:hidden @max-2xl/header:hidden">Actions</span>
          <Icon name="down" size={14} class="text-muted-foreground max-sm:hidden @max-2xl/header:hidden" />
          <Icon name="more" size={16} class="hidden max-sm:block @max-2xl/header:block" />
        </Button>
      {/snippet}
      {#each picks as s (s.menu)}
        <MenuItem icon={s.danger ? "ban" : "shield"} danger={s.danger} hint={s.hint} onselect={s.run}>{s.menu}</MenuItem>
      {/each}
      {#if picks.length}<MenuSeparator />{/if}
      <BlockActions {siteKey} {block} target={blockTarget} name="this device" onchange={load} />
      <MenuSeparator />
      <MenuItem icon="list" onselect={() => (listing = true)}>Add to list</MenuItem>
      <MenuItem icon="events" onselect={() => drill([`fp:${fp}`, rangeFilter])}>Open in Explore</MenuItem>
    </Menu>
  {/snippet}
</PageHeader>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-6">
  {#if missing}
    <Empty art="devices" title="No events from this device">
      Cap hasn't seen it in {rangeLong}.
      {#snippet action()}<Button onclick={() => (range = "90d")}>Show the past 90 days</Button>{/snippet}
    </Empty>
  {:else if failed && !data}
    <Empty art="offline" title="Couldn't load this device">
      {failed}
      {#snippet action()}<Button onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else}
    <header class="flex flex-col gap-3 transition-opacity duration-200 {loading && data ? 'opacity-60' : ''}">
      {#if data}
        <ProfileSummary bind:suggested extra={facts} kind="device" {data} name={title} id={fp} idLabel="Pawprint" icon="monitor" device={data.device} {siteKey} {range} {rangeLong} {block} onblock={startBlock} onjump={why}>
          {#snippet meta()}
            <ListMembership lists={data.lists.filter((l) => !isKeyList(siteKey, l.id))} kind="visitor" value={fp} name={title} bind:adding={listing} onchange={load} />
          {/snippet}
          {#snippet status()}
            <BlockStatus {block} />
          {/snippet}
        </ProfileSummary>


      {:else}
        <div class="h-28 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
      {/if}
    </header>

    {#if data}
      <Section id="deviceEvents" title="Sessions">
        {#snippet aside()}
          <Button size="sm" variant="ghost" class="pe-2" onclick={() => drill([`fp:${fp}`, rangeFilter])}>Open in Explore<Icon name="right" size={13} /></Button>
        {/snippet}
        <ProfileEvents {siteKey} {path} {range} page={data.events} facets={data.facets} explore={[`fp:${fp}`]} sessionBy="account" bind:focus={focusEvent} bind:rules />
      </Section>

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="flex min-w-0 flex-col gap-4 transition-opacity duration-200 {loading ? 'opacity-60' : ''}">
          <Section id="deviceWhy" title="Why these scores">
            <ScoreStory explain={data.explain} scores={data.scores} kind="device" {rules} {rangeLong} onopen={(id) => (focusEvent = id)} />
          </Section>

          <div class="grid gap-4 {data.countries.length > 1 ? 'lg:grid-cols-2' : ''}">
            <Section title="Activity">
              <ActivityChart series={data.activity.series} range={data.activity.range} label="Attempts, failures and codes passed on this device" onpick={(from, to) => drill([`fp:${fp}`, `window:${from}-${to}`])} />
            </Section>

            {#if data.countries.length > 1}
              <Section id="deviceMap" title="Locations" count={data.totals.countries}>
                <LocationMap locations={data.locations} countries={data.countries} onpick={(code) => drill([`fp:${fp}`, `country:${code}`, rangeFilter])} />
              </Section>
            {/if}
          </div>

          <Section id="deviceIps" title="IPs" count={data.totals.ips}>
            <IpRows ips={data.ips} />
          </Section>
        </div>

        <aside class="flex min-w-0 flex-col gap-4" aria-label="Users on this device">
          <Section id="deviceUsers" title="Users on this device" count={data.totals.accounts}>
            <EntityList size={data.accounts.length} more={allUsers ? 0 : data.accounts.length - 12} onmore={() => (allUsers = true)} empty="No account events from this device in {rangeLong}. It has only solved challenges so far.">
              {#each allUsers ? data.accounts : data.accounts.slice(0, 12) as a (a.account)}
                {@const [word, tone] = a.outcome !== "succeeded" && a.succeeded > 0 ? [`${OUTCOMES[a.outcome]?.[0] ?? "Checked"}, then logged in`, a.outcome === "failed" ? "text-muted-foreground" : "text-warning-ink"] : (OUTCOMES[a.outcome] ?? OUTCOMES.checked)}
                {@const lists = a.lists.filter((l) => !isKeyList(siteKey, l.id)).map((l) => l.name).join(", ")}
                <EntityRow href={pageHref(`/keys/${siteKey}/users/${a.account}`)} primary={nameOf(a)} title="{nameOf(a)}, {a.account}" scores={a.scores}>
                  {#snippet lead()}<Avatar text={a.label} account={a.account} src={a.avatar} />{/snippet}
                  {#snippet sub()}<span class={tone}>{word}</span>, {ago(a.last)}{#if a.trusted}, trusted{/if}{#if lists}, on {lists}{/if}{/snippet}
                  {#snippet end()}
                    <Menu width="w-60">
                      {#snippet trigger(props)}
                        <button {...props} type="button" class="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label="Actions for {nameOf(a)}">
                          <Icon name="more" size={14} />
                        </button>
                      {/snippet}
                      <MenuItem icon="list" onselect={() => (userList = a)}>Add user to list</MenuItem>
                      {#if a.trust?.browsers.length}
                        <MenuItem icon="x" onselect={() => untrust(a, "browser")}>Stop trusting this device</MenuItem>
                      {/if}
                      {#if a.trust?.networks.length}
                        <MenuItem icon="x" onselect={() => untrust(a, "network")}>Stop trusting its network</MenuItem>
                      {/if}
                      <MenuItem icon="events" onselect={() => drill(["type:account", `account:${a.account}`, `fp:${fp}`, rangeFilter])}>This user here in Explore</MenuItem>
                    </Menu>
                  {/snippet}
                </EntityRow>
              {/each}
            </EntityList>
          </Section>
        </aside>
      </div>

    {/if}
  {/if}
</div>

{#if userList}
  <AccountListDialog kind="account" value={userList.account} name={nameOf(userList)} onLists={userList.lists} onclose={() => (userList = null)} onadded={load} />
{/if}