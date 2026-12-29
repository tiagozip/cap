<script>
import { Button, Icon } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { offFor } from "../../lib/format.js";
import { app } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { pendingSetup } from "../../polish/first-run/setup.svelte.js";
import { remember } from "../../polish/settings-c/seen.js";

const notices = $derived(app.updates?.sidebar === false ? null : app.updates);
let busy = $state(false);
let dismissed = $state(null);
let starSeen = $state(true);

try {
  dismissed = localStorage.getItem("cap_dismissed_update");
  const first = Number(localStorage.getItem("cap_first_seen"));
  if (!first) localStorage.setItem("cap_first_seen", String(Date.now()));
  starSeen =
    !!localStorage.getItem("cap_star_seen") ||
    !first ||
    Date.now() - first < 7 * 86400000;
} catch {}

const hideStar = () => {
  starSeen = true;
  try {
    localStorage.setItem("cap_star_seen", "1");
  } catch {}
};

api("GET", "/settings/updates").then((r) => {
  if (r && "advisories" in r) app.updates = r;
});

const unwatched = $derived(
  notices && !notices.enabled && !notices.pausedUntil && !notices.lockedByEnv,
);
const since = $derived(offFor(notices?.off?.at));

const turnOn = async () => {
  busy = true;
  const r = await api("PUT", "/settings/update-check", { enabled: true });
  busy = false;
  if (!r?.success) {
    toast(r?.error || "Couldn't turn checks on", "error");
    return;
  }
  remember("/settings/update-check", r);
  app.updates = { ...app.updates, enabled: true, pausedUntil: null, off: null };
};

const updateWidget = async () => {
  busy = true;
  const r = await api("PUT", "/settings/assets", { autoUpdate: true });
  busy = false;
  if (!r?.success) {
    toast(r?.error || "Couldn't turn updates on", "error");
    return;
  }
  remember("/settings/assets", r.status);
  app.updates = { ...app.updates, widget: null };
};

const advisory = $derived(notices?.advisories?.[0] ?? null);
const widget = $derived(advisory ? null : (notices?.widget ?? null));
const update = $derived(
  !advisory &&
    !widget &&
    notices?.latest &&
    notices.latest.version !== dismissed
    ? notices.latest
    : null,
);
const star = $derived(
  !advisory &&
    !update &&
    !widget &&
    !unwatched &&
    !starSeen &&
    app.keys.length > 0 &&
    !pendingSetup(app.key?.siteKey),
);

const dismiss = () => {
  dismissed = update.version;
  try {
    localStorage.setItem("cap_dismissed_update", update.version);
  } catch {}
};
</script>

{#if unwatched}
  <div class="mb-2 flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[13px]" role="status">
    <div>
      <p class="font-medium text-pretty text-destructive tabular-nums">No security checks{since}</p>
      {#if notices.off?.by && notices.off.by !== "Dashboard"}<p class="truncate text-muted-foreground">Turned off by {notices.off.by}</p>{/if}
    </div>
    <Button size="sm" class="w-full" disabled={busy} onclick={turnOn}>Turn checks on</Button>
  </div>
{:else if advisory}
  <div class="mb-2 flex flex-col gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[13px]" role="status">
    <p class="flex items-center gap-1.5 font-medium text-destructive">
      <Icon name="shield" size={14} />
      {notices.advisories.length === 1 ? "Security fix available" : `${notices.advisories.length} security fixes available`}
    </p>
    <p class="text-pretty text-muted-foreground">
      {advisory.summary}. {advisory.fixedIn ? `Update to ${advisory.fixedIn} or later.` : `It affects capd ${notices.version}.`}
    </p>
    <a class="self-start text-foreground underline decoration-border underline-offset-4 [text-underline-position:from-font] [@media(hover:hover)]:hover:decoration-muted-foreground" href={advisory.url} target="_blank" rel="noopener">Read the advisory</a>
  </div>
{:else if widget}
  <div class="mb-2 flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[13px]" role="status">
    <div>
      <p class="font-medium text-pretty text-destructive tabular-nums">No widget updates{offFor(widget.since)}</p>
      <p class="text-pretty text-muted-foreground tabular-nums">{widget.newer ? `Your site is stuck on ${widget.version}. ${widget.newer} is out.` : `Your site stays on ${widget.version}, even if it has a flaw.`}</p>
    </div>
    <Button size="sm" class="w-full" disabled={busy} onclick={updateWidget}>Turn updates on</Button>
  </div>
{:else if update}
  <div class="mb-2 flex flex-col gap-1 rounded-lg border border-border bg-sidebar-accent/60 px-3 py-2.5 text-[13px]" role="status">
    <div class="flex items-start justify-between gap-2">
      <p class="font-medium">capd {update.version} is out</p>
      <button type="button" class="-me-1 -mt-0.5 grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-faint-foreground [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label="Dismiss update notice" onclick={dismiss}>
        <Icon name="x" size={13} />
      </button>
    </div>
    <p class="text-muted-foreground">You're on {notices.version}.</p>
    <a class="self-start text-foreground underline decoration-border underline-offset-4 [text-underline-position:from-font] [@media(hover:hover)]:hover:decoration-muted-foreground" href={update.url} target="_blank" rel="noopener">See what's new</a>
  </div>
{:else if star}
  <div class="star relative mb-2">
    <a
      class="trail touch flex h-10 w-full items-center gap-2.5 rounded-lg border border-border ps-2.5 pe-9 text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"
      href="https://github.com/tiagozip/cap"
      target="_blank"
      rel="noopener"
      onclick={hideStar}
    >
      <Icon name="github" size={16} />
      <span class="min-w-0 flex-1 truncate font-medium">Star Cap on GitHub</span>
    </a>
    <button
      type="button"
      class="absolute end-1.5 top-1/2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-faint-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground"
      aria-label="Hide the GitHub link"
      onclick={hideStar}
    >
      <Icon name="x" size={13} />
    </button>
  </div>
{/if}
