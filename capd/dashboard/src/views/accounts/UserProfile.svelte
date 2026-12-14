<script>
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  Menu,
  MenuItem,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { accountPeople } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { app, navigate, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import AccountToolbar from "./AccountToolbar.svelte";
import ActivityChart from "./ActivityChart.svelte";
import { blockOf, isKeyList, openBlock } from "./blocking.svelte.js";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import IpRows from "./IpRows.svelte";
import ListMembership from "./ListMembership.svelte";
import LocationMap from "./LocationMap.svelte";
import { factorLabel } from "./labels.js";
import ProfileEvents from "./ProfileEvents.svelte";
import ProfileSummary from "./ProfileSummary.svelte";
import {
  deviceName,
  downloadJson,
  drill,
  fullDate,
  RANGES,
  userName,
} from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import ScoreStory from "./ScoreStory.svelte";
import Section from "./Section.svelte";

const siteKey = app.key.siteKey;
const account = app.route.id;
const path = `/keys/${siteKey}/users/${encodeURIComponent(account)}`;
const TRAIT_KEY = `cap_profile_traits_${siteKey}`;
const DEFAULT_TRAITS = [
  "countries",
  "emailDomain",
  "registeredAt",
  "mfa",
  "emailVerified",
];

const yesNo = (v) => (v == null ? "Unknown" : v ? "Yes" : "No");
const TRAITS = {
  countries: [
    "Countries",
    (p) =>
      p.countries.length
        ? p.countries
            .slice(0, 3)
            .map((c) => countryName(c.v) || c.v)
            .join(", ") +
          (p.countries.length > 3 ? ` and ${p.countries.length - 3} more` : "")
        : "None seen",
  ],
  emailDomain: ["Email domain", (p) => p.traits.emailDomain ?? "Not synced"],
  name: ["Name", (p) => p.traits.name ?? "Not synced"],
  registeredAt: [
    "Registered",
    (p) =>
      p.traits.registeredAt ? fullDate(p.traits.registeredAt) : "Not synced",
  ],
  firstSeen: ["First seen", (p) => fullDate(p.traits.firstSeen)],
  lastLogin: [
    "Last login",
    (p) => (p.traits.lastLogin ? ago(p.traits.lastLogin) : "Never seen"),
  ],
  lastActive: [
    "Last active",
    (p) => (p.traits.lastActive ? ago(p.traits.lastActive) : "Not synced"),
  ],
  mfa: ["Two-factor", (p) => yesNo(p.traits.mfa)],
  factors: [
    "Factors",
    (p) =>
      p.traits.factors.length
        ? p.traits.factors.map(factorLabel).join(", ")
        : "None synced",
  ],
  emailVerified: ["Email verified", (p) => yesNo(p.traits.emailVerified)],
  aliases: [
    "Emails and usernames",
    (p) => (p.traits.aliases ? `${p.traits.aliases} synced` : "Not synced"),
  ],
  events: ["Events", (p) => compact(p.totals.events)],
};

const readTraits = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(TRAIT_KEY) ?? "null");
    if (Array.isArray(saved))
      return saved.filter((t) => TRAITS[t] || t.startsWith("custom:"));
  } catch {}
  return DEFAULT_TRAITS;
};

const traitOf = (t) => {
  if (TRAITS[t]) return TRAITS[t];
  const key = t.slice(7);
  return [
    key.replaceAll(/[_.-]/g, " ").replace(/^./, (c) => c.toUpperCase()),
    (p) => {
      const v = p.traits.custom?.[key];
      return v == null
        ? "Not synced"
        : typeof v === "boolean"
          ? yesNo(v)
          : String(v);
    },
  ];
};

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let profile = $state(null);
let missing = $state(false);
let failed = $state(null);
let loading = $state(false);
let traits = $state(readTraits());
let listing = $state(false);
let deviceList = $state(null);
let focusEvent = $state(null);
let rules = $state({});
let suggested = $state([]);

const saveTraits = (next) => {
  traits = next;
  try {
    localStorage.setItem(TRAIT_KEY, JSON.stringify(next));
  } catch {}
};

const load = async () => {
  loading = true;
  const r = await api("GET", `${path}${qs({ range })}`);
  loading = false;
  if (r?.account) {
    profile = r;
    missing = false;
    failed = null;
  } else if (r?.error === "Account not found") missing = true;
  else failed = r?.error ?? "Couldn't load this account";
};

$effect(() => {
  range;
  load();
});

let cluster = $state(null);
$effect(() => {
  const asked = range;
  api(
    "GET",
    `/keys/${siteKey}/clusters/${encodeURIComponent(account)}${qs({ range: asked })}`,
  ).then((r) => {
    if (asked === range) cluster = r?.id ? r : null;
  });
});

const title = $derived(
  profile || accountPeople[account.slice(0, 16)]
    ? userName(profile?.label, account, profile?.name)
    : "User",
);
const why = (id) =>
  jump(document.getElementById(`why-${id}`) ? `why-${id}` : "userWhy");
const jump = (id) =>
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
const spare = $derived(
  [
    ...Object.keys(TRAITS),
    ...Object.keys(profile?.traits.custom ?? {}).map((k) => `custom:${k}`),
  ].filter((t) => !traits.includes(t)),
);
const trustCount = $derived(
  (profile?.trust.networks.length ?? 0) + (profile?.trust.browsers.length ?? 0),
);
const rangeFilter = $derived(`range:${range}`);
const rangeLong = $derived(RANGES.find((r) => r.id === range)?.long);
const exploreFilters = ["type:account", `account:${account}`];
const block = $derived(profile ? blockOf(siteKey, profile) : null);
const picks = $derived(block ? [] : suggested.filter((x) => x.menu));
const blockTarget = { kind: "user", value: account };
const startBlock = (action, targets = [blockTarget], name = title) =>
  openBlock({
    siteKey,
    action,
    targets,
    name,
    onapplied: load,
  });

let busy = $state(false);
const decide = async (decision) => {
  busy = true;
  const r = await api(
    "POST",
    `/keys/${siteKey}/review/${encodeURIComponent(account)}`,
    {
      decision,
    },
  );
  busy = false;
  if (!r?.success) return toast(r?.error || "Couldn't mark it", "error");
  toast(
    decision === "allow"
      ? `${title} skips every account rule until you undo it`
      : `Marked ${title} suspicious, so their next login asks for a code`,
  );
  load();
};
const markSafe = () => decide("allow");
const undo = async () => {
  busy = true;
  const r = await api(
    "POST",
    `/keys/${siteKey}/review/${encodeURIComponent(account)}/undo`,
  );
  busy = false;
  if (!r?.success)
    return toast(r?.error || "Couldn't remove the mark", "error");
  toast("Removed the mark");
  load();
};

const removeFromList = async (l, kind, value, name) => {
  const ok = await confirm({
    title: `Remove from ${l.name}?`,
    message: `Rules that use ${l.name} stop matching ${name}.`,
    confirmText: "Remove from list",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", `/lists/${l.id}/items`, {
    items: [{ kind, value }],
  });
  if (!r?.success) return toast(r?.error || "Couldn't remove it", "error");
  toast(`Removed from ${l.name}`);
  load();
};

const revoke = async (body, done) => {
  const r = await api(
    "DELETE",
    `/keys/${siteKey}/accounts/${encodeURIComponent(account)}/trust`,
    body,
  );
  if (!r?.success) return toast(r?.error || "Couldn't revoke it", "error");
  toast(done);
  load();
};

const revokeAll = async () => {
  const ok = await confirm({
    title: "Stop trusting every network and browser?",
    message: `Cap forgets every network and browser it trusts for ${title}, so their next logins may be asked for a code. It doesn't sign anyone out of your site.`,
    confirmText: "Revoke all trust",
    danger: true,
  });
  if (ok)
    revoke(
      { kind: "all" },
      "Cap no longer trusts any network or browser for this account",
    );
};

const revokeOne = async (kind, item, label) => {
  const ok = await confirm({
    title: `Stop trusting this ${kind}?`,
    message: `${label} stops skipping Cap's checks for ${title}. The next login from there is checked like any other and may be asked for a code.`,
    confirmText: `Revoke ${kind}`,
    danger: true,
  });
  if (ok) revoke({ kind, value: item.id }, `${label} revoked`);
};

const exportData = async () => {
  const r = await api("GET", `${path}/export`);
  if (!r?.success) return toast(r?.error || "Couldn't export it", "error");
  const { success, ...data } = r;
  downloadJson(`cap-${siteKey}-account-${account}.json`, data);
  toast("Exported this account's data");
};

const erase = async () => {
  const ok = await confirm({
    title: "Delete this account's data?",
    message: `Cap deletes its counters, trusted networks and browsers, profile and account events for ${title}. This can't be undone. The site's own user record isn't touched.`,
    confirmText: "Delete account data",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", path);
  if (!r?.success) return toast(r?.error || "Couldn't delete it", "error");
  toast(`Deleted ${compact(r.events)} events and Cap's data for ${title}`);
  navigate({ view: "key", siteKey, tab: "accounts" });
};
let allDevices = $state(false);
</script>

<PageHeader {title} back={{ href: pageHref(`/keys/${siteKey}/users`), label: "All users" }}>
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
  {/snippet}
</PageHeader>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-6">
  {#if missing}
    <Empty art="people" title="Cap doesn't know this user">
      It may have been deleted, or it expired after 180 days without logins.
      {#snippet action()}<Button onclick={() => navigate({ view: "key", siteKey, tab: "users" })}>Show all users</Button>{/snippet}
    </Empty>
  {:else if failed && !profile}
    <Empty art="offline" title="Couldn't load this user">
      {failed}
      {#snippet action()}<Button onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else}
    {#if profile}
      <div class="transition-opacity duration-200 {loading ? 'opacity-60' : ''}">
        <ProfileSummary bind:suggested kind="user" data={profile} name={title} id={account} idLabel="Account hash" subtitle={profile?.label && profile.label !== title ? profile.label : ""} avatar={profile?.label ?? null} avatarSrc={profile?.avatar} {siteKey} {range} {rangeLong} {block} {trustCount} {cluster} onblock={startBlock} onsafe={markSafe} onrevoke={revokeAll} onjump={why}>
          {#snippet toolbar()}
              <AccountToolbar {siteKey} {title} review={profile.review} history={profile.reviewHistory ?? []} {block} target={blockTarget} {trustCount} {picks} {busy} onflag={() => decide("challenge")} onsafe={markSafe} onundo={undo} onlist={() => (listing = true)} onrevoke={revokeAll} onexplore={() => drill([...exploreFilters, rangeFilter])} onexport={exportData} onerase={erase} onchange={load} />
          {/snippet}
          {#snippet meta()}
            <ListMembership lists={profile.lists.filter((l) => !isKeyList(siteKey, l.id))} kind="account" value={account} name={title} bind:adding={listing} onchange={load} />
          {/snippet}
        </ProfileSummary>
      </div>

      <Section id="userEvents" title="Sessions">
        {#snippet aside()}
          <Button size="sm" variant="ghost" class="pe-2" onclick={() => drill(["type:account", `account:${account}`, rangeFilter])}>Open in Explore<Icon name="right" size={13} /></Button>
        {/snippet}
        <ProfileEvents {siteKey} {path} {range} page={profile.events} facets={profile.facets} explore={exploreFilters} sessionBy="fp" bind:focus={focusEvent} bind:rules />
      </Section>

      <div class="grid items-start gap-4 transition-opacity duration-200 xl:grid-cols-[minmax(0,1fr)_22rem] {loading ? 'opacity-60' : ''}">
        <div class="flex min-w-0 flex-col gap-4">
          <Section id="userWhy" title="Why these scores">
            <ScoreStory explain={profile.explain} scores={profile.scores} kind="user" {rules} {rangeLong} onopen={(id) => (focusEvent = id)} />
          </Section>

          <Section title="Activity">
            <ActivityChart series={profile.activity.series} range={profile.activity.range} label="Attempts, failures and codes passed for this account" onpick={(from, to) => drill(["type:account", `account:${account}`, `window:${from}-${to}`])} />
          </Section>

          {#if profile.countries.length > 1}
          <Section id="userMap" title="Locations" count={profile.totals.countries}>
            <LocationMap locations={profile.locations} countries={profile.countries} onpick={(code) => drill(["type:account", `account:${account}`, `country:${code}`, rangeFilter])} />
          </Section>
          {/if}
        </div>

        <aside class="grid min-w-0 gap-4 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2 xl:grid-cols-1 xl:[&>*:last-child:nth-child(odd)]:col-span-1" aria-label="About this user">
          <Section title="Profile">
            {#snippet aside()}
              {#if spare.length}
                <Menu width="w-52">
                  {#snippet trigger(props)}
                    <Button {...props} size="sm" variant="ghost" class="-me-2 ps-2"><Icon name="plus" size={14} />Add field</Button>
                  {/snippet}
                  {#each spare as t (t)}
                    <MenuItem onselect={() => saveTraits([...traits, t])}>{traitOf(t)[0]}</MenuItem>
                  {/each}
                </Menu>
              {/if}
            {/snippet}
            <dl class="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
              {#each traits as t (t)}
                {@const [label, value] = traitOf(t)}
                <dt class="group flex min-w-0 items-center gap-1 text-muted-foreground">
                  <span class="truncate">{label}</span>
                  <button type="button" class="-my-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-faint-foreground opacity-0 outline-none group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:none)]:opacity-100" aria-label="Hide {label.toLowerCase()}" onclick={() => saveTraits(traits.filter((x) => x !== t))}>
                    <Icon name="x" size={10} />
                  </button>
                </dt>
                <dd class="truncate tabular-nums" title={value(profile)}>{value(profile)}</dd>
              {/each}
            </dl>
          </Section>

          {#if profile.totals.devices}
          <Section id="userDevices" title="Devices" count={profile.totals.devices}>
            <EntityList size={profile.linked.devices.length} more={allDevices ? 0 : profile.linked.devices.length - 8} onmore={() => (allDevices = true)} empty="No devices in this range.">
              {#each allDevices ? profile.linked.devices : profile.linked.devices.slice(0, 8) as d (d.fp)}
                {@const lists = d.lists.filter((l) => !isKeyList(siteKey, l.id)).map((l) => l.name).join(", ")}
                <EntityRow href={pageHref(`/keys/${siteKey}/devices/${d.fp}`)} primary={pawName(d.fp)} title="Pawprint {d.fp}, {deviceName(d)}" secondary={[ago(d.last), d.trusted && "trusted", lists && `on ${lists}`].filter(Boolean).join(", ")} scores={d.scores}>
                  {#snippet lead()}<DeviceIcon device={d} />{/snippet}
                  {#snippet end()}
                    <Menu width="w-48">
                      {#snippet trigger(props)}
                        <button {...props} type="button" class="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label="Actions for {pawName(d.fp)}">
                          <Icon name="more" size={14} />
                        </button>
                      {/snippet}
                      <MenuItem icon="list" onselect={() => (deviceList = d)}>Add to list</MenuItem>
                      {#each d.lists as l (l.id)}
                        <MenuItem icon="x" onselect={() => removeFromList(l, "visitor", d.fp, pawName(d.fp))}>Remove from {l.name}</MenuItem>
                      {/each}
                      {#each profile.trust.browsers.filter((b) => b.fp === d.fp) as b (b.id)}
                        <MenuItem icon="x" onselect={() => revokeOne("browser", b, pawName(d.fp))}>Stop trusting</MenuItem>
                      {/each}
                      <MenuItem icon="events" onselect={() => drill([...exploreFilters, `fp:${d.fp}`, rangeFilter])}>This user on it in Explore</MenuItem>
                      <MenuItem icon="events" onselect={() => drill([`fp:${d.fp}`, rangeFilter])}>Everyone on it in Explore</MenuItem>
                    </Menu>
                  {/snippet}
                </EntityRow>
              {/each}
            </EntityList>
          </Section>
          {/if}

          <Section id="userIps" title="IPs" count={profile.totals.ips}>
            <IpRows ips={profile.linked.ips} />
          </Section>

          {#if trustCount}
            <Section title="Trusted" count={trustCount}>
              {#snippet aside()}
                <Button size="sm" variant="danger-ghost" onclick={revokeAll}>Revoke all</Button>
              {/snippet}
              <EntityList size={trustCount}>
                {#each profile.trust.networks as n (n.id)}
                  {@const label = `AS${n.asn}, ${countryName(n.country) || "unknown country"}`}
                  <EntityRow primary={label} secondary="Network" meta={n.at ? ago(n.at) : null}>
                    {#snippet end()}<Button size="sm" variant="ghost" onclick={() => revokeOne("network", n, label)} aria-label="Revoke {label}">Revoke</Button>{/snippet}
                  </EntityRow>
                {/each}
                {#each profile.trust.browsers as b (b.id)}
                  {@const device = profile.linked.devices.find((d) => d.fp === b.fp)}
                  {@const label = b.fp ? pawName(b.fp) : "Unknown browser"}
                  <EntityRow href={b.fp ? pageHref(`/keys/${siteKey}/devices/${b.fp}`) : null} primary={label} title={b.fp ? `Pawprint ${b.fp}` : `Browser ${b.id}`} secondary={device ? deviceName(device) : "Browser"} meta={b.at ? ago(b.at) : null}>
                    {#snippet end()}<Button size="sm" variant="ghost" onclick={() => revokeOne("browser", b, label)} aria-label="Revoke {label}">Revoke</Button>{/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
            </Section>
          {/if}
        </aside>
      </div>
    {:else}
      <div class="h-28 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></div>
    {/if}
  {/if}
</div>
{#if deviceList}
  <AccountListDialog kind="visitor" value={deviceList.fp} name={pawName(deviceList.fp)} onLists={deviceList.lists} onclose={() => (deviceList = null)} onadded={load} />
{/if}
