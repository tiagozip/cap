<script>
import { Dialog, Tag } from "../../components/cap/index.js";
import { compact } from "../../lib/format.js";
import { ACTION_TONES, actionLabel } from "./rules.js";
import {
  ACCOUNT_TEMPLATES,
  DISPOSABLE_LIST,
  REQUEST_TEMPLATES,
  VIP_LIST_NAME,
} from "./templates.js";

let {
  lists = [],
  hits = {},
  busy = null,
  accounts = false,
  onpick,
  onclose,
} = $props();

const setupNote = (t) => {
  if (t.needs === "disposable" && !lists.some((l) => l.id === DISPOSABLE_LIST))
    return "Imports about 10,000 disposable email domains first";
  if (t.needs === "vip" && !lists.some((l) => l.name === VIP_LIST_NAME))
    return `Creates an empty ${VIP_LIST_NAME} list`;
  return "";
};

const GROUPS = $derived([
  ...(accounts ? [["About the account", ACCOUNT_TEMPLATES]] : []),
  ["About the request", REQUEST_TEMPLATES],
]);
</script>

<Dialog
  title="Start from a template"
  description="You can change anything before you add it."
  size="md"
  {onclose}
>
  {#each GROUPS as [label, templates] (label)}
    <section class="flex flex-col gap-1" aria-label={label}>
      <h3 class="px-1 text-xs text-muted-foreground">{label}</h3>
      <ul class="-mx-1 flex flex-col">
        {#each templates as t (t.id)}
          {@const note = setupNote(t)}
          <li>
            <button
              type="button"
              class="tp-item flex w-full cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-progress disabled:opacity-60"
              disabled={!!busy}
              aria-busy={busy === t.id}
              onclick={() => onpick(t)}
            >
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="text-sm font-medium text-pretty">{t.title}</span>
                <span class="text-xs text-pretty text-muted-foreground">{t.description}</span>
                {#if busy === t.id}
                  <span class="text-xs text-pretty text-foreground" role="status">{t.needs === "disposable" ? "Importing the domains" : "Creating the list"}</span>
                {:else if note}
                  <span class="text-xs text-pretty text-faint-foreground">{note}</span>
                {/if}
              </span>
              <span class="flex shrink-0 flex-col items-end gap-1">
                <Tag tone={ACTION_TONES[t.rule.action]}>{actionLabel(t.rule)}</Tag>
                {#if hits[t.id] != null}
                  <span class="text-xs text-muted-foreground tabular-nums">{compact(hits[t.id])} a day</span>
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</Dialog>

<style>
  @media (hover: hover) {
    .tp-item:not(:disabled):hover {
      background-color: var(--muted);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .tp-item {
      transition-property: scale, background-color;
      transition-duration: 200ms, 120ms;
      transition-timing-function: ease-out;
    }

    .tp-item:not(:disabled):active {
      scale: 0.98;
    }
  }
</style>
