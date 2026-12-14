<script>
import { ScoreRing } from "../../../components/cap/index.js";
import Icon from "../../../components/Icon.svelte";
import { CopyButton } from "../../../components/ui/index.js";
import Avatar from "../Avatar.svelte";
import DeviceIcon from "../DeviceIcon.svelte";

let {
  title,
  id = null,
  idLabel = "ID",
  subtitle = null,
  href = null,
  avatar = undefined,
  avatarSrc = null,
  icon = null,
  scores = {},
  reasons = {},
  onring = null,
  rings = [
    ["ato", "Takeover"],
    ["abuse", "Abuse"],
    ["bot", "Bot"],
  ],
  copy = null,
  device = null,
  meta,
} = $props();
</script>

<div class="flex min-w-0 items-start gap-x-6 gap-y-4 {rings.length > 1 ? 'flex-wrap' : 'max-sm:gap-x-4'}">
  <div class="flex min-w-0 flex-1 basis-72 items-start gap-4">
    {#if device}
      <DeviceIcon {device} size="lg" />
    {:else if icon}
      <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-foreground/8 text-muted-foreground" aria-hidden="true"><Icon name={icon} size={18} /></span>
    {:else if avatar !== undefined}
      <Avatar text={avatar} account={id} src={avatarSrc} size="lg" />
    {/if}
    <div class="flex min-w-0 flex-1 flex-col">
      {#if copy}
        <span class="flex min-w-0 items-center gap-1">
          <span class="line-clamp-2 text-lg/6 font-semibold text-balance break-words tabular-nums" {title}>{title}</span>
          <CopyButton text={copy} label="Copy {title}" copiedLabel="Copied" />
        </span>
      {:else if href}
        <a {href} class="w-fit max-w-full truncate rounded-sm text-lg/6 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" title="Open the full profile">{title}</a>
      {:else}
        <span class="line-clamp-2 text-lg/6 font-semibold text-balance break-words" {title}>{title}</span>
      {/if}
      {#if subtitle}
        <span class="flex min-w-0 items-center gap-0.5 text-[13px]/5 text-muted-foreground">
          <span class="truncate" title={id ? `${idLabel} ${id}` : undefined}>{subtitle}</span>
          <CopyButton text={subtitle} label="Copy {subtitle}" copiedLabel="Copied" />
        </span>
      {:else if id && subtitle !== ""}
        <span class="flex min-w-0 items-center gap-0.5 text-[13px]/5 text-muted-foreground">
          <span class="truncate tabular-nums">{id}</span>
          <CopyButton text={id} label="Copy {idLabel.toLowerCase()}" copiedLabel="Copied {idLabel.toLowerCase()}" />
        </span>
      {/if}
      {#if meta}<div class="mt-2 flex min-w-0 flex-col gap-1.5 {device || icon || avatar !== undefined ? 'max-sm:-ms-14' : ''}">{@render meta()}</div>{/if}
    </div>
  </div>
  <div class="flex shrink-0 gap-7 pe-1" role="group" aria-label="Scores">
    {#each rings as [key, label] (key)}
      {#if onring}
        <button type="button" class="cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring" title={reasons[key] || `Show the signals behind the ${label.toLowerCase()} score`} onclick={() => onring(key)}>
          <ScoreRing value={scores[key]} {label} size="md" showLabel />
        </button>
      {:else}
        <span title={reasons[key] || undefined}><ScoreRing value={scores[key]} {label} size="md" showLabel /></span>
      {/if}
    {/each}
  </div>
</div>
