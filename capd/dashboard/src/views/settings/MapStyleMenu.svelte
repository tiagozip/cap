<script>
import {
  Icon,
  Menu,
  MenuSeparator,
  MenuSub,
} from "../../components/cap/index.js";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "../../components/ui/index.js";
import { MAP_SOURCES, mapStyle, mapStyleName } from "../events/map-styles.js";

let {
  id,
  shown = $bindable(),
  url = $bindable(),
  own = $bindable(),
  disabled = false,
  onpick,
} = $props();

let typed = own ? url : "";
const picked = $derived(shown ? (own ? "custom" : url) : "none");
const label = $derived(
  disabled ? "" : shown ? (own ? "Custom" : mapStyleName(url)) : "None",
);

const pick = (value) => {
  shown = value !== "none";
  if (!shown) return onpick?.();
  if (own) typed = url;
  own = value === "custom";
  if (own) url = typed;
  else url = value;
  onpick?.();
};
</script>

<Menu width="w-56">
  {#snippet trigger(props)}
    <button {...props} {id} {disabled} type="button" class="field-control flex h-9 w-fit max-w-full min-w-0 items-center gap-2 rounded-lg ps-3 pe-2.5 text-sm">
      <span class="min-w-0 flex-1 truncate text-start">{label}</span>
      <Icon name="down" size={16} class="shrink-0 text-muted-foreground" />
    </button>
  {/snippet}
  <DropdownMenuRadioGroup bind:value={() => picked, pick}>
    <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
    <MenuSeparator />
    {#each MAP_SOURCES as { name, styles } (name)}
      <MenuSub label={name} checked={shown && !own && mapStyle(url)?.source === name} width="w-48">
        <DropdownMenuRadioGroup bind:value={() => picked, pick}>
          {#each styles as [address, style] (address)}
            <DropdownMenuRadioItem value={address}>{style}</DropdownMenuRadioItem>
          {/each}
        </DropdownMenuRadioGroup>
      </MenuSub>
    {/each}
    <MenuSeparator />
    <DropdownMenuRadioItem value="custom">Custom</DropdownMenuRadioItem>
  </DropdownMenuRadioGroup>
</Menu>
