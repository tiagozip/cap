<script>
import {
  Button,
  Checkbox,
  Dialog,
  DurationPicker,
  Field,
  Input,
  Segmented,
  Textarea,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { nf } from "../../lib/locale.js";
import { unfold } from "../../polish/settings-c/motion.js";
import {
  applyBlocks,
  DURATIONS,
  parseTargets,
  secondsLeft,
  TARGET_KINDS,
  TARGET_NOUNS,
} from "./blocking.svelte.js";
import { pooled } from "./selection.js";

let { request, onclose } = $props();

const SHOWN = 100;
const NOUNS = {
  user: ["user", "users"],
  device: ["device", "devices"],
  ip: ["IP", "IPs"],
};
const bulk = !!request.filter;
const paste = !!request.paste;
const noun = NOUNS[request.entity] ?? ["entry", "entries"];
const onlyIps =
  request.entity === "ip" ||
  (request.targets?.length &&
    request.targets.every((t) => t.kind === "ip" || t.kind === "cidr"));

let open = $state(true);
const ACTIONS = [
  ["block", "Block"],
  ["challenge", "Ask for a code"],
  ...(bulk || paste ? [] : [["allow", "Mark safe"]]),
];
let action = $state(
  ACTIONS.some(([id]) => id === request.action) ? request.action : "block",
);
const current = request.block;
const IP_TIME = "86400";
let picked = $state(current ? (current.expiresAt ? "keep" : "forever") : null);
const duration = $derived(
  picked ?? (onlyIps && action !== "allow" ? IP_TIME : "forever"),
);
const linked = $state({ device: false, ip: false });
let ipPicked = $state(null);
const ipTime = $derived(ipPicked ?? (action === "allow" ? "forever" : IP_TIME));
let note = $state(current?.note ?? request.note ?? "");
let text = $state("");
let saving = $state(false);
let error = $state("");
let preview = $state(null);
let previewError = $state("");

const parsed = $derived(paste ? parseTargets(text, request.fallback) : []);
const good = $derived(parsed.filter((t) => t.kind));
const bad = $derived(parsed.filter((t) => !t.kind));
const shown = $derived(
  parsed.length > SHOWN ? [...bad, ...good].slice(0, SHOWN) : parsed,
);
const kinds = $derived(
  Object.entries(
    good.reduce((acc, t) => {
      acc[t.kind] = (acc[t.kind] ?? 0) + 1;
      return acc;
    }, {}),
  ),
);

let found = $state.raw(
  request.gather
    ? null
    : { targets: request.targets, summary: request.summary },
);
const chosen = $derived(
  found?.targets.filter((t) => !request.linked || (linked[t.kind] ?? true)),
);
const extras = $derived(
  ["device", "ip"]
    .map((kind) => [
      kind,
      request.linked
        ? (found?.targets.filter((t) => t.kind === kind).length ?? 0)
        : 0,
    ])
    .filter(([, n]) => n),
);
const secondsOf = (length) => (length === "forever" ? null : Number(length));
let gatherError = $state("");
const gather = async () => {
  gatherError = "";
  found = (await request.gather()) ?? null;
  if (!found) gatherError = `Couldn't load who is in ${request.name}.`;
};
if (request.gather) gather();

const scope = () => ({
  filter: request.filter,
  entity: request.entity,
  range: request.range,
});

if (bulk)
  api("POST", `/keys/${request.siteKey}/blocks`, {
    action: "block",
    ...scope(),
    dryRun: true,
  }).then((r) => {
    if (!r || r.error) {
      previewError = r?.error || `Couldn't count the ${noun[1]} in this view`;
      return;
    }
    preview = r;
  });

const count = $derived(
  bulk
    ? (preview?.count ?? null)
    : paste
      ? good.length
      : (chosen?.length ?? null),
);
const who = $derived(
  bulk
    ? count == null
      ? `every ${noun[0]} in this view`
      : `${nf.format(count)} ${count === 1 ? noun[0] : noun[1]}`
    : paste
      ? `${nf.format(good.length)} ${good.length === 1 ? "entry" : "entries"}`
      : (request.name ??
        `${nf.format(count)} ${count === 1 ? "entry" : "entries"}`),
);
const subject = $derived(
  paste
    ? "a pasted list"
    : bulk
      ? (request.name ?? `every ${noun[0]} in this view`)
      : (request.name ?? who),
);
const many = $derived(paste || bulk || !!request.gather || count > 1);
const title = $derived(
  {
    challenge: `Ask ${subject} for a code`,
    allow: `Mark ${subject} safe`,
  }[action] ?? `Block ${subject}`,
);
const confirmText = $derived(
  {
    challenge: many ? `Ask ${who} for a code` : "Ask for a code",
    allow: many ? `Mark ${who} safe` : "Mark safe",
  }[action] ?? (many ? `Block ${who}` : "Block"),
);
const effect = $derived(
  {
    challenge: "Cap asks for a code at their next login or signup.",
    allow:
      "Cap lets their logins and signups through on every key in the project, ahead of your other account rules.",
  }[action] ??
    "Cap blocks their logins, signups and other account events on every key in the project.",
);

const sampleText = (s) =>
  typeof s === "string" ? s : (s.label ?? s.value ?? "");

async function submit() {
  if (paste && !good.length) {
    error = text.trim()
      ? "None of these look like an email, user id, IP or IP range."
      : "Paste at least one email, user id, IP or IP range.";
    document.getElementById("blockPaste")?.focus();
    return;
  }
  if (bulk && count === 0) {
    error = `No ${noun[1]} in this view to block.`;
    return;
  }
  if (!found && !paste && !bulk) return gather();
  saving = true;
  const pasted = paste
    ? await pooled(good, async ({ kind, value }) => {
        if (
          !["user", "device"].includes(kind) ||
          !/^[0-9a-f]{6,15}$/i.test(value)
        )
          return { kind, value };
        const found = await Promise.all(
          ["user", "device"].map((k) =>
            api(
              "GET",
              `/keys/${request.siteKey}/entities/${k}?range=90d&limit=2&search=${encodeURIComponent(value)}`,
            ).then((r) =>
              (r?.rows ?? []).map((row) => ({ kind: k, value: row.v })),
            ),
          ),
        );
        const hits = found.flat();
        return hits.length === 1 ? hits[0] : { kind, value };
      })
    : [];
  const body = {
    action,
    ...(bulk
      ? scope()
      : {
          targets: paste
            ? pasted
            : request.linked
              ? chosen.map((t) =>
                  t.kind === "ip" ? { ...t, expires: secondsOf(ipTime) } : t,
                )
              : chosen,
        }),
    expires: duration === "keep" ? secondsLeft(current) : secondsOf(duration),
    ...(note.trim() && { note: note.trim() }),
  };
  const r = await applyBlocks(request.siteKey, body, {
    name: paste ? undefined : bulk ? who : request.name,
    onapplied: request.onapplied,
  });
  saving = false;
  if (r) open = false;
}
</script>

<Dialog bind:open {title} description={effect} {onclose}>
  {#if paste}
    <Field label="Emails, user ids, IPs or IP ranges" for="blockPaste" error={error}>
      <Textarea id="blockPaste" rows={5} class="text-sm" placeholder={"ana@example.com\n203.0.113.7\n198.51.100.0/24"} bind:value={text} invalid={!!error} aria-describedby={error ? "blockPaste-error" : "blockPasteHelp"} oninput={() => (error = "")} />
    </Field>
    {#if parsed.length}
      <div class="-mt-2 flex flex-col gap-2" id="blockPasteHelp" in:unfold>
        <p class="text-[13px] text-muted-foreground tabular-nums" role="status">
          {kinds.map(([k, n]) => `${nf.format(n)} ${TARGET_NOUNS[k][n === 1 ? 0 : 1]}`).join(", ") || "Nothing to block yet"}{bad.length ? `, ${nf.format(bad.length)} not recognized` : ""}
        </p>
        <ul class="flex max-h-40 flex-col overflow-y-auto rounded-md border border-border text-[13px]" aria-label="How each line was read">
          {#each shown as t (`${t.kind}:${t.value}`)}
            <li class="flex h-8 shrink-0 items-center gap-3 border-b border-border px-2.5 last:border-b-0">
              <span class="min-w-0 flex-1 truncate tabular-nums {t.kind ? '' : 'text-muted-foreground line-through'}" title={t.value}>{t.value}</span>
              <span class="shrink-0 text-xs {t.kind ? 'text-muted-foreground' : 'text-destructive'}">{t.kind ? TARGET_KINDS[t.kind] : "Not recognized"}</span>
            </li>
          {/each}
          {#if parsed.length > SHOWN}<li class="flex h-8 shrink-0 items-center px-2.5 text-muted-foreground tabular-nums">and {nf.format(parsed.length - SHOWN)} more</li>{/if}
        </ul>
      </div>
    {:else}
      <p class="-mt-2 text-[13px] text-pretty text-muted-foreground" id="blockPasteHelp">One per line or separated by commas. Anything that isn't an email, IP or range is read as {request.fallback === "device" ? "a device" : "your site's user id or a user hash"}, and the 8-character ids shown in tables work too.</p>
    {/if}
  {/if}

  {#if bulk}
    <div class="flex flex-col gap-2 text-[13px]" role="status">
      {#if previewError}
        <p class="text-destructive">{previewError}</p>
      {:else if !preview}
        <p class="text-muted-foreground">{noun[1].replace(/^./, (c) => c.toUpperCase())} that match {request.within ?? "the filters and range in this view"}.</p>
      {:else}
        <p class="text-pretty">
          <span class="font-medium tabular-nums">{nf.format(preview.count)} {preview.count === 1 ? noun[0] : noun[1]}</span>
          <span class="text-muted-foreground">match {request.within ?? "the filters and range in this view"}{preview.capped || preview.count >= 10000 ? ". Cap blocks at most 10,000 at once." : "."}</span>
        </p>
        {#if preview.sample?.length}
          <ul class="flex flex-col rounded-md border border-border" aria-label="Some of the {noun[1]} that match">
            {#each preview.sample.slice(0, 5) as s, i (i)}
              <li class="flex h-8 items-center border-b border-border px-2.5 last:border-b-0">
                <span class="min-w-0 truncate tabular-nums" title={sampleText(s)}>{sampleText(s)}</span>
              </li>
            {/each}
            {#if preview.count > 5}
              <li class="flex h-8 items-center px-2.5 text-muted-foreground tabular-nums">and {nf.format(preview.count - Math.min(5, preview.sample.length))} more</li>
            {/if}
          </ul>
        {/if}
      {/if}
      {#if error}<p class="text-destructive" role="alert">{error}</p>{/if}
    </div>
  {/if}

  {#if request.items?.length > 1}
    <ul class="flex max-h-44 flex-col overflow-y-auto rounded-md border border-border text-[13px]" aria-label="Selected {noun[1]}">
      {#each request.items.slice(0, 6) as item, i (i)}
        <li class="flex h-8 shrink-0 items-center border-b border-border px-2.5 last:border-b-0">
          <span class="min-w-0 truncate tabular-nums" title={item}>{item}</span>
        </li>
      {/each}
      {#if request.items.length > 6}
        <li class="flex h-8 shrink-0 items-center px-2.5 text-muted-foreground tabular-nums">and {nf.format(request.items.length - 6)} more</li>
      {/if}
    </ul>
  {/if}

  {#if gatherError}
    <p class="min-h-5 text-[13px] text-destructive" role="alert">{gatherError}</p>
  {:else if found?.summary}
    <p class="min-h-5 text-[13px] text-pretty tabular-nums" role="status">{found?.summary ?? ""}</p>
  {/if}

  <div class="flex flex-col gap-1.5">
    <span class="text-sm font-medium">Action</span>
    <Segmented label="Action" bind:value={action} options={ACTIONS} />
  </div>
  <div class="flex flex-col gap-1.5">
    <span class="text-sm font-medium">For</span>
    <DurationPicker as="segmented" label="How long" size="sm" bind:value={() => duration, (v) => (picked = v)} options={current?.expiresAt ? [["keep", "Keep"], ...DURATIONS] : DURATIONS} />
  </div>
  {#if extras.length}
    <div class="flex flex-col gap-2" in:unfold>
      <span class="text-sm font-medium">Also apply to</span>
      {#each extras as [kind, n] (kind)}
        <label class="flex w-fit cursor-pointer items-center gap-2 text-sm tabular-nums"><Checkbox label="{nf.format(n)} {NOUNS[kind][n === 1 ? 0 : 1]}" bind:checked={linked[kind]} />{nf.format(n)} {NOUNS[kind][n === 1 ? 0 : 1]}</label>
      {/each}
      {#if linked.ip}
        <div transition:unfold><DurationPicker as="segmented" label="How long for the {NOUNS.ip[1]}" size="sm" bind:value={() => ipTime, (v) => (ipPicked = v)} options={DURATIONS} /></div>
      {/if}
    </div>
  {/if}
  <Field label="Note" for="blockNote" optional>
    <Input id="blockNote" maxlength={200} placeholder="Why, for whoever looks next" bind:value={note} />
  </Field>

  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>Cancel</Button>
    <Button variant={action === "block" ? "danger" : "primary"} disabled={saving || (bulk && !preview && !previewError) || (!!request.gather && !found && !gatherError)} onclick={submit}>{gatherError ? "Try again" : confirmText}</Button>
  {/snippet}
</Dialog>
