<script>
import Avatar from "../../components/Avatar.svelte";
import {
  Icon,
  MenuItem,
  MenuSeparator,
  Tag,
} from "../../components/cap/index.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../components/ui/index.js";
import { signOut } from "../../lib/api.js";
import { me, personName } from "../../lib/me.svelte.js";
import { navigate } from "../../lib/state.svelte.js";
import ThemeSwitch from "./ThemeSwitch.svelte";

let { onpick } = $props();
let open = $state(false);

const go = (section) => {
  open = false;
  onpick?.();
  navigate({ view: "settings", section });
};

const leave = () => {
  open = false;
  signOut({ revoke: true });
};
</script>

<DropdownMenu bind:open>
  <DropdownMenuTrigger>
    {#snippet child({ props })}
      <button
        type="button"
        {...props}
        class="trail touch flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-start text-[14px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-nav-active [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground data-[state=open]:bg-nav-active data-[state=open]:text-foreground [@media(pointer:coarse)]:h-10"
      >
        <span class="shrink-0" style:margin-inline="-3px"><Avatar person={me.person} size={22} /></span>
        <span class="min-w-0 flex-1 truncate" title={me.person.email}>{personName()}</span>
        <Icon name="selector" size={14} class="shrink-0 text-faint-foreground" />
      </button>
    {/snippet}
  </DropdownMenuTrigger>

  <DropdownMenuContent
    side="top"
    align="start"
    sideOffset={8}
    class="user-popover z-[95] w-64 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl bg-popover p-1.5 ring-1 ring-border"
  >
    <div class="flex items-center gap-3 p-2.5">
      <Avatar person={me.person} size={36} />
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <div class="flex items-center gap-1.5">
          <span class="truncate text-sm font-semibold text-foreground" title={personName()}>{personName()}</span>
          {#if me.admin}
            <Tag tone="brand">Admin</Tag>
          {/if}
        </div>
        {#if me.person.name}
          <span class="truncate text-xs text-muted-foreground" title={me.person.email}>{me.person.email}</span>
        {/if}
      </div>
    </div>

    <MenuSeparator />
    <MenuItem icon="user" onselect={() => go("account")}>Account</MenuItem>
    <MenuItem icon="laptop" onselect={() => go("sessions")}>Signed-in browsers</MenuItem>
    <MenuSeparator />
    <MenuItem icon="logout" onselect={leave}>Sign out</MenuItem>
    <MenuSeparator />
    <ThemeSwitch />
  </DropdownMenuContent>
</DropdownMenu>

<style>
  :global(.user-popover) {
    box-shadow:
      0 5px 15px 0 rgb(0 0 0 / 0.08),
      0 15px 35px -5px rgb(0 0 0 / 0.16);
  }

  :global(.dark .user-popover) {
    box-shadow:
      0 5px 15px 0 rgb(0 0 0 / 0.32),
      0 18px 40px -6px rgb(0 0 0 / 0.55);
  }
</style>
