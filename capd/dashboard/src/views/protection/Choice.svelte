<script>
import { Icon } from "../../components/cap/index.js";
import { lockState } from "../../lib/locked.js";
import { hideHint, showHint } from "./hint.svelte.js";

let {
  value,
  options,
  label,
  why,
  about = {},
  factor,
  points,
  disabled = false,
  onpick,
} = $props();

const locked = lockState();

const CHOICES = {
  allow: [
    "Allow",
    "check",
    "text-success-ink",
    "Lets the visitor through and skips your other rules",
  ],
  none: ["Do nothing", "slash", "text-foreground", "Cap ignores it"],
  flag: [
    "Flag",
    "flag",
    "text-warning-ink",
    "Lets the visitor through and tells your server",
  ],
  harder: [
    "Harder puzzle",
    "hourglass",
    "text-info",
    "The visitor's puzzle takes longer to solve",
  ],
  challenge: [
    "Ask for a code",
    "shield",
    "text-warning-ink",
    "Tells your site to ask for a one-time code",
  ],
  block: ["Block", "ban", "text-destructive", "Turns the visitor away"],
};
const slots = $derived([
  "allow",
  "none",
  "flag",
  options.includes("challenge") ? "challenge" : "harder",
  "block",
]);
const at = $derived(slots.indexOf(value));
const extra = $derived(
  value === "harder" && factor
    ? `${factor}×`
    : points && value !== "none"
      ? `+${points}`
      : "",
);
const textOf = (id) => {
  if (!options.includes(id)) return why;
  if (disabled) return "Can't be changed while Strict is on";
  if (id === "harder" && factor && !about.harder)
    return `The visitor's puzzle is ${factor} times harder`;
  return about[id] ?? CHOICES[id][3];
};

const step = (event, from) => {
  const flip =
    getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
  const by = { ArrowRight: flip, ArrowLeft: -flip }[event.key];
  const open = slots.filter((id) => options.includes(id));
  const next = open[open.indexOf(from) + by];
  if (!next || disabled) return;
  event.preventDefault();
  event.currentTarget.parentElement
    .querySelector(`[data-choice="${next}"]`)
    .focus();
  onpick(next);
};
</script>

<div role="radiogroup" aria-label={label} class="choice relative flex shrink-0 rounded-lg border border-border p-[2px] {disabled ? 'opacity-50' : ''}" style:--at={at}>
  {#if at >= 0}<span aria-hidden="true" class="thumb pointer-events-none absolute inset-y-[2px] start-[2px] w-(--cell) rounded-[calc(var(--radius)-3px)] bg-foreground/[0.09]"></span>{/if}
  {#each slots as id (id)}
    {@const [name, icon, tone] = CHOICES[id]}
    {@const on = id === value}
    {@const usable = options.includes(id) && !disabled && !locked()}
    <button
      type="button"
      role="radio"
      data-choice={id}
      aria-checked={on}
      aria-label={name}
      aria-description={textOf(id)}
      aria-disabled={!usable || undefined}
      tabindex={on ? 0 : -1}
      class="relative flex h-7 w-(--cell) items-center justify-center rounded-[calc(var(--radius)-3px)] outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-9 {usable ? 'cursor-pointer' : 'cursor-default'} {on ? tone : options.includes(id) ? `text-muted-foreground ${usable ? '[@media(hover:hover)]:hover:text-foreground' : ''}` : 'text-foreground/20'}"
      onpointerenter={(e) => e.pointerType === "mouse" && showHint(e.currentTarget, name, textOf(id))}
      onpointerleave={hideHint}
      onfocus={(e) => e.currentTarget.matches(":focus-visible") && showHint(e.currentTarget, name, textOf(id))}
      onblur={hideHint}
      onclick={(e) => {
        if (usable) onpick(id);
        if (e.pointerType === "touch") showHint(e.currentTarget, name, textOf(id), true);
      }}
      onkeydown={(e) => step(e, id)}
    ><Icon name={icon} size={16} stroke={on ? 2.25 : undefined} /></button>
  {/each}
  {#if extra && at >= 0}
    <span class="pointer-events-none absolute start-[2px] -bottom-1.5 flex w-(--cell) justify-center" style:translate="calc({at} * var(--cell) * var(--flow, 1)) 0" aria-hidden="true">
      <span class="flex h-3.5 items-center rounded-[4px] border border-border bg-popover px-1 text-[10px] leading-none font-medium tabular-nums {CHOICES[value][2]}">{extra}</span>
    </span>
  {/if}
</div>

<style>
  .choice {
    --cell: 1.75rem;
  }

  @media (pointer: coarse) {
    .choice {
      --cell: 2.25rem;
    }
  }

  .choice:dir(rtl) {
    --flow: -1;
  }

  .thumb {
    translate: calc(var(--at) * var(--cell) * var(--flow, 1)) 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .thumb {
      transition: translate var(--tabs-duration) var(--tabs-ease);
    }
  }
</style>
