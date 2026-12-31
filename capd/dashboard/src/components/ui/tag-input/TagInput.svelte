<script>
import { tick } from "svelte";
import { flip } from "svelte/animate";
import { cubicOut } from "svelte/easing";
import { lockState } from "../../../lib/locked.js";
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";

let {
  value = $bindable([]),
  placeholder = "Add a tag",
  separators = [","],
  normalize = (tag) => tag,
  label = (tag) => tag,
  invalidMessage = "That isn't a valid entry",
  duplicateMessage = "Duplicate tags aren’t allowed",
  id,
  invalid: outerInvalid = false,
  class: className,
  "aria-label": ariaLabel = "Tags",
  "aria-describedby": describedBy,
  onchange,
  ...rest
} = $props();

const locked = lockState();
const messageId = $props.id();
let draft = $state("");
let input = $state(null);
let field = $state(null);
let error = $state(null);
const chips = new Map();
let bulk = false;
let known = value.join("\n");

const splitter = $derived(
  new RegExp(
    `[${separators.map((s) => s.replace(/[\]\\^-]/g, "\\$&")).join("")}]`,
  ),
);

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const showError = (message) => {
  if (field && !reduced()) {
    field.animate(
      { translate: ["0", "-3px", "2px", "-1px", "0"] },
      { duration: 180, easing: "ease-out" },
    );
  }
  error = message;
};

const pulse = (tag) =>
  !reduced() &&
  chips.get(tag)?.animate([{ scale: 1 }, { scale: 1.06 }, { scale: 1 }], {
    duration: 180,
    easing: "cubic-bezier(0.23, 1, 0.32, 1)",
  });

const setTags = (next) => {
  bulk = Math.abs(next.length - value.length) > 12;
  known = next.join("\n");
  value = next;
  onchange?.(next);
};

const addTags = (entries) => {
  const next = [...value];
  const rejected = [];
  let message = null;
  for (const entry of entries) {
    const raw = entry.trim();
    if (!raw) continue;
    const tag = normalize(raw);
    if (!tag) {
      rejected.push(raw);
      message ??= invalidMessage;
      continue;
    }
    if (next.includes(tag)) {
      pulse(tag);
      rejected.push(raw);
      message ??= duplicateMessage;
      continue;
    }
    next.push(tag);
  }
  if (message) showError(message);
  else error = null;
  if (next.length !== value.length) setTags(next);
  return rejected;
};

const removeTag = async (tag) => {
  error = null;
  const { offsetLeft: x, offsetTop: y } = input;
  setTags(value.filter((t) => t !== tag));
  input?.focus();
  await tick();
  if (!input || reduced() || input.offsetTop !== y) return;
  input.animate(
    { translate: [`${x - input.offsetLeft}px`, "0"] },
    { duration: 180, easing: "cubic-bezier(0.215, 0.61, 0.355, 1)" },
  );
};

const oninput = (e) => {
  const text = e.currentTarget.value;
  error = null;
  if (!splitter.test(text)) {
    draft = text;
    return;
  }
  const parts = text.split(splitter);
  const tail = parts.pop() ?? "";
  const rejected = addTags(parts);
  draft = rejected.length
    ? [...rejected, tail.trim()].filter(Boolean).join(", ")
    : tail.trimStart();
  e.currentTarget.value = draft;
};

const onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing) {
    if (!draft.trim()) return;
    e.preventDefault();
    if (!addTags([draft]).length) {
      draft = "";
      e.currentTarget.value = "";
    }
    return;
  }
  if (e.key !== "Backspace" || draft !== "" || !value.length) return;
  e.preventDefault();
  removeTag(value.at(-1));
};

const onblur = () => {
  if (draft.trim() && !addTags([draft]).length) draft = "";
};

const pop = (_node, { out = false } = {}) =>
  bulk || reduced()
    ? { duration: 0 }
    : {
        duration: out ? 140 : 180,
        easing: cubicOut,
        css: (t, u) =>
          `opacity: ${t}; scale: ${0.9 + t * 0.1}; filter: blur(${u * 2}px)`,
      };

const register = (node, tag) => {
  chips.set(tag, node);
  return () => chips.delete(tag);
};

$effect.pre(() => {
  const now = value.join("\n");
  if (now === known) return;
  known = now;
  draft = "";
  error = null;
});
</script>

<div data-slot="tag-input-root" class={cn("w-full", className)} {...rest}>
  <div
    bind:this={field}
    data-slot="tag-input"
    class="min-h-9 w-full cursor-text rounded-lg field-control text-base md:text-sm"
    onpointerdown={(e) => {
      if (e.target !== e.currentTarget && !e.target.matches?.("[data-slot=tag-input-row]")) return;
      e.preventDefault();
      input?.focus();
    }}
  >
    <div data-slot="tag-input-row" class="flex flex-wrap items-center gap-1 p-[5px]">
      {#each value as tag (tag)}
        <div
          {@attach (node) => register(node, tag)}
          data-slot="tag-input-chip"
          class="relative isolate flex h-6 w-fit max-w-full origin-left items-center gap-1 rounded-[calc(var(--radius)-6px)] bg-foreground/8 ps-2 dark:bg-foreground/12 text-xs font-medium whitespace-nowrap text-foreground"
          in:pop
          out:pop={{ out: true }}
          animate:flip={{ duration: bulk || reduced() ? 0 : 180, easing: cubicOut }}
        >
          <span class="min-w-0 truncate" title={tag}>{label(tag)}</span>
          <button
            type="button"
            aria-label="Remove {label(tag)}"
            data-slot="tag-input-chip-remove"
            class="-ms-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded-[calc(var(--radius)-6px)] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
            onclick={() => removeTag(tag)}
          >
            <Icon name="x" class="pointer-events-none size-3" />
          </button>
        </div>
      {/each}
      <input
        bind:this={input}
        {id}
        data-slot="tag-input-field"
        disabled={locked()}
        data-filled={value.length ? "" : undefined}
        aria-label={ariaLabel}
        aria-invalid={!!error || outerInvalid || undefined}
        aria-describedby={[error ? messageId : null, describedBy].filter(Boolean).join(" ") || undefined}
        value={draft}
        {placeholder}
        enterkeyhint="done"
        autocomplete="off"
        spellcheck="false"
        {oninput}
        {onkeydown}
        {onblur}
        class="h-6 min-w-24 flex-1 bg-transparent ps-[7px] outline-none placeholder:transition-opacity placeholder:duration-200 data-filled:placeholder:opacity-0"
      />
    </div>
  </div>
  <div data-slot="tag-input-message" data-shown={error ? "" : undefined} class="error-reveal text-sm text-destructive" aria-live="polite">
    <div id={messageId} aria-hidden={!error || undefined}>
      <div class="flex items-center gap-1.5 pt-1.5 font-medium">
        <Icon name="alert-circle" aria-hidden="true" class="size-4 shrink-0" />
        <p>{error ?? ""}</p>
      </div>
    </div>
  </div>
</div>
