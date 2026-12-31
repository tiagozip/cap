<script>
import {
  Button,
  Dialog,
  DurationPicker,
  Segmented,
  toast,
} from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { fetchRules, loadCatalog } from "../../lib/catalog.svelte.js";
import { nf } from "../../lib/locale.js";
import { app, projectOf } from "../../lib/state.svelte.js";
import { DURATIONS, expiresText } from "../accounts/blocking.svelte.js";
import { addRule, blockRule, dropRule } from "./bots.js";

let {
  bot,
  siteKey,
  long = "in the last 30 days",
  range = "30d",
  custom = null,
  onchange,
  onclose,
} = $props();

const project = $derived(projectOf(siteKey));
const keys = $derived(project?.keys.map((k) => k.siteKey) ?? [siteKey]);
const nameOf = (sk) => app.keys.find((k) => k.siteKey === sk)?.name;
const keyName = $derived(nameOf(siteKey) ?? "This key");

let open = $state(true);
$effect(() => {
  if (open) return;
  const timer = setTimeout(onclose, 150);
  return () => clearTimeout(timer);
});
let scope = $state("key");
let duration = $state("forever");
let busy = $state(false);
let error = $state("");
let editor = $state.raw(null);
let found = $state.raw(null);

const seen = $derived(bot.n == null ? found : bot);
const targets = $derived(scope === "project" ? keys : [siteKey]);
const count = $derived.by(() => {
  if (!seen) return "";
  const n = nf.format(seen.n);
  const attempts = seen.n === 1 ? "attempt" : "attempts";
  if (!seen.passed)
    return `${keyName} let in none of its ${n} ${attempts} ${long}.`;
  return seen.passed === seen.n
    ? `${keyName} let in ${seen.n === 1 ? "its only attempt" : `all ${n} of its attempts`} ${long}.`
    : `${keyName} let in ${nf.format(seen.passed)} of its ${n} ${attempts} ${long}.`;
});

if (bot.n == null)
  api("GET", `/keys/${siteKey}/bots${qs({ range })}`).then((res) => {
    found = res?.bots?.find((b) => b.id === bot.id) ?? null;
  });

const draft = () => blockRule(bot, Number(duration) || null);

const save = async (rule) => {
  const { name } = bot;
  const tell = onchange;
  const { added, failed } = await addRule(targets, rule);
  if (!added.length) return { error: failed[0].error };
  const where =
    added.length > 1
      ? `${added.length === keys.length ? "every key" : `${added.length} keys`} in ${project.name}`
      : (nameOf(added[0].siteKey) ?? "this key");
  const blocks = rule.action === "block";
  toast.success(
    blocks ? `Blocked ${name} on ${where}` : `Added the rule to ${where}`,
    {
      ...(rule.expires && {
        description: `Lasts ${expiresText({ expiresAt: rule.expires })}`,
      }),
      ...(failed.length && {
        description: `Couldn't add the rule to ${failed.map((f) => nameOf(f.siteKey) ?? f.siteKey).join(", ")}: ${failed[0].error}`,
      }),
      action: {
        label: "Undo",
        run: async () => {
          const left = await dropRule(added);
          if (left.length)
            toast.error(
              `Couldn't remove the rule from ${left.map((f) => nameOf(f.siteKey) ?? f.siteKey).join(", ")}: ${left[0].error}`,
            );
          else toast.success(blocks ? `Unblocked ${name}` : "Removed the rule");
          tell?.(false);
        },
      },
    },
  );
  tell?.(blocks);
  return { success: true };
};

const block = async () => {
  if (busy) return;
  busy = true;
  error = "";
  const res = await save(draft());
  busy = false;
  if (res.error) error = res.error;
  else open = false;
};

let editorParts = null;
const fetchEditor = () => {
  editorParts ??= Promise.all([
    import("../rules/RuleEditor.svelte").catch(() => null),
    fetchRules(siteKey),
    api("GET", `/lists?project=${siteKey}`),
    loadCatalog(),
  ]);
  return editorParts;
};

const edit = async () => {
  if (busy) return;
  busy = true;
  error = "";
  const [RuleEditor, rules, lists] = await fetchEditor();
  busy = false;
  if (!RuleEditor || !Array.isArray(rules)) {
    editorParts = null;
    error = "Couldn't open the rule editor, try again";
    return;
  }
  editor = {
    View: RuleEditor.default,
    rules: rules.map(({ stage, ...rule }) => rule),
    lists: Array.isArray(lists) ? lists : [],
  };
};
</script>

{#if editor}
  <editor.View rule={draft()} bot={{ id: bot.id, range, custom }} editing={false} others={editor.rules} lists={editor.lists} onsave={save} {onclose} />
{:else}
  <Dialog bind:open title="Block {bot.name}" description={count || undefined}>
    {#if keys.length > 1}
      <div class="flex flex-col gap-1.5">
        <span class="text-sm font-medium">Block on</span>
        <Segmented label="Block on" class="w-full" bind:value={scope} options={[["key", "This key"], ["project", `Every key in ${project.name}`]]} />
      </div>
    {/if}
    <div class="flex flex-col gap-1.5">
      <span class="text-sm font-medium">For</span>
      <DurationPicker as="segmented" label="How long" size="sm" class="w-full" bind:value={duration} options={DURATIONS} />
    </div>
    {#if error}<p class="text-sm text-destructive" role="alert">{error}</p>{/if}
    {#snippet footer()}
      <Button variant="ghost" class="sm:me-auto" disabled={busy} onpointerenter={fetchEditor} onfocus={fetchEditor} onclick={edit}>Edit rule</Button>
      <Button variant="ghost" onclick={() => (open = false)}>Cancel</Button>
      <Button variant="primary" aria-busy={busy} onclick={block}>Block</Button>
    {/snippet}
  </Dialog>
{/if}
