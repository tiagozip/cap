<script>
import {
  MenuItem,
  MenuLabel,
  MenuSeparator,
} from "../../components/cap/index.js";
import {
  DropdownMenu,
  DropdownMenuContent,
} from "../../components/ui/index.js";
import { pageHref } from "../../lib/state.svelte.js";
import { copy } from "../../lib/ui.svelte.js";
import { openBlock } from "../accounts/blocking.svelte.js";
import { accountsOn } from "../keyTabs.js";
import { FIELD_LABELS, lowerLabel } from "./fields.js";

let { target: asked = $bindable(null), siteKey, onfilter, onshow } = $props();

let kept = $state.raw(null);
const target = $derived(asked ?? kept);
$effect(() => {
  if (asked) kept = asked;
});

const PROFILES = {
  account: ["users", "Open user profile"],
  fp: ["devices", "Open device profile"],
  ip: ["ips", "Open IP profile"],
};

const BLOCKABLE = { account: "user", fp: "device", ip: "ip" };

const people = $derived(accountsOn(siteKey));
const profile = $derived(people && target && PROFILES[target.field]);
const blockKind = $derived(people && target && BLOCKABLE[target.field]);
const block = (action) =>
  openBlock({
    siteKey,
    action,
    targets: [{ kind: blockKind, value: String(target.value) }],
    name: target.text,
  });
const name = $derived(
  target ? lowerLabel(FIELD_LABELS[target.field] ?? target.field) : "",
);
</script>

<DropdownMenu
  open={!!asked}
  onOpenChange={(v) => {
    if (!v) asked = null;
  }}
  onOpenChangeComplete={(v) => {
    if (!v && !asked) kept = null;
  }}
>
  {#if target}
    <DropdownMenuContent
      customAnchor={target.at ?? target.el}
      align="start"
      side="bottom"
      sideOffset={4}
      class="z-[95] w-60 min-w-0"
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        target?.el?.focus?.();
      }}
    >
      <MenuLabel><span class="block truncate" title={target.text}>{target.text}</span></MenuLabel>
      {#if profile}
        <MenuItem icon="user" href={pageHref(`/keys/${siteKey}/${profile[0]}/${encodeURIComponent(target.value)}`)}>{profile[1]}</MenuItem>
        <MenuSeparator />
      {/if}
      {#if onshow}
        <MenuItem icon="activity" onselect={() => onshow(target.field, target.value)}>Show these events</MenuItem>
      {:else}
        <MenuItem icon="plus" onselect={() => onfilter(target.field, target.value, false)}>Only show this {name}</MenuItem>
      {/if}
      <MenuItem icon="x" onselect={() => onfilter(target.field, target.value, true)}>Exclude this {name}</MenuItem>
      <MenuSeparator />
      {#if blockKind}
        <MenuItem needs="accounts" icon="ban" danger onselect={() => block("block")}>Block this {name}</MenuItem>
        <MenuItem needs="accounts" icon="passcode" onselect={() => block("challenge")}>Ask this {name} for a code</MenuItem>
        <MenuSeparator />
      {/if}
      <MenuItem icon="copy" onselect={() => copy(String(target.value))}>Copy {name}</MenuItem>
    </DropdownMenuContent>
  {/if}
</DropdownMenu>
