<script>
import { Button, DurationItems, Menu } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { api } from "../../lib/api.js";
import { unitsFrom } from "../../lib/duration.js";
import { minuteFmt } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { app } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";

let { siteKey, until = $bindable(null) } = $props();

const OPTIONS = [1, 8, 24].map((h) => [
  String(h * 3600),
  `${h} ${h === 1 ? "hour" : "hours"}`,
]);

let busy = $state(false);

const remember = (value) => {
  until = value;
  if (app.key?.siteKey === siteKey) app.key.strictUntil = value;
};

$effect(() => {
  if (!until) return;
  const timer = setTimeout(() => remember(null), until - Date.now());
  return () => clearTimeout(timer);
});

const start = async (hours) => {
  busy = true;
  const was = until;
  remember(Date.now() + hours * 3_600_000);
  const res = await api("PUT", `/keys/${siteKey}/strict`, { hours });
  busy = false;
  if (!res?.success) {
    remember(was);
    toast(res?.error || "Couldn't turn on Strict", "error");
    return;
  }
  remember(res.strictUntil);
};

const end = async () => {
  busy = true;
  const was = until;
  remember(null);
  const res = await api("DELETE", `/keys/${siteKey}/strict`);
  busy = false;
  if (!res?.success) {
    remember(was);
    toast(res?.error || "Couldn't end Strict", "error");
    return;
  }
  toast("Back to your saved settings");
};

const endsAt = $derived.by(() => {
  if (!until) return "";
  const at = new Date(until);
  const time = minuteFmt.format(at);
  return at.toDateString() === new Date().toDateString()
    ? time
    : `${at.toLocaleDateString(locale, { weekday: "long" })} ${time}`;
});
</script>

{#if until}
  <div class="flex items-center gap-3 text-sm">
    <span role="status" class="font-medium text-warning-ink tabular-nums">Strict until {endsAt}</span>
    <Button size="sm" loading={busy} onclick={end}>End now</Button>
  </div>
{:else}
  <Menu width="w-36">
    {#snippet trigger(props)}<Button {...props} size="sm" variant="ghost" class="-me-2.5" loading={busy}>Strict for<Icon name="down" size={14} class="text-muted-foreground" /></Button>{/snippet}
    <DurationItems options={OPTIONS} title="Use Strict for" verb="Use Strict" units={unitsFrom(3600)} onpick={(seconds) => start(seconds / 3600)} />
  </Menu>
{/if}
