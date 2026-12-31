<script>
import { onDestroy, tick } from "svelte";
import Avatar from "../../components/Avatar.svelte";
import { Button, Field, Icon, Input, Tag } from "../../components/cap/index.js";
import ProviderIcon from "../../components/cap/ProviderIcon.svelte";
import { PasswordInput } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { roleName } from "../../lib/grants.js";
import { loadMe, me, personName } from "../../lib/me.svelte.js";
import {
  createPasskey,
  passkeyError,
  passkeysWork,
} from "../../lib/passkey.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let { onSessionsChanged } = $props();

let panel = $state("");
let name = $state(me.person?.name ?? "");
let email = $state(me.person?.email ?? "");
let verifying = $state(false);
let emailCode = $state("");
const changingEmail = $derived(email.trim().toLowerCase() !== me.person?.email);
let picture = $state(me.person?.picture || "");
let picker = $state();
let dragging = $state(false);

let password = $state("");
let current = $state("");
let proof = $state(false);
let error = $state("");
let busy = $state(false);
let renamingId = $state("");
let passkeyName = $state("");
let copied = $state(false);
let copyTimer = null;
onDestroy(() => clearTimeout(copyTimer));

const dirty = $derived(
  name.trim() !== (me.person?.name ?? "") ||
    email.trim().toLowerCase() !== (me.person?.email ?? "") ||
    picture !== (me.person?.picture || ""),
);
const passwordMin = $derived(me.person?.passwordMin ?? 12);
const passwordProgress = $derived(
  Math.min(1, password.length / Math.max(1, passwordMin)),
);
const passwordReady = $derived(password.length >= passwordMin);

const accessRows = $derived.by(() => {
  if (me.admin || !me.access) return [];
  const rows = [];
  if (me.access.all?.role) {
    rows.push({
      id: "_all",
      label: "All projects",
      role: roleName(me.access.all.role),
    });
  }
  for (const [pid, grant] of Object.entries(me.access.projects ?? {})) {
    rows.push({
      id: pid,
      label: me.projectNames?.[pid] || pid,
      role: roleName(grant.role),
    });
  }
  return rows;
});

const closePanel = () => {
  panel = "";
  password = "";
  current = "";
  proof = false;
  error = "";
  busy = false;
  dragging = false;
};

const openPanel = async (next) => {
  if (busy) return;
  renamingId = "";
  if (next === "profile") {
    verifying = false;
    emailCode = "";
    name = me.person?.name ?? "";
    email = me.person?.email ?? "";
    picture = me.person?.picture || "";
  }
  panel = next;
  password = "";
  current = "";
  proof = false;
  error = "";
  await tick();
  document
    .getElementById(next === "profile" ? "account-name" : "account-password")
    ?.focus({ preventScroll: true });
};

const copyEmail = async () => {
  if (!me.person?.email) return;
  try {
    await navigator.clipboard.writeText(me.person.email);
    copied = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied = false;
    }, 1600);
  } catch {
    toast("Couldn't copy email", "error");
  }
};

const readImage = async (file) => {
  if (!file) return;
  error = "";
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  ) {
    error = "Choose a PNG, JPEG or WebP up to 5 MB.";
    return;
  }
  busy = true;
  let image;
  try {
    image = await createImageBitmap(file);
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      96,
      96,
    );
    picture = canvas.toDataURL("image/png").split(",")[1];
  } catch {
    error = "Couldn't read that picture. Choose another file.";
  } finally {
    image?.close();
    busy = false;
  }
};

const pick = () => {
  const file = picker.files?.[0];
  picker.value = "";
  readImage(file);
};

const onDrop = (e) => {
  e.preventDefault();
  dragging = false;
  if (busy) return;
  readImage(e.dataTransfer?.files?.[0]);
};

const saveProfile = async (e, resend = false) => {
  e.preventDefault();
  if (!dirty || busy) return;
  busy = true;
  error = "";
  const nextEmail = email.trim().toLowerCase();
  const r = await api("PUT", "/me", {
    name,
    ...(changingEmail && { email: nextEmail }),
    ...(verifying && !resend && { emailCode }),
    ...(current && { current }),
    ...(picture !== (me.person.picture || "") && { picture }),
  });
  if (r?.verificationRequired) {
    busy = false;
    verifying = true;
    emailCode = "";
    await tick();
    document.getElementById("account-code")?.focus();
    if (resend) toast("New code sent");
    return;
  }
  if (!r?.success) return refused(r, "profile");
  busy = false;
  Object.assign(me.person, {
    name: name.trim(),
    email: r.email || nextEmail,
    picture,
  });
  closePanel();
  toast("Profile saved");
};

const refused = async (r, targetPanel) => {
  busy = false;
  if (r?.code === "PASSWORD_NEEDED" && !proof) {
    panel = targetPanel;
    proof = true;
    error = "";
    await tick();
    const id =
      targetPanel === "password"
        ? "account-current"
        : `account-${targetPanel}-current`;
    document.getElementById(id)?.focus();
    return;
  }
  panel = targetPanel;
  error = r?.error || "Couldn't do that. Try again.";
};

const savePassword = async (e) => {
  e.preventDefault();
  if (busy) return;
  error = "";
  busy = true;
  const r = await api("PUT", "/me/password", {
    password,
    ...(current && { current }),
  });
  if (!r?.success) return refused(r, "password");
  busy = false;
  await loadMe();
  closePanel();
  onSessionsChanged?.();
  toast("Password saved. Your other browsers were signed out.");
};

const addPasskey = async (e) => {
  e?.preventDefault();
  if (busy) return;
  renamingId = "";
  panel = "passkey";
  error = "";
  busy = true;
  const asked = await api("POST", "/me/passkeys/options", {
    ...(current && { current }),
  });
  if (!asked?.challenge) return refused(asked, "passkey");
  let made;
  try {
    made = await createPasskey(asked);
  } catch (err) {
    return refused({ error: passkeyError(err) }, "passkey");
  }
  const r = await api("POST", "/me/passkeys", made);
  if (!r?.success) return refused(r, "passkey");
  busy = false;
  await loadMe();
  closePanel();
  toast("Passkey added");
};

const startRename = async (key) => {
  if (busy) return;
  renamingId = key.id;
  passkeyName = key.name;
  error = "";
  await tick();
  const el = document.getElementById("passkey-rename-input");
  el?.focus();
  el?.select();
};

const saveRename = async (e, key) => {
  e.preventDefault();
  if (busy) return;
  const next = passkeyName.trim();
  if (!next || next === key.name) {
    renamingId = "";
    return;
  }
  busy = true;
  const r = await api("PATCH", `/me/passkeys/${key.id}`, { name: next });
  busy = false;
  if (!r?.success) {
    toast(r?.error || "Couldn't rename passkey", "error");
    return;
  }
  renamingId = "";
  await loadMe();
  toast("Passkey renamed");
};

const disconnectProvider = async (p) => {
  const ok = await confirm({
    title: `Disconnect ${p.name}?`,
    message: "You won't be able to sign in with it until you connect it again.",
    confirmText: "Disconnect",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", `/me/providers/${p.id}`);
  if (!r?.success) toast(r?.error || "Couldn't disconnect it", "error");
  else toast(`${p.name} disconnected`);
  await loadMe();
};

const removePasskey = async (key) => {
  const ok = await confirm({
    title: `Remove passkey "${key.name}"?`,
    message: "You won't be able to sign in with it anymore.",
    confirmText: "Remove passkey",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", `/me/passkeys/${key.id}`);
  if (!r?.success) toast(r?.error || "Couldn't remove it", "error");
  else toast("Passkey removed");
  await loadMe();
};
</script>

{#if me.person}
<div class="@container/account flex flex-col divide-y divide-border text-sm">
  <div class="py-4 sm:py-5">
    {#if panel !== "profile"}
      <div class="flex items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
          <Avatar person={me.person} size={44} />
          <div class="flex min-w-0 flex-col gap-0.5">
            {#if me.person.name || me.admin}
            <div class="flex flex-wrap items-center gap-2">
              {#if me.person.name}<span class="truncate font-semibold text-foreground" title={personName()}>{personName()}</span>{/if}
              {#if me.admin}<Tag tone="brand">Instance admin</Tag>{/if}
            </div>
            {/if}
            <div class="flex items-center gap-1 {me.person.name ? 'text-muted-foreground' : 'font-semibold text-foreground'}">
              <span class="truncate" title={me.person.email}>{me.person.email}</span>
              <button
                type="button"
                aria-label="Copy email address"
                onclick={copyEmail}
                class="inline-grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-[background-color,color] duration-150 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground"
              >
                <span class="icon-swap" data-copied={copied ? "" : undefined}>
                  <span class="swap-a"><Icon name="copy" size={13} /></span>
                  <span class="swap-b text-success"><Icon name="check" size={13} /></span>
                </span>
              </button>
            </div>
          </div>
        </div>
        <Button size="sm" disabled={busy} aria-label="Update profile" class="max-sm:size-9 max-sm:px-0" onclick={() => openPanel("profile")}>
          <Icon name="edit" size={15} class="sm:hidden" />
          <span class="max-sm:hidden">Update profile</span>
        </Button>
      </div>
    {:else}
      <form class="flex flex-col gap-4" onsubmit={saveProfile}>
        <div
          role="region"
          aria-label="Profile picture"
          ondragover={(e) => { e.preventDefault(); dragging = true; }}
          ondragleave={() => (dragging = false)}
          ondrop={onDrop}
          class="flex flex-wrap items-center gap-3 rounded-lg motion-safe:transition-colors duration-150 {dragging ? 'bg-brand/10 p-2 -m-2 outline-1 outline-dashed outline-brand' : ''}"
        >
          <button type="button" class="grid cursor-pointer rounded-[30%] outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Upload profile photo" disabled={busy} onclick={() => picker.click()}>
            <Avatar person={{ ...me.person, name: name.trim(), picture }} size={48} />
          </button>
          <div class="flex min-w-0 flex-1 flex-col gap-1.5">
            <input hidden type="file" accept="image/png,image/jpeg,image/webp" bind:this={picker} onchange={pick} aria-label="Profile picture" />
            <div class="flex flex-wrap items-center gap-2">
              <Button size="sm" type="button" disabled={busy} onclick={() => picker.click()}>
                {picture ? "Change photo" : "Upload photo"}
              </Button>
              {#if picture}
                <Button size="sm" type="button" variant="ghost" disabled={busy} onclick={() => { picture = ""; error = ""; }}>Remove</Button>
              {/if}
            </div>
            <p class="text-xs text-muted-foreground">PNG, JPEG or WebP up to 5 MB.</p>
          </div>
        </div>

        <div class="grid gap-4 @min-[30rem]/account:grid-cols-2">
          <Field label="Display name" for="account-name">
            <Input id="account-name" autocomplete="name" maxlength="80" placeholder="Your name" bind:value={name} disabled={busy} />
          </Field>
          <Field label="Email" for="account-email">
            <Input id="account-email" type="email" required autocomplete="email" maxlength="254" bind:value={email} disabled={busy || !me.person.canChangeEmail} oninput={() => { error = ""; verifying = false; emailCode = ""; }} />
          </Field>
        </div>

        {#if !me.person.canChangeEmail}
          <p class="text-xs text-muted-foreground">An instance admin needs to set up email before you can change your address.</p>
        {:else if verifying}
          <Field label="Confirmation code" for="account-code" help={`We sent an 8-digit code to ${email.trim()}. It expires in 10 minutes.`}>
            <div class="flex items-center gap-2">
              <Input id="account-code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" pattern={"[0-9]{8}"} required bind:value={emailCode} disabled={busy} oninput={() => (error = "")} />
              <Button type="button" size="sm" variant="ghost" disabled={busy} onclick={(e) => saveProfile(e, true)}>Resend code</Button>
            </div>
          </Field>
        {/if}

        <Unfold open={proof}>
          <Field label="Current password" for="account-profile-current">
            <PasswordInput id="account-profile-current" autocomplete="current-password" bind:value={current} oninput={() => (error = "")} />
          </Field>
        </Unfold>

        <Unfold open={!!error}>
          <p role="alert" class="text-sm text-pretty text-destructive">{error}</p>
        </Unfold>

        <div class="flex items-center justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={busy} onclick={closePanel}>Cancel</Button>
          <Button type="submit" size="sm" variant="primary" disabled={!dirty} loading={busy} progress="Saving">{verifying ? "Confirm and save" : changingEmail ? "Send code" : "Save changes"}</Button>
        </div>
      </form>
    {/if}
  </div>

  {#if accessRows.length}
    <ul aria-label="Project access" class="divide-y divide-border">
      {#each accessRows as row (row.id)}
        <li class="flex items-center gap-3 py-3">
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground"><Icon name="folder" size={16} /></span>
          <span class="flex-1 truncate font-medium text-foreground" title={row.label}>{row.label}</span>
          <Tag>{row.role}</Tag>
        </li>
      {/each}
    </ul>
  {/if}

  {#if me.person.passwordEnabled}
    <div class="flex flex-col gap-4 py-3">
      <div class="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-3">
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground"><Icon name="lock" size={16} /></span>
          <span class="font-medium text-foreground">Password</span>
        </div>
        {#if panel !== "password"}
          <Button size="sm" disabled={busy} onclick={() => openPanel("password")}>
            {me.person.hasPassword ? "Change password" : "Set password"}
          </Button>
        {/if}
      </div>

      <Unfold open={panel === "password"}>
        <form class="flex flex-col gap-4" novalidate onsubmit={savePassword}>
          <input type="email" autocomplete="username" value={me.person.email} readonly hidden />
          <div class="flex flex-col gap-2">
            <Field label="New password" for="account-password">
              <PasswordInput id="account-password" autocomplete="new-password" bind:value={password} oninput={() => (error = "")} />
            </Field>
            {#if password.length > 0}
              <div class="flex items-center gap-2.5">
                <div class="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    class="h-full rounded-full motion-safe:transition-[width,background-color] duration-200 ease-out {passwordReady ? 'bg-success' : 'bg-warning'}"
                    style:width="{Math.round(passwordProgress * 100)}%"
                  ></div>
                </div>
                <span class="text-xs tabular-nums {passwordReady ? 'text-success' : 'text-muted-foreground'}">
                  {password.length}/{passwordMin}
                </span>
              </div>
            {/if}
            <p class="text-xs text-pretty text-muted-foreground">Use at least {passwordMin} characters. Changing your password signs out your other browsers.</p>
          </div>

          <Unfold open={proof}>
            <Field label="Current password" for="account-current">
              <PasswordInput id="account-current" autocomplete="current-password" bind:value={current} oninput={() => (error = "")} />
            </Field>
          </Unfold>

          <Unfold open={!!error}>
            <p class="text-sm text-pretty text-destructive" role="alert">{error}</p>
          </Unfold>

          <div class="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onclick={closePanel}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary" loading={busy} progress="Saving">Save password</Button>
          </div>
        </form>
      </Unfold>
    </div>
  {/if}

  {#if me.person.providers?.length}
    <div class="flex flex-col gap-3 py-3">
      <span class="font-medium text-foreground">Connected accounts</span>
      <ul class="flex flex-col divide-y divide-border">
        {#each me.person.providers as p (p.id)}
          <li class="flex min-h-11 flex-wrap items-center gap-3 py-2">
            <ProviderIcon type={p.type} />
            <span class="min-w-0 flex-1 truncate font-medium text-foreground">{p.name}</span>
            <Button variant="ghost" size="sm" class="-me-2 text-muted-foreground [@media(hover:hover)]:hover:text-destructive" disabled={busy} onclick={() => disconnectProvider(p)}>Disconnect</Button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if me.person.passkeysEnabled}
    <div class="flex flex-col gap-3 py-3">
      <div class="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-3">
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground"><Icon name="fingerprint" size={16} /></span>
          <span class="font-medium text-foreground">Passkeys</span>
        </div>
        {#if passkeysWork() && panel !== "passkey"}
          <Button size="sm" disabled={busy} onclick={addPasskey}>
            <Icon name="plus" size={14} />
            Add passkey
          </Button>
        {/if}
      </div>

      {#if me.person.passkeys.length}
        <ul class="flex flex-col divide-y divide-border">
          {#each me.person.passkeys as key (key.id)}
            <li class="flex min-h-11 flex-wrap items-center gap-3 py-2">
              <Icon name="fingerprint" size={16} class="shrink-0 text-muted-foreground" />
              {#if renamingId === key.id}
                <form class="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2" onsubmit={(e) => saveRename(e, key)}>
                  <Input id="passkey-rename-input" aria-label="Passkey name" maxlength="60" class="h-8 min-w-32 flex-1" bind:value={passkeyName} disabled={busy} onkeydown={(e) => { if (e.key === "Escape") renamingId = ""; }} />
                  <Button type="submit" size="sm" variant="primary" loading={busy} progress="Saving passkey">Save</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onclick={() => (renamingId = "")}>Cancel</Button>
                </form>
              {:else}
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate font-medium text-foreground" title={key.name}>{key.name}</span>
                  {#if Number.isFinite(typeof key.created === "number" ? key.created : Date.parse(key.created))}
                    <span class="text-xs text-muted-foreground">Added {ago(typeof key.created === "number" ? key.created : Date.parse(key.created))}</span>
                  {/if}
                </div>
                <div class="-me-2 flex items-center gap-0.5">
                  <Button variant="ghost" size="sm" class="text-muted-foreground [@media(hover:hover)]:hover:text-foreground" disabled={busy} onclick={() => startRename(key)}>Rename</Button>
                  <Button variant="ghost" size="sm" class="text-muted-foreground [@media(hover:hover)]:hover:text-destructive" disabled={busy} onclick={() => removePasskey(key)}>Remove</Button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {:else if !passkeysWork()}
        <p class="text-xs text-muted-foreground">Open this dashboard over HTTPS in a browser that supports passkeys to add one.</p>
      {/if}

      <Unfold open={panel === "passkey"}>
        <form class="flex flex-col gap-4" novalidate onsubmit={addPasskey}>
          {#if proof}
            <Field label="Current password" for="account-passkey-current">
              <PasswordInput id="account-passkey-current" autocomplete="current-password" bind:value={current} oninput={() => (error = "")} />
            </Field>
          {:else}
            <p class="text-xs text-muted-foreground">Check your browser's passkey prompt.</p>
          {/if}
          <Unfold open={!!error}>
            <p class="text-sm text-pretty text-destructive" role="alert">{error}</p>
          </Unfold>
          <div class="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onclick={closePanel}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary" loading={busy} progress="Waiting for passkey">Continue</Button>
          </div>
        </form>
      </Unfold>
    </div>
  {/if}
</div>
{/if}

<style>
  .icon-swap {
    position: relative;
    display: grid;
    width: 0.875rem;
    height: 0.875rem;
    place-items: center;
  }

  .icon-swap > span {
    grid-area: 1 / 1;
    display: grid;
    place-items: center;
    transition: opacity 150ms ease-out, scale 150ms ease-out, filter 150ms ease-out;
  }

  .icon-swap .swap-b,
  .icon-swap[data-copied] .swap-a {
    opacity: 0;
    scale: 0.25;
    filter: blur(4px);
  }

  .icon-swap[data-copied] .swap-b {
    opacity: 1;
    scale: 1;
    filter: blur(0);
  }

  @media (prefers-reduced-motion: reduce) {
    .icon-swap > span {
      transition: none;
    }
  }
</style>