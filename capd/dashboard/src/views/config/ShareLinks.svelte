<script>
import {
  Button,
  Checkbox,
  CopyText,
  Dialog,
  DurationPicker,
  Field,
  Icon,
  Input,
  LoadError,
  Table,
} from "../../components/cap/index.js";
import {
  CopyButton,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { api, url } from "../../lib/api.js";
import { ago, fullFmt, until } from "../../lib/format.js";
import { app } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { remembered } from "../../polish/config-general/remembered.js";
import Block from "../../polish/settings-c/Block.svelte";
import { settle } from "../../polish/settings-c/motion.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

const sk = app.key.siteKey;

let shares = $state(remembered.get(`shares:${sk}`) ?? null);
let loadError = $state("");
let creating = $state(false);
let label = $state("");
let expiresIn = $state("0");
let indexed = $state(false);
let submitting = $state(false);
let createError = $state("");
let created = $state(null);
let showCreated = $state(false);
let box = $state();

async function load() {
  const data = await api("GET", `/keys/${sk}/shares`);
  if (!Array.isArray(data)) {
    loadError = data?.error || "Couldn't load share links";
    return;
  }
  loadError = "";
  shares = data;
}

load();

async function submit() {
  submitting = true;
  createError = "";
  const res = await api("POST", `/keys/${sk}/shares`, {
    name: label.trim() || undefined,
    expiresIn: Number(expiresIn) || undefined,
    indexed: indexed || undefined,
  });
  submitting = false;
  if (!res?.token) {
    createError = res?.error || "Couldn't create the link. Try again.";
    return;
  }
  creating = false;
  label = "";
  expiresIn = "0";
  indexed = false;
  created = url(`share/view/${res.token}`);
  showCreated = true;
  load();
}

$effect(() => {
  if (shares) remembered.set(`shares:${sk}`, $state.snapshot(shares));
});

async function revoke(share) {
  const ok = await confirm({
    title: `Revoke ${share.name || "this link"}?`,
    message: "The link stops working right away. You can't undo this.",
    confirmText: "Revoke link",
    danger: true,
  });
  if (!ok) return;
  const res = await api("DELETE", `/keys/${sk}/shares/${share.id}`);
  if (!res || res.error) {
    toast(res?.error || "Couldn't revoke the link", "error");
    return;
  }
  settle(box, () => {
    shares = shares.filter((x) => x.id !== share.id);
  });
  toast("Share link revoked");
}
</script>

<Block id="sec-share-links" title="Share links">
  {#snippet action()}
    <Button
      size="sm"
      onclick={() => {
        createError = "";
        creating = true;
      }}
    >
      <Icon name="plus" size={14} />
      Create link
    </Button>
  {/snippet}
  <div bind:this={box}>
  {#if loadError}
    <LoadError what="share links" class="py-4" message={loadError} onretry={load} />
  {/if}
  {#if !shares}
    {#if !loadError}<div aria-busy="true"></div>{/if}
  {:else if !shares.length}
    <p class="py-4 text-sm text-muted-foreground">Anyone with a share link can see this key's totals and countries.</p>
  {:else}
      <Table class="cap-inline">
        <TableHeader class="bg-transparent">
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead class="max-sm:hidden">Created</TableHead>
            <TableHead>Expires</TableHead>
            <TableHead class="w-0"><span class="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {#each shares as share (share.id)}
            <TableRow data-row={share.id}>
              <TableCell class="max-w-64 truncate font-medium max-sm:max-w-40">
                {#if share.name}{share.name}{:else}<span class="text-muted-foreground">Untitled link</span>{/if}
                {#if share.indexed}<span class="block text-xs font-normal text-muted-foreground">In search engines</span>{/if}
              </TableCell>
              <TableCell class="whitespace-nowrap text-muted-foreground tabular-nums max-sm:hidden">
                <span title={fullFmt.format(new Date(share.created))}>{ago(share.created)}</span>
              </TableCell>
              <TableCell class="whitespace-nowrap text-muted-foreground tabular-nums">
                {#if share.expires}
                  <span class={share.expires - Date.now() < 259_200_000 ? "text-warning-ink" : ""} title={fullFmt.format(new Date(share.expires))}>In {until(share.expires)}</span>
                {:else}
                  Never
                {/if}
              </TableCell>
              <TableCell class="text-end whitespace-nowrap">
                {#if share.token}
                  <CopyButton text={url(`share/view/${share.token}`)} label="Copy the link for {share.name || 'untitled link'}" class="align-middle" />
                {/if}
                <Button
                  size="sm"
                  variant="danger-ghost"
                  class="-me-2.5"
                  aria-label="Revoke {share.name || 'untitled link'}"
                  onclick={() => revoke(share)}
                >
                  Revoke
                </Button>
              </TableCell>
            </TableRow>
          {/each}
        </TableBody>
    </Table>
  {/if}
  </div>
</Block>

<Dialog bind:open={creating} title="Create share link">
  <form
    id="shareForm"
    class="flex flex-col gap-4 pb-1"
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      submit();
    }}
  >
    <Field label="Page title" for="shareName" optional>
      <Input id="shareName" type="text" maxlength="64" autocomplete="off" placeholder="Acme signup" bind:value={label} />
    </Field>
    <Field label="Expires" for="shareExpiry">
      <DurationPicker
        id="shareExpiry"
        name={(text) => `In ${text}`}
        class="w-full"
        options={[
          ["0", "Never"],
          ["604800", "In 7 days"],
          ["2592000", "In 30 days"],
          ["7776000", "In 90 days"],
        ]}
        bind:value={expiresIn}
      />
    </Field>
    <label class="flex w-fit cursor-pointer items-start gap-2 text-sm">
      <span class="flex h-[1lh] items-center"><Checkbox bind:checked={indexed} label="Let search engines list the page" /></span>
      Let search engines list the page
    </label>
    <Unfold open={!!createError}><p class="text-sm text-destructive" role="alert">{createError}</p></Unfold>
  </form>
  {#snippet footer()}
    <Button onclick={() => (creating = false)}>Cancel</Button>
    <Button type="submit" form="shareForm" variant="primary" loading={submitting}>
      Create link
    </Button>
  {/snippet}
</Dialog>

<Dialog
  bind:open={showCreated}
  title="Share link created"
  description="Anyone with it can see this key's totals and countries."
>
  <CopyText fit value={created ?? ""} label="Copy link" />
  {#snippet footer()}
    <Button variant="primary" onclick={() => (showCreated = false)}>Done</Button>
  {/snippet}
</Dialog>
