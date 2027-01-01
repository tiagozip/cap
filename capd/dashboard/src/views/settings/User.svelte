<script>
import { untrack } from "svelte";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Button, Icon, LoadError } from "../../components/cap/index.js";
import ProviderIcon from "../../components/cap/ProviderIcon.svelte";
import { agentIconId } from "../../lib/agents.js";
import { api, qs } from "../../lib/api.js";
import { ago, dateFmt, fullFmt } from "../../lib/format.js";
import { me } from "../../lib/me.svelte.js";
import { navigate, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import AccountRow from "./AccountRow.svelte";
import Grants from "./Grants.svelte";
import PersonHeader from "./PersonHeader.svelte";
import Sessions from "./Sessions.svelte";

let {
  id,
  version,
  browsers = $bindable(),
  people,
  reload,
  menu,
  onedit,
  onreset,
  ondropfactor,
} = $props();

let user = $state.raw(untrack(() => recall(`/people/${id}`)) ?? null);
let error = $state("");
let log = $state.raw(null);
let removing = $state("");

const load = async () => {
  const asked = id;
  const [r, entries] = await Promise.all([
    api("GET", `/people/${asked}`),
    api("GET", `/audit${qs({ actor: `dashboard:${asked}`, limit: 6 })}`),
  ]);
  if (asked !== id) return;
  log = entries?.entries ?? [];
  if (!r?.email) {
    error = r?.error || "Couldn't load this user";
    return;
  }
  error = "";
  user = remember(`/people/${asked}`, r);
};
$effect(() => {
  version;
  id;
  untrack(load);
});

const self = $derived(id === me.person?.id);
const shown = $derived(self && user ? { ...user, ...me.person } : user);
const name = $derived(shown?.name || shown?.email);
const sessions = $derived(
  browsers.rows?.filter((r) => r.personId === id).length ?? 0,
);
const active = $derived(
  !!user && (!!user.joined || user.hasPassword || user.passkeys.length > 0),
);
const KEY = {
  name: "API key",
  path: "/settings/apikeys",
  verb: "Delete",
  ask: (c) => `Delete API key "${c.name}"?`,
  confirm: "Delete key",
};
const APP = {
  name: "MCP app",
  path: "/oauth/grants",
  verb: "Disconnect",
  ask: (c) => `Disconnect ${c.name}?`,
  confirm: "Disconnect",
};
const connections = $derived(
  user
    ? [...user.apiKeys.map((c) => [KEY, c]), ...user.apps.map((c) => [APP, c])]
    : [],
);
const KIND_ICONS = {
  signins: "login",
  failed_signins: "alert",
  rules: "rules",
  blocks: "ban",
  lists: "list",
  webhooks: "webhook",
  apikeys: "key",
  projects: "folder",
  access: "user",
  accounts: "user",
  shares: "share",
};

const remove = async (kind, c) => {
  const ok = await confirm({
    title: kind.ask(c),
    message: "Anything using it stops working right away.",
    confirmText: kind.confirm,
    danger: true,
  });
  if (!ok) return;
  removing = c.id;
  const r = await api("DELETE", `${kind.path}/${c.id}`);
  removing = "";
  if (r?.error || r?.success === false)
    toast(r.error || "Couldn't remove it", "error");
  load();
};

const back = (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  navigate({ view: "settings", section: "users" });
};
const sentence = (s) => s.replace(/^./, (c) => c.toUpperCase());
</script>


<div class="user flex min-w-0 flex-col gap-6 text-sm">
  <div class="flex flex-col px-1">
    <a href={pageHref("/settings/users")} class="-ms-1.5 mb-3 flex items-center gap-1 self-start rounded-md px-1.5 py-1 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onclick={back}>
      <Icon name="left" size={16} />Users
    </a>
    {#if user}
      <PersonHeader person={shown} admin={user.admin} {self}>
        {#snippet facts()}
          <span class="text-xs text-pretty text-muted-foreground tabular-nums">
            {#if user.joined}<span title={user.seen ? fullFmt.format(user.seen) : undefined}>{user.seen ? `Active ${ago(user.seen)}` : "Never active"}</span>{" / "}{/if}<span title={fullFmt.format(user.joined || user.created)}>{user.joined ? "Joined" : "Invited"} {dateFmt.format(user.joined || user.created)}</span>{#if user.invitedBy}{user.joined ? " / Invited by " : " by "}{user.invitedBy}{/if}
          </span>
        {/snippet}
        {#if self}
          <Button size="sm" onclick={() => navigate({ view: "settings", section: "account" })}>Open account</Button>
        {:else}
          {@render menu(user)}
        {/if}
      </PersonHeader>
    {:else if error}
      <LoadError what="this user" message={error} onretry={load} />
    {/if}
  </div>
  {#if user}
    {#snippet change()}<Button size="sm" onclick={() => onedit(user)}>Change access</Button>{/snippet}
    <Block title="Access" action={self ? undefined : change}>
      <Grants admin={user.admin} access={user.access} />
    </Block>

    {#snippet reset()}<Button size="sm" onclick={() => onreset(user)}>{user.joined ? "Reset sign-in" : "New invite link"}</Button>{/snippet}
    <Block title="Sign-in" action={self || user.disabled ? undefined : reset}>
      {#if active}
        <AccountRow icon="lock" label="Password" value={user.hasPassword ? "Set" : "Not set"} columns />
        <AccountRow icon="passcode" label="Two-factor codes" value={[user.twoFactor.app && "App", user.twoFactor.email && "Email"].filter(Boolean).join(" / ") || "Off"} detail={user.twoFactor.on ? `${user.twoFactor.codesLeft} recovery ${user.twoFactor.codesLeft === 1 ? "code" : "codes"} left` : undefined} columns>
          {#if user.twoFactor.on && !self}<Button size="sm" variant="ghost" class="-me-2.5 text-muted-foreground" aria-label="Turn off two-factor codes" onclick={() => ondropfactor(user)}>Turn off</Button>{/if}
        </AccountRow>
        {#each user.passkeys as key (key.id)}
          <AccountRow icon="fingerprint" label={key.name} value="Passkey" time={key.used ? `Used ${ago(key.used)}` : "Never used"} timeTitle={key.used ? fullFmt.format(key.used) : undefined} columns />
        {:else}
          <AccountRow icon="fingerprint" label="Passkeys" value="None" columns />
        {/each}
        {#each user.providers as p (p.id)}
          <AccountRow label={p.name} value="Connected" columns>
            {#snippet mark()}<ProviderIcon type={p.type} />{/snippet}
          </AccountRow>
        {/each}
      {:else}
        <AccountRow icon="mail" label="Hasn't accepted the invite yet" />
      {/if}
    </Block>

    {#if active}
      {#if sessions || !browsers.rows}
        <Block title="Signed-in browsers"><Sessions of={id} bind:browsers {people} {reload} /></Block>
      {/if}

      {#if connections.length}
        <Block title="API access">
        {#each connections as [kind, c] (c.id)}
          <AccountRow label={c.name} title="{c.name}, added {fullFmt.format(c.created)}" detail={kind.name} value={c.readonly ? "Read-only" : "Full access"} time={c.used ? `Used ${ago(c.used)}` : "Never used"} timeTitle={c.used ? fullFmt.format(c.used) : undefined} columns>
            {#snippet mark()}{#if kind === APP}<AgentIcon id={agentIconId(c.name)} size={16} />{:else}<Icon name="key" size={16} />{/if}{/snippet}
            <Button size="sm" variant="ghost" class="-me-2.5 text-muted-foreground" aria-label="{kind.verb} {c.name}" loading={removing === c.id} progress="Removing" onclick={() => remove(kind, c)}>{kind.verb}</Button>
          </AccountRow>
        {/each}
        </Block>
      {/if}

      {#if log}
        {#snippet everything()}
          {#if log.length}
            <Button size="sm" variant="ghost" class="-me-2.5 text-muted-foreground" href={pageHref(`/settings/audit${qs({ actor: `dashboard:${name}` })}`)}>Open in audit log</Button>
          {:else}
            <span class="text-sm text-muted-foreground">Nothing in the past 90 days</span>
          {/if}
        {/snippet}
        <div class:empty={!log.length}><Block title="Activity" action={everything}>
          {#each log as e (e.id)}
            <div class="flex items-start gap-3 py-2.5">
              <span class="flex h-lh shrink-0 items-center text-muted-foreground" aria-hidden="true"><Icon name={e.summary === "signed out" ? "logout" : (KIND_ICONS[e.kind] ?? "settings")} size={16} /></span>
              <span class="min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]">{sentence(e.summary)}{#if e.keyName}<span class="text-muted-foreground">{" "}on {e.keyName}</span>{/if}</span>
              <time class="shrink-0 text-muted-foreground tabular-nums" datetime={new Date(e.at).toISOString()} title={fullFmt.format(e.at)}>{ago(e.at)}</time>
            </div>
          {/each}
        </Block></div>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .user {
    margin-inline: -0.25rem;
  }

  .empty {
    margin-block-end: -1.25rem;
  }
</style>
