<script>
import AccessEditor from "../../components/cap/AccessEditor.svelte";
import GrantEditor from "../../components/cap/GrantEditor.svelte";
import {
  Button,
  CopyText,
  Dialog,
  Field,
  Input,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { me } from "../../lib/me.svelte.js";
import { app } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let {
  open = $bindable(false),
  user = null,
  project = null,
  people = [],
  emailReady = false,
  blocked = false,
  onsaved,
} = $props();

let email = $state("");
let admin = $state(false);
let access = $state({ all: null, projects: {} });
let error = $state("");
let badEmail = $state("");
let busy = $state(false);
let link = $state("");
let problem = $state("");

const existing = $derived(
  project && !user
    ? people.find((p) => p.email.toLowerCase() === email.trim().toLowerCase())
    : null,
);
const member = $derived(user ?? existing);
const conflict = $derived(
  existing?.admin ||
    existing?.access.all ||
    existing?.access.projects[project.id]
    ? "This person already has access to this project."
    : existing?.disabled
      ? "This account is turned off."
      : "",
);
const mine = $derived(
  project
    ? [project]
    : me.admin
      ? app.projects
      : app.projects.filter((p) => me.access.projects[p.id]?.manage),
);

$effect(() => {
  if (!open) return;
  email = user?.email ?? "";
  admin = user?.admin ?? false;
  access = project
    ? {
        all: null,
        projects: {
          [project.id]: $state.snapshot(user?.access.projects[project.id]) ?? {
            role: "viewer",
          },
        },
      }
    : ($state.snapshot(user?.access) ?? {
        all: null,
        projects: mine.length === 1 ? { [mine[0].id]: { role: "viewer" } } : {},
      });
  error = "";
  badEmail = "";
  link = "";
  problem = "";
});

const submit = async (e) => {
  e.preventDefault();
  if (busy || conflict) return;
  error = "";
  if (!/^\S+@\S+$/.test(email.trim())) {
    badEmail = "Enter an email address.";
    document.getElementById("user-email")?.focus();
    return;
  }
  if (!admin && !access.all && !Object.keys(access.projects).length) {
    error = "Pick a role in at least one project.";
    return;
  }
  busy = true;
  const body = { access, ...(!project && me.admin && { admin }) };
  const r =
    project && member
      ? await api("PUT", `/people/${member.id}/projects/${project.id}`, {
          grant: access.projects[project.id],
        })
      : user
        ? await api("PUT", `/people/${user.id}`, {
            ...body,
            ...(me.admin && email.trim() !== user.email && { email }),
          })
        : await api("POST", "/people", { ...body, email });
  busy = false;
  if (!r?.success) {
    error = r?.error || "Couldn't save. Try again.";
    return;
  }
  onsaved();
  if (r.link || r.problem) {
    link = r.link ?? "";
    problem = r.problem ?? "";
    return;
  }
  open = false;
  if (project && member && !member.joined && !member.disabled) {
    toast(
      member.editable
        ? "Role saved. Choose New invite link in their menu to replace the old link."
        : "Role saved. Ask an instance admin for a new invite link.",
    );
    return;
  }
  toast(
    user
      ? "Access saved"
      : r.sent
        ? `Invite sent to ${email.trim()}`
        : project
          ? `${email.trim()} added to ${project.name}`
          : "Access saved",
  );
};

const invited = $derived(!!link || !!problem);
const title = $derived(
  invited
    ? problem && !link
      ? "Couldn't send invite"
      : `Invite link for ${project?.name ?? "Cap"}`
    : project
      ? user
        ? `Change role in ${project.name}`
        : `Add to ${project.name}`
      : user
        ? user.name || user.email
        : "Invite to Cap",
);
</script>

<Dialog bind:open step={invited ? 1 : 0} size={invited || project ? "sm" : "md"} {title} description={link ? `Only ${email.trim()} should get it. It works once, for 7 days.` : project && user ? user.email : undefined}>
    {#if invited}
      {#if problem}<p class="pb-3 text-sm text-pretty text-destructive" role="alert">{problem}</p>{/if}
      {#if link}<CopyText value={link} label="Copy invite link" />{/if}
    {:else}
      <form id="user-form" class="flex flex-col gap-4 pb-2" novalidate onsubmit={submit}>
        {#if !user || (!project && me.admin)}
          <Field label="Email" for="user-email" error={badEmail || conflict} help={existing?.joined ? `${existing.name || existing.email} already has a Cap account.` : undefined}>
            <Input id="user-email" type="email" autocomplete="off" placeholder="sam@example.com" bind:value={email} invalid={!!badEmail || !!conflict} oninput={() => (badEmail = "")} aria-describedby={badEmail || conflict ? "user-email-error" : undefined} />
          </Field>
        {/if}
        {#if project}
          <GrantEditor name={project.name} label="Project role" keys={project.keys} bind:grant={access.projects[project.id]} />
          {#if member && !member.joined && !member.disabled && !conflict}
            <p class="text-sm text-pretty text-muted-foreground">Saving this role invalidates the current invite link. {member.editable ? "Create a new one in their menu." : "Ask an instance admin for a new one."}</p>
          {/if}
        {:else}
        <AccessEditor bind:admin bind:access instance={me.admin} everything={me.admin || !!me.access?.all?.manage} projects={mine} />
        {/if}
        {#if blocked && !member}<p class="text-sm text-pretty text-warning-ink">Every way to sign in is turned off, so this invite won't work until you turn one on.</p>{/if}
        <Unfold open={!!error}><p class="text-sm text-pretty text-destructive" role="alert">{error}</p></Unfold>
      </form>
    {/if}
  {#snippet footer()}
    {#if invited}
      <Button variant="primary" onclick={() => (open = false)}>Done</Button>
    {:else}
      <Button onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" variant="primary" form="user-form" progress="Saving access" disabled={!!conflict} loading={busy}>{user ? "Save" : existing ? "Add to project" : emailReady ? "Send invite" : "Create invite link"}</Button>
    {/if}
  {/snippet}
</Dialog>
