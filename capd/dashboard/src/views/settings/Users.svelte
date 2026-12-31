<script>
import Avatar from "../../components/Avatar.svelte";
import {
  Button,
  CopyText,
  Dialog,
  Empty,
  Group,
  Icon,
  Input,
  LoadError,
  Menu,
  MenuItem,
  MenuSeparator,
  Tag,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { fullFmt } from "../../lib/format.js";
import { describeAccess, roleName } from "../../lib/grants.js";
import { me } from "../../lib/me.svelte.js";
import { app } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { unfold } from "../../polish/settings-c/motion.js";
import { recall, remember } from "../../polish/settings-c/seen.js";
import UserDialog from "./UserDialog.svelte";

let {
  project = null,
  id = "settings-users-title",
  data = $bindable(null),
  viewSessions,
  onSessionsChanged,
} = $props();

data ??= recall("/people") ?? null;
let error = $state("");
let inviting = $state(false);
let editing = $state(null);
let editOpen = $state(false);
let link = $state(null);
let linkOpen = $state(false);
let query = $state("");

const load = async () => {
  const r = await api("GET", "/people");
  if (!r?.people) {
    error = r?.error || "Couldn't load users";
    return;
  }
  error = "";
  data = remember("/people", r);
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

const leave = async (u) => {
  const ok = await confirm({
    title: project
      ? `Remove ${nameOf(u)} from ${project.name}?`
      : `Remove ${nameOf(u)}?`,
    message: project
      ? "They lose access to this project right away."
      : "They're signed out right away, and their API keys and connected apps stop working.",
    confirmText: "Remove",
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
  else act("DELETE", `/people/${u.id}`, `${nameOf(u)} removed`);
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
        <MenuItem icon="logout" danger onselect={signOutAll}>Sign out all users</MenuItem>
      </Menu>
    {/if}
    <Button size="sm" onclick={() => (inviting = true)}><Icon name="plus" size={14} />{project ? "Add to project" : "Invite to Cap"}</Button>
  </div>
{/snippet}

<Group {id} title={project ? "Project access" : "Users"} action={inviteAction}>
  {#if error && !data}
    <LoadError message={error} onretry={load} />
  {:else if data}
    {#if users.length >= 6}
      <div class="py-3">
        <Input type="search" placeholder="Search users" aria-label="Search users" bind:value={query} />
      </div>
    {/if}
    <ul class="@container flex flex-col divide-y divide-border" aria-label="Users">
      {#each shownUsers as u (u.id)}
        {@const self = u.id === me.person?.id}
        {@const fixed = project && (u.admin || u.access.all)}
        {@const canEdit = !self && !fixed && (u.editable || project)}
        <li class="grid" transition:unfold><div class="min-h-0 min-w-0"><div class="flex min-h-14 items-center gap-3 py-3">
          <Avatar person={u} size={32} />
          <div class="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5 text-sm @2xl:flex-row @2xl:items-center {u.disabled ? 'opacity-60' : ''}">
            <div class="flex min-w-0 flex-col @2xl:flex-1">
              <div class="flex min-w-0 items-center gap-2">
                <span class="truncate font-medium text-foreground" title={u.name ? `${u.name}, ${u.email}` : u.email}>{nameOf(u)}</span>
                {#if self}<Tag tone="brand">You</Tag>{:else if u.disabled}<Tag>Turned off</Tag>{:else if !u.joined}<Tag tone="warning">Invited</Tag>{/if}
              </div>
              {#if u.name}
                <span title={u.email} class="truncate text-xs text-muted-foreground @2xl:hidden">{u.email}</span>
              {/if}
            </div>
            <span title={u.email} class="hidden truncate text-muted-foreground @2xl:block @2xl:flex-1">{u.name ? u.email : ""}</span>
            <span class="shrink-0 truncate text-xs text-muted-foreground @2xl:w-44 @2xl:text-sm" title="Added {fullFmt.format(new Date(u.created))}{u.invitedBy ? ` by ${u.invitedBy}` : ''}">{reach(u)}</span>
          </div>
          {#if canEdit || viewSessions}
            <Menu width="w-52">
              {#snippet trigger(props)}
                <Button {...props} variant="ghost" size="sm" icon class="-me-1.5 shrink-0" aria-label="More for {nameOf(u)}"><Icon name="more" size={16} stroke={3} /></Button>
              {/snippet}
              {#if viewSessions}
                <MenuItem icon="monitor" onselect={() => viewSessions(u.id)}>View sessions</MenuItem>
              {/if}
              {#if canEdit}
                <MenuItem icon="edit" onselect={() => edit(u)}>{project ? "Change project role" : "Change access"}</MenuItem>
              {/if}
              {#if canEdit && u.editable}
                {#if !u.disabled && ((!project && me.admin) || !u.joined)}<MenuItem icon="link" onselect={() => newLink(u)}>{u.joined ? "Reset sign-in" : "New invite link"}</MenuItem>{/if}
                {#if !project && u.joined && !u.disabled}<MenuItem icon="logout" onselect={() => act("POST", `/people/${u.id}/sign-out`, `${nameOf(u)} signed out everywhere`)}>Sign out everywhere</MenuItem>{/if}
                {#if !project}<MenuItem icon={u.disabled ? "unlock" : "lock"} onselect={() => act("PUT", `/people/${u.id}`, u.disabled ? `${nameOf(u)} can sign in again` : `${nameOf(u)} can't sign in now`, { disabled: !u.disabled })}>{u.disabled ? "Turn back on" : "Turn off"}</MenuItem>{/if}
                {#if !project || (!u.disabled && !u.joined)}<MenuSeparator />{/if}
              {/if}
              {#if canEdit}<MenuItem icon="trash" danger onselect={() => leave(u)}>{project ? "Remove from project" : "Remove"}</MenuItem>{/if}
            </Menu>
          {:else}<span class="size-8 shrink-0 -me-1.5 hidden @2xl:block"></span>{/if}
        </div></div></li>
      {/each}
    </ul>
    {#if !users.length}
      <Empty art="users" title="No users yet" />
    {:else if !shownUsers.length}
      <p class="py-6 text-center text-sm text-muted-foreground">No users match "{query.trim()}".</p>
    {/if}
  {:else}
    <div class="h-13"></div>
  {/if}
</Group>

<UserDialog bind:open={inviting} {project} people={data?.people ?? []} emailReady={data?.emailReady} onsaved={load} />
<UserDialog bind:open={editOpen} user={editing} {project} onsaved={load} />
<Dialog bind:open={linkOpen} title={link?.user.joined ? "Send this link" : "Send this invite link"} description={link ? `Only ${link.user.email} should get it. It works once, for ${link.user.joined ? "an hour" : "7 days"}.` : undefined}>
  {#if link}<CopyText value={link.url} label="Copy link" />{/if}
  {#snippet footer()}<Button variant="primary" onclick={() => (linkOpen = false)}>Done</Button>{/snippet}
</Dialog>
