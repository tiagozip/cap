<script>
import Icon from "../../../components/Icon.svelte";
import { CopyButton } from "../../../components/ui/index.js";
import Avatar from "../Avatar.svelte";
import DeviceIcon from "../DeviceIcon.svelte";

let {
  title,
  id = null,
  idLabel = null,
  subtitle = null,
  href = null,
  avatar = undefined,
  avatarSrc = null,
  icon = null,
  device = null,
} = $props();

const detail = $derived(subtitle ?? (idLabel ? id : null));
</script>

<div class="flex max-w-full min-w-0 flex-auto items-center gap-3 not-first:max-w-[calc(100%-2.75rem)]">
  {#if device}
    <DeviceIcon {device} size="lg" />
  {:else if icon}
    <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-foreground/8 text-muted-foreground" aria-hidden="true"><Icon name={icon} size={18} /></span>
  {:else if avatar !== undefined}
    <Avatar text={avatar} account={id} src={avatarSrc} size="lg" />
  {/if}
  <div class="flex min-w-0 flex-1 flex-col">
    <span class="flex min-w-0 items-center gap-1 text-lg/6 font-semibold tabular-nums">
      {#if href}
        <a {href} class="min-w-0 wrap-anywhere rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline">{title}</a>
      {:else}
        <span class="min-w-0 wrap-anywhere">{title}</span>
      {/if}
      {#if !detail && id === title}<CopyButton text={title} label="Copy {title}" copiedLabel="Copied" />{/if}
    </span>
    {#if detail}
      <span class="flex min-w-0 items-center gap-0.5 text-[13px]/5 text-muted-foreground">
        <span class="truncate tabular-nums" title={idLabel ? `${idLabel} ${id}` : undefined}>{detail}</span>
        <CopyButton text={detail} label="Copy {subtitle ? detail : idLabel.toLowerCase()}" copiedLabel="Copied" />
      </span>
    {/if}
  </div>
</div>
