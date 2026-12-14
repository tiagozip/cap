<script>
import { Icon, LinkTabs, Segmented } from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import { app, navigate, pageHref } from "../../lib/state.svelte.js";
import { PEOPLE_KINDS } from "../keyTabs.js";
import { accountRange } from "./range.svelte.js";

let { tabs = null, label = "Project settings", part = null } = $props();

const sk = $derived(app.key.siteKey);
const active = $derived(app.route.tab);
let waiting = $state(null);

$effect(() => {
  if (tabs || part === "kinds") return;
  const key = sk;
  const range = accountRange.id;
  waiting = null;
  api("GET", `/keys/${key}/review${qs({ range, limit: 1 })}`).then((r) => {
    if (key === sk && typeof r?.total === "number") waiting = r.total;
  });
});

const go = (tab) => navigate({ view: "key", siteKey: sk, tab });
const link =
  "flex items-center gap-1.5 rounded-sm text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring";
</script>

{#if tabs}
  <LinkTabs
    {label}
    items={tabs.map((t) => ({
      href: pageHref(`/keys/${sk}/${t.id}`),
      label: t.label,
      current: active === t.id,
      onclick: (e) => {
        e.preventDefault();
        go(t.id);
      },
    }))}
  />
{:else if part === "kinds"}
  <nav class="flex h-full items-stretch gap-5" aria-label="Accounts directory">
    {#each PEOPLE_KINDS as t (t.id)}
      <a
        href={pageHref(`/keys/${sk}/${t.id}`)}
        aria-current={active === t.id ? "page" : undefined}
        class="relative flex items-center rounded-sm text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring {active === t.id ? 'font-medium text-foreground' : 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground'}"
        onclick={(e) => {
          e.preventDefault();
          go(t.id);
        }}
      >{t.label}</a>
    {/each}
  </nav>
{:else if part === "links"}
  {#if waiting}
    <a href={pageHref(`/keys/${sk}/review`)} class="{link} text-foreground [@media(hover:hover)]:hover:underline" title="{compact(waiting)} {waiting === 1 ? 'account needs' : 'accounts need'} review" onclick={(e) => { e.preventDefault(); go("review"); }}>
      <Icon name="inbox" size={14} class="text-warning-ink" />
      <span class="whitespace-nowrap tabular-nums">{compact(waiting)} to review</span>
    </a>
  {/if}
  <a href={pageHref(`/keys/${sk}/lists`)} class="{link} text-muted-foreground [@media(hover:hover)]:hover:text-foreground" title="Lists and blocks" onclick={(e) => { e.preventDefault(); go("lists"); }}>
    <Icon name="list" size={14} />
    <span class="max-lg:sr-only">Lists</span>
  </a>
{:else}
  <div class="flex min-h-12 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border px-4 py-2 md:px-5">
    <Segmented size="sm" label="Show" value={active} onchange={go} options={PEOPLE_KINDS.map((t) => [t.id, t.label])} />
    <div class="ms-auto flex items-center gap-5">
      {#if waiting}
        <a href={pageHref(`/keys/${sk}/review`)} class="{link} text-foreground [@media(hover:hover)]:hover:underline" onclick={(e) => { e.preventDefault(); go("review"); }}>
          <Icon name="inbox" size={14} class="text-warning-ink" />
          <span class="tabular-nums">{compact(waiting)} {waiting === 1 ? "account needs" : "accounts need"} review</span>
          <Icon name="right" size={12} class="text-muted-foreground" />
        </a>
      {:else if waiting === 0}
        <a href={pageHref(`/keys/${sk}/review`)} class="{link} text-muted-foreground [@media(hover:hover)]:hover:text-foreground" onclick={(e) => { e.preventDefault(); go("review"); }}>
          <Icon name="check" size={14} />
          Nothing to review
        </a>
      {/if}
      <a href={pageHref(`/keys/${sk}/lists`)} class="{link} text-muted-foreground [@media(hover:hover)]:hover:text-foreground" onclick={(e) => { e.preventDefault(); go("lists"); }}>
        <Icon name="list" size={14} />
        Lists and blocks
      </a>
    </div>
  </div>
{/if}
