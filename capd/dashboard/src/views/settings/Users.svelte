<script>
import Avatar from "../../components/Avatar.svelte";
import {
  Button,
  CopyText,
  Dialog,
  Empty,
  Icon,
  Input,
  LoadError,
  Menu,
  MenuItem,
  MenuSeparator,
  Tag,
} from "../../components/cap/index.js";
import { Tip } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt } from "../../lib/format.js";
import { describeAccess, roleName } from "../../lib/grants.js";
import { me } from "../../lib/me.svelte.js";
import { app, navigate, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import { unfold } from "../../polish/settings-c/motion.js";
import { recall, remember } from "../../polish/settings-c/seen.js";
import User from "./User.svelte";
import UserDialog from "./UserDialog.svelte";

let {
  project = null,
  id = "settings-users-title",
  data = $bindable(null),
  viewSessions,
  onSessionsChanged,
  open = null,
  browsers = $bindable(null),
} = $props();

data ??= recall("/people") ?? null;
let error = $state("");
let inviting = $state(false);
let editing = $state(null);
let editOpen = $state(false);
let link = $state(null);
let linkOpen = $state(false);
let query = $state("");
let version = $state(0);

const load = async () => {
  const r = await api("GET", "/people");
  if (!r?.people) {
    error = r?.error || "Couldn't load users";
    return;
  }
  error = "";
  data = remember("/people", r);
  version++;
};
load();

const users = $derived(
  (data?.people ?? [])
    .map((row) => (row.id === me.person?.id ? { ...row, ...me.person } : row))
    .filter(
      (p) =>
        !project || p.admin || p.access.all || p.access.projects[project.id],
    ),
);
const projectName = (pid) =>
  app.projects.find((p) => p.id === pid)?.name ?? "a removed project";
const reach = (u) => {
  if (!project || u.admin) return describeAccess(u, projectName);
  return roleName((u.access.projects[project.id] ?? u.access.all).role);
};
const nameOf = (u) => u.name || u.email;
const shownUsers = $derived.by(() => {
  const q = query.trim().toLowerCase();
  if (!q) return users;
  return users.filter(
    (u) =>
      u.name?.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      reach(u).toLowerCase().includes(q),
  );
});

const act = async (method, path, done, body) => {
  const r = await api(method, path, body);
  if (!r?.success) toast(r?.error || "Couldn't do that. Try again.", "error");
  else {
    if (done) toast(done);
    onSessionsChanged?.();
  }
  load();
  return r;
};

const edit = (u) => {
  editing = u;
  editOpen = true;
};

const newLink = async (u) => {
  if (
    u.joined &&
    !(await confirm({
      title: `Reset how ${nameOf(u)} signs in?`,
      message: "They get a link to set a new password or passkey.",
      confirmText: "Create link",
    }))
  )
    return;
  const r = await act("POST", `/people/${u.id}/link`);
  if (!r?.success) return;
  if (r.problem) toast(r.problem, "error");
  else if (r.sent) toast(`Email sent to ${u.email}`);
  if (!r.link) return;
  link = { url: r.link, user: u };
  linkOpen = true;
};

const dropFactor = async (u) => {
  const ok = await confirm({
    title: `Turn off two-factor codes for ${nameOf(u)}?`,
    message: "They can sign in without a code until they set it up again.",
    confirmText: "Turn off codes",
    danger: true,
  });
  if (ok)
    act(
      "DELETE",
      `/people/${u.id}/two-factor`,
      `Two-factor codes turned off for ${nameOf(u)}`,
    );
};

const leave = async (u) => {
  const ok = await confirm({
    title: project
      ? `Remove ${nameOf(u)} from ${project.name}?`
      : `Remove ${nameOf(u)}?`,
    message: project
      ? "They lose access to this project right away."
      : "They're signed out right away, and their API keys and connected apps stop working.",
    confirmText: project ? "Remove from project" : "Remove user",
    danger: true,
  });
  if (!ok) return;
  if (project)
    act(
      "PUT",
      `/people/${u.id}/projects/${project.id}`,
      `${nameOf(u)} removed`,
      {
        grant: null,
      },
    );
  else {
    const r = await act("DELETE", `/people/${u.id}`, `${nameOf(u)} removed`);
    if (r?.success && open) navigate({ view: "settings", section: "users" });
  }
};
const editable = (u) =>
  u.id !== me.person?.id &&
  !(project && (u.admin || u.access.all)) &&
  (u.editable || !!project);
const visit = (e, u) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  navigate({ view: "settings", section: "users", id: u.id });
};
const signOutAll = async () => {
  const ok = await confirm({
    title: "Sign out all users?",
    message:
      "Everyone signed in with a user account will have to sign in again.",
    confirmText: "Sign out all users",
    danger: true,
  });
  if (!ok) return;
  await act("POST", "/settings/sign-in/sign-out-all", "All users signed out");
};
</script>

{#snippet inviteAction()}
  <div class="flex items-center gap-1.5">
    {#if me.admin && !project && users.length}
      <Menu width="w-48">
        {#snippet trigger(props)}
          <Button {...props} variant="ghost" size="sm" icon aria-label="More user actions"><Icon name="more" size={16} stroke={3} /></Button>
        {/snippet}
        {#if viewSessions}<MenuItem icon="monitor" onselect={() => viewSessions("all")}>View all sessions</MenuItem><MenuSeparator />{/if}
        <MenuItem icon="logout" danger onselect={signOutAll}>Sign out all users</MenuItem>
      </Menu>
    {/if}
    <Button size="sm" onclick={() => (inviting = true)}><Icon name="plus" size={14} />{project ? "Add to project" : "Invite to Cap"}</Button>
  </div>
{/snippet}

{#snippet more(u)}
  {@const canEdit = editable(u)}
  {#if canEdit || (viewSessions && !open)}
    <Menu width="w-56">
      {#snippet trigger(props)}
        <Button {...props} variant="ghost" size="sm" icon class="relative -me-1.5 shrink-0" aria-label="More for {nameOf(u)}"><Icon name="more" size={16} stroke={3} /></Button>
      {/snippet}
      {#if viewSessions && !open}
        <MenuItem icon="monitor" onselect={() => viewSessions(u.id)}>View sessions</MenuItem>
      {/if}
      {#if canEdit && !open}
        <MenuItem icon="edit" onselect={() => edit(u)}>{project ? "Change project role" : "Change access"}</MenuItem>
      {/if}
      {#if canEdit && u.editable}
        {#if !open && !u.disabled && ((!project && me.admin) || !u.joined)}<MenuItem icon="link" onselect={() => newLink(u)}>{u.joined ? "Reset sign-in" : "New invite link"}</MenuItem>{/if}
        {#if !project && !open && me.admin && u.twoFactor}<MenuItem icon="shield" onselect={() => dropFactor(u)}>Turn off two-factor codes</MenuItem>{/if}
        {#if !project && u.joined && !u.disabled}<MenuItem icon="logout" onselect={() => act("POST", `/people/${u.id}/sign-out`, `${nameOf(u)} signed out everywhere`)}>Sign out everywhere</MenuItem>{/if}
        {#if !project}<MenuItem icon={u.disabled ? "unlock" : "lock"} onselect={() => act("PUT", `/people/${u.id}`, u.disabled ? `${nameOf(u)} can sign in again` : `${nameOf(u)} can't sign in now`, { disabled: !u.disabled })}>{u.disabled ? "Turn account back on" : "Turn off account"}</MenuItem>{/if}
        {#if !project || (!u.disabled && !u.joined)}<MenuSeparator />{/if}
      {/if}
      {#if canEdit}<MenuItem icon="trash" danger onselect={() => leave(u)}>{project ? "Remove from project" : "Remove user"}</MenuItem>{/if}
    </Menu>
  {:else if !open}<span class="size-8 shrink-0 -me-1.5 hidden @2xl:block"></span>{/if}
{/snippet}

<Block {id} title={open ? undefined : project ? "Who has access" : "All users"} action={open ? undefined : inviteAction}>
  {#if open}
    <User id={open} {version} bind:browsers people={data?.people ?? []} reload={onSessionsChanged} menu={more} onedit={edit} onreset={newLink} ondropfactor={dropFactor} />
  {:else if error && !data}
    <LoadError what="users" message={error} onretry={load} />
  {:else if data}
    {#if users.length >= 6}
      <div class="py-3">
        <Input type="search" placeholder="Search users" aria-label="Search users" bind:value={query} />
      </div>
    {/if}
    <div class="@container">
    {#if shownUsers.length}
        <div aria-hidden="true" class="heads border-b border-border hidden items-center h-9 gap-6 text-xs text-muted-foreground @2xl:flex">
          <span class="flex-1">User</span>
          <span class="w-44">{project ? "Role" : "Access"}</span>
          {#if !project}<span class="w-28">Last active</span>{/if}
        </div>
    {/if}
    <ul class="flex flex-col divide-y divide-border" aria-label={project ? "Who has access" : "Users"}>
      {#each shownUsers as u (u.id)}
        {@const self = u.id === me.person?.id}
        <li class="relative grid {project ? '' : 'visit'}" transition:unfold><div class="min-h-0 min-w-0"><div class="flex min-h-14 items-center gap-3 max-sm:items-start py-2.5 max-sm:py-3">
          <Avatar person={u} size={32} />
          <div class="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5 text-sm @2xl:flex-row @2xl:items-center {u.disabled ? 'opacity-60' : ''}">
            <div class="flex min-w-0 flex-col @2xl:flex-1">
              <div class="flex min-w-0 items-center gap-2">
                {#if project}
                  <span class="truncate font-medium text-foreground" title={u.name ? `${u.name}, ${u.email}` : u.email}>{nameOf(u)}</span>
                {:else}
                  <a href={pageHref(`/settings/users/${u.id}`)} class="truncate rounded-sm font-medium text-foreground outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring" title={u.name ? `${u.name}, ${u.email}` : u.email} onclick={(e) => visit(e, u)}>{nameOf(u)}</a>
                {/if}
                {#if self}<Tag tone="brand">You</Tag>{:else if u.disabled}<Tag>Turned off</Tag>{:else if !u.joined}<Tag tone="warning">Invited</Tag>{/if}
                {#if !project && u.twoFactor}<Tip label="Two-factor codes on">{#snippet children(props)}<span {...props} role="img" aria-label="Two-factor codes on" class="relative -m-1 flex shrink-0 rounded-sm p-1 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"><Icon name="shield" size={14} /></span>{/snippet}</Tip>{/if}
              </div>
              {#if u.name}
                <span title={u.email} class="truncate text-xs text-muted-foreground">{u.email}</span>
              {/if}
            </div>
            <span class="shrink-0 truncate text-xs text-muted-foreground @2xl:w-44 @2xl:text-sm" title="Added {fullFmt.format(new Date(u.created))}{u.invitedBy ? ` by ${u.invitedBy}` : ''}">{reach(u)}{#if !project && u.seen}<span class="@2xl:hidden">, active {ago(u.seen)}</span>{/if}</span>
            {#if !project}<span class="hidden w-28 shrink-0 text-muted-foreground tabular-nums @2xl:block" title={u.seen ? fullFmt.format(u.seen) : undefined}>{u.seen ? ago(u.seen) : "Never"}</span>{/if}
          </div>
          {@render more(u)}
        </div></div></li>
      {/each}
    </ul>
    </div>
    {#if !users.length}
      <Empty variant="panel" art="people" title="No users yet" />
    {:else if !shownUsers.length}
      <Empty variant="filtered">No users match "{query.trim()}".</Empty>
    {/if}
  {:else}
    <div class="h-13"></div>
  {/if}
</Block>

<UserDialog bind:open={inviting} {project} people={data?.people ?? []} emailReady={data?.emailReady} blocked={data?.signInOff} onsaved={load} />
<UserDialog bind:open={editOpen} user={editing} {project} onsaved={load} />
<Dialog bind:open={linkOpen} title={link?.user.joined ? "Send this link" : "Send this invite link"} description={link ? `Only ${link.user.email} should get it. It works once, for ${link.user.joined ? "an hour" : "7 days"}.` : undefined}>
  {#if link}<CopyText value={link.url} label="Copy link" />{/if}
  {#snippet footer()}<Button variant="primary" onclick={() => (linkOpen = false)}>Done</Button>{/snippet}
</Dialog>

<style>
  .heads {
    padding-inline-end: 2.375rem;
  }

  .visit::before {
    position: absolute;
    inset: 1px -0.5rem;
    border-radius: 0.5rem;
    content: "";
    pointer-events: none;
  }

  @media (hover: hover) {
    .visit:hover::before {
      background: var(--color-nav-hover);
    }
  }
</style>
