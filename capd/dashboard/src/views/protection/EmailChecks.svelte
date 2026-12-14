<script>
import {
  Button,
  Segmented,
  Select,
  Skeleton,
  Switch,
  Textarea,
} from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import {
  app,
  openEvents,
  pageHref,
  projectOf,
} from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";

const key = app.key;
const fraudList = pageHref(
  `/keys/${key.siteKey}/lists/frd_${projectOf(key.siteKey)?.id ?? key.siteKey}`,
);

const CLASSES = [
  ["disposable", "Temporary", "x7k2@mailinator.com", "challenge"],
  ["relay", "Relay or masked", "fox.42@duck.com", "flag"],
  ["subaddress", "Plus tag or dots", "user+shop@gmail.com", "off"],
  [
    "alias",
    "Mailbox already used",
    "j.ane@gmail.com after jane@gmail.com",
    "challenge",
  ],
  ["generated", "Looks generated", "xkqzvbw91@gmail.com", "flag"],
  ["invalid", "Invalid", "jane..doe@mail.com", "flag"],
  ["unreachable", "No mail server", "jane@gone-startup.io", "flag"],
  [
    "fraudulent",
    "Fraudulent domain",
    "Domains with mostly bad signups",
    "challenge",
  ],
  ["lowQuality", "Role or low quality", "noreply@acme.com", "flag"],
];

const ACTIONS = [
  ["off", "Allow"],
  ["flag", "Flag"],
  ["challenge", "Ask for a code"],
  ["block", "Block"],
];

const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

const fromConfig = (e = {}) => ({
  ...Object.fromEntries(
    CLASSES.map(([id, , , fallback]) => [
      id,
      ACTIONS.some(([a]) => a === e[id]) ? e[id] : fallback,
    ]),
  ),
  allow: (e.allowDomains ?? []).join("\n"),
  block: (e.blockDomains ?? []).join("\n"),
  aliasWindow: ["24h", "7d", "30d"].includes(e.aliasWindow)
    ? e.aliasWindow
    : "24h",
  onLogin: e.onLogin === true,
});

const domains = (text) => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .map((d) => d.trim().toLowerCase().replace(/^.*@/, "").replace(/\.$/, ""))
      .filter(Boolean),
  ),
];

const toPatch = (f) => ({
  ...Object.fromEntries(CLASSES.map(([id]) => [id, f[id]])),
  allowDomains: domains(f.allow),
  blockDomains: domains(f.block),
  aliasWindow: f.aliasWindow,
  onLogin: f.onLogin,
});

let saved = $state(fromConfig(key.config?.account?.email));
let form = $state(fromConfig(key.config?.account?.email));
let saving = $state(false);
let counts = $state(null);
let countsFailed = $state(false);

api(
  "GET",
  `/keys/${key.siteKey}/analytics/top${qs({ range: "7d", dims: "flag", f: "action:signup", limit: 100 })}`,
).then(
  (top) => {
    countsFailed = !!top?.error;
    counts = Object.fromEntries(
      (top?.flag ?? [])
        .filter((r) => r.value?.startsWith("email:"))
        .map((r) => [r.value.slice(6), r.n]),
    );
  },
  () => {
    countsFailed = true;
    counts = {};
  },
);

const dirty = $derived(
  JSON.stringify(toPatch(form)) !== JSON.stringify(toPatch(saved)),
);
const badAllow = $derived(domains(form.allow).find((d) => !DOMAIN.test(d)));
const badBlock = $derived(domains(form.block).find((d) => !DOMAIN.test(d)));

async function save() {
  if (badAllow || badBlock) {
    document.getElementById(badAllow ? "emailAllow" : "emailBlock")?.focus();
    return;
  }
  saving = true;
  const email = toPatch($state.snapshot(form));
  const res = await api("PUT", `/keys/${key.siteKey}/config`, {
    account: { email },
  });
  saving = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't save the email checks", "error");
    return;
  }
  if (app.key?.siteKey === key.siteKey)
    app.key.config = {
      ...app.key.config,
      account: { ...app.key.config?.account, email },
    };
  saved = fromConfig(email);
  form = fromConfig(email);
  toast("Email checks saved");
}
</script>

<div class="@container flex min-w-0 flex-col">
  <div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-border px-4 py-2 text-xs text-muted-foreground @lg:grid-cols-[minmax(0,1fr)_6.5rem_9rem]">
    <span>Kind</span>
    <span class="text-right @max-lg:hidden">Signups, 7 days</span>
    <span>Action</span>
  </div>
  <Skeleton data={counts} sample={{}} label="Loading email checks">
    {#snippet children(seen)}
      <ul class="flex flex-col divide-y divide-border">
        {#each CLASSES as [id, label, example] (id)}
          <li class="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-1.5 @lg:grid-cols-[minmax(0,1fr)_6.5rem_9rem]">
            <span class="flex min-w-0 flex-col text-sm">
              <span class="flex flex-wrap items-baseline gap-x-2">{label}{#if form[id] !== saved[id]}<span class="text-xs text-muted-foreground">Changed</span>{:else if seen[id]}<span class="text-xs whitespace-nowrap text-muted-foreground tabular-nums @lg:hidden">{compact(seen[id])} in 7 days</span>{/if}</span>
              {#if id === "fraudulent"}
                <a href={fraudList} class="min-w-0 rounded-sm text-xs text-muted-foreground underline decoration-muted-foreground/50 underline-offset-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">Domains this project learned or you added</a>
              {:else}
                <span class="min-w-0 truncate text-xs text-muted-foreground" title={example}>{example}</span>
              {/if}
            </span>
            <span class="text-right text-sm @max-lg:hidden">
              {#if seen[id]}
                <button
                  type="button"
                  class="inline-flex min-h-6 cursor-pointer items-center rounded-sm tabular-nums underline decoration-muted-foreground/50 decoration-dotted underline-offset-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-solid"
                  aria-label="Show {compact(seen[id])} signups matching {label.toLowerCase()}"
                  onclick={() => openEvents([`flag:email:${id}`, "action:signup"])}
                >
                  {compact(seen[id])}
                </button>
              {:else if countsFailed}
                <span class="text-faint-foreground" title="Couldn't load signup counts">–</span>
              {:else}
                <span class="text-faint-foreground tabular-nums">0</span>
              {/if}
            </span>
            <span class="flex justify-end">
              <Select size="sm" class="w-36 @max-lg:w-32 {form[id] === 'block' ? 'text-destructive' : ''}" aria-label="What to do with {label.toLowerCase()} addresses" options={ACTIONS} bind:value={form[id]} />
            </span>
          </li>
        {/each}
      </ul>
    {/snippet}
  </Skeleton>
  <div class="@container/foot border-t border-border"><div class="grid @3xl/foot:grid-cols-2">
    <div class="flex min-h-12 items-center justify-between gap-4 border-border px-4 py-2 @max-md/foot:flex-col @max-md/foot:items-start @max-md/foot:gap-2 @max-md/foot:py-3 @3xl/foot:border-e">
      <span class="flex min-w-0 flex-col">
        <span class="text-sm whitespace-nowrap">Alias window</span>
        <span class="text-xs text-pretty text-muted-foreground">How far back Mailbox already used looks.</span>
      </span>
      <Segmented
        size="sm"
        label="Alias window"
        options={[
          ["24h", "24 hours"],
          ["7d", "7 days"],
          ["30d", "30 days"],
        ]}
        bind:value={form.aliasWindow}
      />
    </div>
    <label class="flex min-h-12 cursor-pointer items-center justify-between gap-4 border-border px-4 py-2 @max-3xl/foot:border-t" for="emailOnLogin">
      <span class="flex min-w-0 flex-col">
        <span class="text-sm">Also check logins</span>
        <span class="text-xs text-pretty text-muted-foreground">Act on sign-ins as well as signups.</span>
      </span>
      <Switch id="emailOnLogin" label="Also check logins" bind:checked={form.onLogin} />
    </label>
    <div class="flex min-w-0 flex-col gap-1.5 border-t border-border px-4 py-4 @3xl/foot:border-e">
      <label for="emailAllow" class="text-sm">Allowed domains</label>
      <Textarea
        id="emailAllow"
        rows="3"
        class="min-h-20 text-sm"
        spellcheck="false"
        autocomplete="off"
        placeholder="For example acme.com"
        invalid={!!badAllow}
        aria-describedby="emailAllowHint"
        bind:value={form.allow}
      />
      <span id="emailAllowHint" class="text-xs {badAllow ? 'text-destructive' : 'text-muted-foreground'}">
        {badAllow ? `${badAllow} isn't a domain.` : "Skip every email check, subdomains included."}
      </span>
    </div>
    <div class="flex min-w-0 flex-col gap-1.5 border-t border-border px-4 py-4">
      <label for="emailBlock" class="text-sm">Treat as temporary</label>
      <Textarea
        id="emailBlock"
        rows="3"
        class="min-h-20 text-sm"
        spellcheck="false"
        autocomplete="off"
        placeholder="For example rotating-temp.net"
        invalid={!!badBlock}
        aria-describedby="emailBlockHint"
        bind:value={form.block}
      />
      <span id="emailBlockHint" class="text-xs {badBlock ? 'text-destructive' : 'text-muted-foreground'}">
        {badBlock ? `${badBlock} isn't a domain.` : "These domains get the Temporary action."}
      </span>
    </div>
  </div></div>
  {#if dirty}
    <div class="flex min-h-12 items-center justify-end gap-2 border-t border-border px-4 py-2" role="status">
      <span class="me-auto text-sm text-muted-foreground">Unsaved changes</span>
      <Button variant="ghost" size="sm" onclick={() => (form = fromConfig(key.config?.account?.email))}>Discard</Button>
      <Button variant="primary" size="sm" loading={saving} onclick={save}>Save changes</Button>
    </div>
  {/if}
</div>
