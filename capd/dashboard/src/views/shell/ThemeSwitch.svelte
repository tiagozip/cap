<script>
import { DropdownMenu } from "bits-ui";
import { Icon } from "../../components/cap/index.js";
import { setTheme, theme } from "../../lib/ui.svelte.js";

const MODES = [
  ["system", "System theme", "monitor"],
  ["light", "Light theme", "sun"],
  ["dark", "Dark theme", "moon"],
];

const at = $derived(
  Math.max(
    0,
    MODES.findIndex(([id]) => id === theme.value),
  ),
);

const step = (e) => {
  const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!by) return;
  e.preventDefault();
  const items = [...e.currentTarget.querySelectorAll("[role=menuitemradio]")];
  const from = items.indexOf(document.activeElement);
  items[(from + by + items.length) % items.length].focus();
};
</script>

<div class="switch flex h-10 items-center justify-between gap-3 ps-2.5 pe-1 text-sm">
  <span class="text-foreground" aria-hidden="true">Theme</span>
  <DropdownMenu.RadioGroup
    aria-label="Theme"
    value={theme.value}
    onValueChange={setTheme}
    onkeydown={step}
    class="relative flex rounded-lg bg-track p-[3px]"
  >
    <span
      aria-hidden="true"
      class="thumb sliding-tab-face pointer-events-none absolute inset-y-[3px] w-9 rounded-[calc(var(--radius)-3px)]"
      style:translate="{at * 100}%"
    ></span>
    {#each MODES as [id, label, icon] (id)}
      <DropdownMenu.RadioItem
        value={id}
        closeOnSelect={false}
        aria-label={label}
        title={label}
        class="relative grid h-[26px] w-9 cursor-pointer place-items-center rounded-[calc(var(--radius)-3px)] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:h-9 {id === theme.value ? 'text-foreground' : 'text-muted-foreground'}"
      >
        <Icon name={icon} size={15} />
      </DropdownMenu.RadioItem>
    {/each}
  </DropdownMenu.RadioGroup>
</div>

<style>
  .thumb {
    left: 3px;
  }

  .switch :global([data-highlighted]) {
    color: var(--foreground);
  }

  @media (prefers-reduced-motion: no-preference) {
    .thumb {
      transition: translate var(--tabs-duration) var(--tabs-ease);
    }
  }
</style>
