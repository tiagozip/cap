<script>
import { botMarks, botName } from "../../../../src/policy/bots.js";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import { Kbd } from "../../components/ui/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { edits } from "../../lib/me.svelte.js";
import Avatar from "../../views/accounts/Avatar.svelte";
import DeviceIcon from "../../views/accounts/DeviceIcon.svelte";
import { blockRule } from "../../views/bots/bots.js";
import Creature from "../../views/bots/Creature.svelte";
import NetworkLogo from "../../views/events/NetworkLogo.svelte";
import { BLOCK_NOUNS } from "./blocks.svelte.js";
import { SHORTENED } from "./rule-check.js";

let {
  event: e,
  siteKey,
  account = null,
  bot = null,
  botHeld = false,
  onbot,
  blocks,
  lateDevice = false,
  onrule,
  open = $bindable(null),
} = $props();

const ACTIONS = {
  block: ["Block", "B", "B", "ban", "text-destructive"],
  flag: ["Flag", "⇧F", "Shift+F", "flag", "text-warning-ink"],
  allow: ["Allow", "⇧A", "Shift+A", "check", "text-success-ink"],
};
const NOUNS = { ...BLOCK_NOUNS, cluster: "signal cluster" };
const KEYS = {
  cluster: "S",
  user: "U",
  device: "D",
  ip: "I",
  asn: "N",
  country: "C",
};

const targets = $derived(
  [
    bot && { type: "cluster", value: bot, name: botName(bot), field: "flag" },
    account && {
      type: "user",
      value: account,
      name: accountLabels[account] ?? "this user",
    },
    e.fp && {
      type: "device",
      value: e.fp,
      name: pawName(e.fp),
      field: "visitor",
    },
    e.ip && { type: "ip", value: e.ip, name: e.ip, field: "ip" },
    e.asn && {
      type: "asn",
      value: String(e.asn),
      name: e.asn_org || `AS${e.asn}`,
      field: "asn",
    },
    e.country && {
      type: "country",
      value: e.country,
      name: countryName(e.country) || e.country,
      field: "country",
    },
  ].filter(Boolean),
);
const choices = (action) =>
  targets.filter(
    (t) =>
      action === "block" ||
      (t.field &&
        !(t.type === "ip" && SHORTENED.test(t.value)) &&
        !(
          ["device", "cluster"].includes(t.type) &&
          action === "allow" &&
          lateDevice
        )),
  );
const run = (action, t) => {
  if (t.type === "cluster") {
    if (action === "block") return onbot();
    const { conditions } = blockRule({ name: t.name, marks: botMarks(bot) });
    return onrule({
      name: `${ACTIONS[action][0]} ${t.name}`,
      action,
      conditions,
    });
  }
  if (action === "block") return blocks.toggle(siteKey, t);
  onrule({
    name: `${ACTIONS[action][0]} ${t.name}`,
    action,
    conditions: [{ field: t.field, op: "eq", value: t.value }],
  });
};
const pick = (ev) => {
  if (!open || !edits("rules") || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const key = ev.key.toUpperCase();
  const target = choices(open).find((t) => KEYS[t.type] === key);
  if (!target) return;
  ev.preventDefault();
  ev.stopPropagation();
  const action = open;
  open = null;
  run(action, target);
};
</script>

<svelte:window onkeydowncapture={pick} />

{#each Object.keys(ACTIONS) as action (action)}
  {@const [verb, hint, keys, icon, tone] = ACTIONS[action]}
  {#if edits("rules") && choices(action).length}
    <Menu width="w-80" align="start" bind:open={() => open === action, (on) => (open = on ? action : null)}>
      {#snippet trigger(props)}
        <Button {...props} variant={action === "block" ? "primary" : "ghost"} size="sm" class="gap-1 px-2" aria-keyshortcuts={keys} aria-busy={action === "block" && blocks.saving}><Icon name={icon} size={15} class="max-sm:hidden {action === 'block' ? '' : tone}" />{verb}<Kbd size="sm" class="max-sm:hidden pointer-coarse:hidden {action === 'block' ? 'border-white/25 bg-white/15 text-current' : ''}" aria-hidden="true">{hint}</Kbd><Icon name="down" size={14} class="-me-0.5 {action === 'block' ? '' : 'text-muted-foreground'}" /></Button>
      {/snippet}
      {#each choices(action) as t (t.type)}
        <MenuItem primary={t.type === "cluster" && action === "block" && !botHeld} hint={KEYS[t.type]} onselect={() => run(action, t)}>
          {#snippet lead()}
            {#if t.type === "cluster"}<Creature id={t.value} size={20} blocked={botHeld} />
            {:else if t.type === "user"}<Avatar text={t.name} account={t.value} size={18} />
            {:else if t.type === "device"}<DeviceIcon device={e} size="xs" tip={false} />
            {:else if t.type === "asn"}<NetworkLogo asn={e.asn} />
            {:else if t.type === "country" && flagUrl(e.country)}<img src={flagUrl(e.country)} alt="" class="h-[13px] w-[18px] rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" />
            {:else}<Icon name="globe" size={16} class="text-muted-foreground" />{/if}
          {/snippet}
          <span class="flex min-w-0 gap-1.5"><span class="shrink-0">{action === "block" && (t.type === "cluster" ? botHeld : blocks.has(t)) ? "Unblock" : verb} {NOUNS[t.type]}</span><span class="truncate text-muted-foreground">{t.name}</span></span>
        </MenuItem>
        {#if t.type === "cluster" && choices(action).length > 1}<MenuSeparator />{/if}
      {/each}
    </Menu>
  {/if}
{/each}
