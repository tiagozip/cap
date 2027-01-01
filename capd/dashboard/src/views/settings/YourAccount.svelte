<script>
import { tick } from "svelte";
import Avatar from "../../components/Avatar.svelte";
import {
  Button,
  Field,
  Icon,
  Input,
  Menu,
  MenuItem,
  Tag,
} from "../../components/cap/index.js";
import ProviderIcon from "../../components/cap/ProviderIcon.svelte";
import { PasswordInput } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt } from "../../lib/format.js";
import { loadMe, me } from "../../lib/me.svelte.js";
import {
  createPasskey,
  passkeyError,
  passkeysWork,
} from "../../lib/passkey.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import AccountRow from "./AccountRow.svelte";
import Grants from "./Grants.svelte";
import PersonHeader from "./PersonHeader.svelte";
import ProofDialog from "./ProofDialog.svelte";
import TwoFactor from "./TwoFactor.svelte";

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
let updateButton = $state(null);
let prover = $state(null);
let connecting = $state("");
const editing = $derived(panel === "profile");
const shownName = $derived((editing && name.trim()) || me.person?.name);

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

const shownPerson = $derived({
  ...me.person,
  name: shownName,
  picture: editing ? picture : me.person?.picture,
});
const limited = $derived(
  !me.admin &&
    !!me.access &&
    (!!me.access.all?.role || Object.keys(me.access.projects ?? {}).length > 0),
);
const addedAt = (key) =>
  typeof key.created === "number" ? key.created : Date.parse(key.created);

const closePanel = async () => {
  const from = panel;
  panel = "";
  password = "";
  current = "";
  proof = false;
  error = "";
  busy = false;
  dragging = false;
  if (from !== "profile") return;
  await tick();
  updateButton?.focus({ preventScroll: true });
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

const connectProvider = async (p) => {
  connecting = p.id;
  const r = await prover.prove((current) =>
    api("POST", `/me/providers/${p.id}/connect`, {
      ...(current && { current }),
    }),
  );
  if (r?.url) {
    location.assign(r.url);
    return;
  }
  connecting = "";
  if (r) toast(r.error || `Couldn't reach ${p.name}`, "error");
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
<div class="@container/account flex flex-col gap-5 text-sm">
  <div class="px-1">
    <div
      role="group"
      aria-label="Profile"
      ondragover={(e) => { if (!editing) return; e.preventDefault(); dragging = true; }}
      ondragleave={() => (dragging = false)}
      ondrop={(e) => editing && onDrop(e)}
      class="profile rounded-lg"
      class:dragging
    >
      <input hidden type="file" accept="image/png,image/jpeg,image/webp" bind:this={picker} onchange={pick} aria-label="Profile picture" />
      <PersonHeader person={shownPerson} admin={me.admin} heading="p">
        {#snippet photo()}
          <button type="button" class="photo grid shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Choose profile photo" inert={!editing} disabled={busy} onclick={() => picker.click()}>
            <Avatar person={shownPerson} size={56} />
          </button>
        {/snippet}
        <div class="swap grid shrink-0 items-center justify-items-end">
          <div inert={editing} class:off={editing}>
            <Button bind:ref={updateButton} size="sm" disabled={busy} aria-label="Update profile" onclick={() => openPanel("profile")}>
              <Icon name="edit" size={15} class="sm:hidden" />
              <span class="max-sm:hidden">Update profile</span>
            </Button>
          </div>
          <div class="flex items-center gap-2" inert={!editing} class:off={!editing}>
            {#if picture}
              <Button size="sm" disabled={busy} aria-label="Remove photo" onclick={() => { picture = ""; error = ""; }}>
                <Icon name="trash" size={15} class="sm:hidden" />
                <span class="max-sm:hidden">Remove photo</span>
              </Button>
            {/if}
            <Button size="sm" disabled={busy} aria-label={picture ? "Change photo" : "Upload photo"} onclick={() => picker.click()}>
              <Icon name="image" size={15} class="sm:hidden" />
              <span class="max-sm:hidden">{picture ? "Change photo" : "Upload photo"}</span>
            </Button>
          </div>
        </div>
      </PersonHeader>
    </div>
    <Unfold open={editing}>
      <form class="flex flex-col gap-4 pt-2 pb-5" onsubmit={saveProfile}>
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
    </Unfold>
  </div>

  {#if limited}
    <Block title="Access"><Grants access={me.access} names={me.projectNames} /></Block>
  {/if}

  <div class="{limited ? '-mt-3' : '-mt-5'} mb-1">
  <Block>
  {#if me.person.passwordEnabled}
    <AccountRow icon="lock" label="Password">
      {#if panel !== "password"}
        <Button variant="ghost" size="sm" class="-me-2.5" disabled={busy} aria-label={me.person.hasPassword ? "Change password" : "Set password"} onclick={() => openPanel("password")}>{me.person.hasPassword ? "Change" : "Set"}</Button>
      {/if}
      {#snippet below()}
      <Unfold open={panel === "password"}>
        <form class="flex flex-col gap-4 pt-1 pb-5" novalidate onsubmit={savePassword}>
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
      {/snippet}
    </AccountRow>
  {/if}

  {#if me.person.passkeysEnabled}
    <AccountRow icon="fingerprint" label="Passkeys" detail={!me.person.passkeys.length && !passkeysWork() ? "Open this dashboard over HTTPS in a browser that supports passkeys to add one." : undefined}>
      {#if passkeysWork() && panel !== "passkey"}
        <Button variant="ghost" size="sm" class="-me-2.5" disabled={busy} aria-label="Add passkey" onclick={addPasskey}>Add</Button>
      {/if}
      {#snippet below()}
      {#if me.person.passkeys.length}
        <ul class="mb-3 flex flex-col divide-y divide-border rounded-lg bg-muted/50 ps-3 pe-1.5" aria-label="Passkeys">
          {#each me.person.passkeys as key (key.id)}
            <li class="flex min-h-11 items-center gap-2 py-1.5">
              {#if renamingId === key.id}
                <form class="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2" onsubmit={(e) => saveRename(e, key)}>
                  <Input id="passkey-rename-input" aria-label="Passkey name" maxlength="60" class="h-8 min-w-32 flex-1" bind:value={passkeyName} disabled={busy} onkeydown={(e) => { if (e.key === "Escape") renamingId = ""; }} />
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onclick={() => (renamingId = "")}>Cancel</Button>
                  <Button type="submit" size="sm" variant="primary" loading={busy} progress="Saving passkey">Save</Button>
                </form>
              {:else}
                <span class="min-w-0 flex-1 truncate text-foreground" title={key.name}>{key.name}</span>
                {#if key.used}<span class="shrink-0 text-xs text-muted-foreground tabular-nums" title={fullFmt.format(key.used)}>Used {ago(key.used)}</span>
                {:else if Number.isFinite(addedAt(key))}<span class="shrink-0 text-xs text-muted-foreground tabular-nums" title={fullFmt.format(addedAt(key))}>Added {ago(addedAt(key))}</span>{/if}
                <Menu width="w-44">
                  {#snippet trigger(props)}<Button {...props} variant="ghost" size="sm" icon class="shrink-0" disabled={busy} aria-label="More for {key.name}"><Icon name="more" size={16} stroke={3} /></Button>{/snippet}
                  <MenuItem icon="edit" onselect={() => startRename(key)}>Rename</MenuItem>
                  <MenuItem icon="trash" danger onselect={() => removePasskey(key)}>Remove passkey</MenuItem>
                </Menu>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      <Unfold open={panel === "passkey"}>
        <form class="flex flex-col gap-4 pt-1 pb-5" novalidate onsubmit={addPasskey}>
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
      {/snippet}
    </AccountRow>
  {/if}

  {#each me.person.providers ?? [] as p (p.id)}
    <AccountRow label={p.name}>
      {#snippet mark()}<ProviderIcon type={p.type} />{/snippet}
      {#snippet tag()}<Tag tone="success">Connected</Tag>{/snippet}
      <Button variant="ghost" size="sm" class="-me-2.5" disabled={busy} aria-label="Disconnect {p.name}" onclick={() => disconnectProvider(p)}>Disconnect</Button>
    </AccountRow>
  {/each}
  {#each me.person.otherProviders ?? [] as p (p.id)}
    <AccountRow label={p.name}>
      {#snippet mark()}<span class="grid opacity-50 grayscale"><ProviderIcon type={p.type} /></span>{/snippet}
      <Button variant="ghost" size="sm" class="-me-2.5" disabled={busy || !!connecting} loading={connecting === p.id} progress="Opening {p.name}" aria-label="Connect {p.name}" onclick={() => connectProvider(p)}>Connect</Button>
    </AccountRow>
  {/each}
  </Block>
  </div>

  <Block title="Two-factor codes"><TwoFactor /></Block>
  <ProofDialog bind:this={prover} />
</div>
{/if}

<style>
  .profile {
    margin-inline: -0.5rem;
    padding: 0.5rem;
  }

  .profile.dragging {
    background: color-mix(in oklab, var(--brand) 10%, transparent);
    outline: 1px dashed var(--brand);
    outline-offset: -1px;
  }

  @media (width < 40rem) {
    .swap :global([data-button]) {
      width: 2.25rem;
      height: 2.25rem;
      padding-inline: 0;
    }
  }

  .swap > div {
    grid-area: 1 / 1;
  }

  .swap > .off {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .swap > div {
      transition: opacity 180ms var(--ease-out), filter 180ms var(--ease-out);
    }

    .swap > .off {
      filter: blur(4px);
    }
  }
</style>
