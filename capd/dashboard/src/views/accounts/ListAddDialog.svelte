<script>
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Dialog,
  Field,
  Icon,
  Input,
  Select,
} from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { toast } from "../../lib/ui.svelte.js";
import { TTL_OPTIONS } from "../events/labels.js";
import Avatar from "./Avatar.svelte";
import { HOLDS } from "./list-kinds.js";
import { deviceName, userDetail, userName } from "./profile.js";

let { list, siteKey, onclose, onadded } = $props();

const holds = HOLDS[list.holds] ? list.holds : "user";
const conf = HOLDS[holds];
const COPY = {
  user: [
    "Search by email or paste an account hash",
    "Account hashes are 16 hex characters.",
  ],
  device: ["Search or paste a pawprint", "Pawprints are 16 hex characters."],
  ip: ["Search or paste an IP", "That isn't a valid IPv4 or IPv6 address."],
};
const [placeholder, invalidText] = COPY[holds];

let query = $state("");
let results = $state([]);
let names = $state({});
let searching = $state(false);
let picked = $state([]);
let note = $state("");
let ttl = $state("0");
let saving = $state(false);
let error = $state("");
let seq = 0;
let typing;

const valid = (v) =>
  holds === "ip"
    ? /^[\d.]+$/.test(v)
      ? /^(\d{1,3}\.){3}\d{1,3}$/.test(v)
      : /^[0-9a-f:.]+$/i.test(v) && v.includes(":")
    : /^[0-9a-f]{16}$/i.test(v);

const raw = $derived(query.trim().toLowerCase());
const pasted = $derived(
  raw && valid(raw) && !results.some((r) => r.v === raw) ? raw : null,
);

async function search(value) {
  const my = ++seq;
  if (!value) {
    results = [];
    searching = false;
    return;
  }
  searching = true;
  const res = await api(
    "GET",
    `/keys/${siteKey}/entities/${holds}${qs({ search: value, range: "90d", limit: 6 })}`,
  );
  if (my !== seq) return;
  searching = false;
  results = res?.rows ?? [];
  names = { ...names, ...(res?.labels ?? {}) };
}

const onInput = (value) => {
  query = value;
  error = "";
  clearTimeout(typing);
  typing = setTimeout(() => search(value.trim()), 200);
};

const label = (v) =>
  holds === "user" ? userName(names[v], v) : v.slice(0, 16);

const toggle = (v, row) => {
  if (picked.some((p) => p.v === v)) picked = picked.filter((p) => p.v !== v);
  else picked = [...picked, { v, row }];
};

async function add() {
  const values = picked.length
    ? picked.map((p) => p.v)
    : pasted
      ? [pasted]
      : [];
  if (!values.length) {
    error = raw ? invalidText : `Pick at least one ${conf.noun[0]}.`;
    document.getElementById("listAddSearch")?.focus();
    return;
  }
  saving = true;
  const res = await api("POST", `/lists/${list.id}/items`, {
    items: values.map((value) => ({
      kind: conf.entry,
      value,
      ttl: Number(ttl),
      ...(note.trim() && { note: note.trim() }),
    })),
  });
  saving = false;
  if (!res?.success) {
    toast(res?.error || `Couldn't add to ${list.name}`, "error");
    return;
  }
  if (res.rejected?.length) {
    error = invalidText;
    return;
  }
  toast(
    values.length === 1
      ? `Added ${label(values[0])} to ${list.name}`
      : `Added ${values.length} ${conf.noun[1]} to ${list.name}`,
  );
  onadded?.();
  onclose();
}
</script>

<Dialog title="Add {conf.noun[1]} to {list.name}" {onclose}>
  <Field label="Find {conf.noun[1]}" for="listAddSearch" error={error}>
    <div class="relative">
      <Icon name="search" size={14} class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint-foreground" />
      <Input id="listAddSearch" type="search" class="ps-8" autocomplete="off" {placeholder} value={query} invalid={!!error} aria-describedby={error ? "listAddSearch-error" : undefined} oninput={(e) => onInput(e.currentTarget.value)} />
    </div>
  </Field>
  {#if picked.length || results.length || pasted || (raw && !searching)}
    <ul class="-mx-2 -mt-2 flex max-h-64 flex-col overflow-y-auto" aria-label="Matching {conf.noun[1]}">
      {#each picked.filter((p) => !results.some((r) => r.v === p.v)) as p (p.v)}
        {@render option(p.v, p.row)}
      {/each}
      {#each results as row (row.v)}
        {@render option(row.v, row)}
      {/each}
      {#if pasted && !picked.some((p) => p.v === pasted)}
        <li class="flex h-10 items-center gap-2.5 px-2 text-[13px] text-muted-foreground">
          <Icon name="plus" size={14} />
          <span class="min-w-0 truncate">Add <span class="text-foreground tabular-nums">{pasted}</span> even though this key hasn't seen it in 90 days</span>
        </li>
      {:else if raw && !searching && !results.length && !picked.length}
        <li class="px-2 py-2 text-[13px] text-muted-foreground">No {conf.noun[1]} on this key match "{raw}" in the past 90 days. Paste the full {holds === "ip" ? "address" : holds === "device" ? "pawprint" : "hash"} to add it anyway.</li>
      {/if}
    </ul>
  {/if}
  <Field label="Note" for="listAddNote" optional>
    <Input id="listAddNote" maxlength={200} placeholder="Why it's on the list" bind:value={note} />
  </Field>
  <Field label="Remove after" for="listAddTtl">
    <Select id="listAddTtl" class="w-full" bind:value={ttl} options={TTL_OPTIONS.map(([v, l]) => [String(v), l])} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" loading={saving} onclick={add}>{picked.length > 1 ? `Add ${picked.length} ${conf.noun[1]}` : `Add ${conf.noun[0]}`}</Button>
  {/snippet}
</Dialog>

{#snippet option(v, row)}
  {@const on = picked.some((p) => p.v === v)}
  {@const l = row?.latest ?? {}}
  {@const already = row?.lists?.some((x) => x.id === list.id)}
  <li>
    <label class="trail flex h-11 min-w-0 items-center gap-2.5 rounded-md px-2 text-[13px] transition-[background-color] duration-100 {already ? 'text-muted-foreground' : 'cursor-pointer [@media(hover:hover)]:hover:bg-muted'}">
      <input type="checkbox" class="size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-default" checked={on || already} disabled={already} onchange={() => toggle(v, row)} />
      {#if holds === "user"}<Avatar text={names[v]} account={v} />{/if}
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate {holds === 'user' && names[v] ? '' : 'tabular-nums'}">{holds === "device" ? pawName(v) : label(v)}</span>
        <span class="truncate text-xs text-muted-foreground tabular-nums">{holds === "ip" ? (l.org || "Unknown network") : holds === "device" ? deviceName(l) : (userDetail(names[v], v) ?? (names[v] ? "User" : "No email synced"))}</span>
      </span>
      {#if already}<span class="shrink-0 text-xs text-muted-foreground">On this list</span>{:else if row?.last}<span class="shrink-0 text-xs text-muted-foreground">{ago(row.last)}</span>{/if}
    </label>
  </li>
{/snippet}
