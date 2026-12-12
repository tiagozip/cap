<script>
import { flip } from "svelte/animate";
import { cubicOut } from "svelte/easing";
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";

let {
  value = $bindable([]),
  placeholder = "Add a tag",
  separators = [","],
  max,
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

const messageId = $props.id();
let draft = $state("");
let input = $state(null);
let field = $state(null);
let error = $state(null);
let hideTimer = 0;
const chips = new Map();

const splitter = $derived(
  new RegExp(
    `[${separators.map((s) => s.replace(/[\]\\^-]/g, "\\$&")).join("")}]`,
  ),
);

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const clearError = () => {
  clearTimeout(hideTimer);
  error = null;
};

const showError = (message) => {
  if (field && !reduced()) {
    field.classList.remove("is-shaking");
    void field.offsetWidth;
    field.classList.add("is-shaking");
    setTimeout(() => field?.classList.remove("is-shaking"), 300);
  }
  error = message;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    error = null;
  }, 3280);
};

const pulse = (tag) =>
  !reduced() &&
  chips
    .get(tag)
    ?.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.06)" },
        { transform: "scale(1)" },
      ],
      { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );

const setTags = (next) => {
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
    if (max !== undefined && next.length >= max) break;
    next.push(tag);
  }
  if (message) showError(message);
  else clearError();
  if (next.length !== value.length) setTags(next);
  return rejected;
};

const removeTag = (tag) => {
  clearError();
  setTags(value.filter((t) => t !== tag));
  input?.focus();
};

const oninput = (e) => {
  const text = e.currentTarget.value;
  if (error) clearError();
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
  reduced()
    ? { duration: 0 }
    : {
        duration: out ? 140 : 180,
        easing: cubicOut,
        css: (t, u) =>
          `opacity: ${t}; transform: scale(${0.9 + t * 0.1}); filter: blur(${u * 2}px)`,
      };

const register = (node, tag) => {
  chips.set(tag, node);
  return () => chips.delete(tag);
};

$effect(() => () => clearTimeout(hideTimer));
</script>

<div data-slot="tag-input-root" class={cn("w-full", className)} {...rest}>
  <div
    bind:this={field}
    data-slot="tag-input"
    class="min-h-8 w-full cursor-text rounded-lg border focus-field border-input bg-transparent bg-clip-padding text-sm has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 dark:bg-input/30"
    onpointerdown={(e) => {
      if (e.target !== e.currentTarget && !e.target.matches?.("[data-slot=tag-input-row]")) return;
      e.preventDefault();
      input?.focus();
    }}
  >
    <div data-slot="tag-input-row" class="flex flex-wrap items-center gap-1 p-1.5">
      {#each value as tag (tag)}
        <div
          {@attach (node) => register(node, tag)}
          data-slot="tag-input-chip"
          class="relative isolate flex h-[1.3125rem] w-fit max-w-full origin-left items-center gap-1 rounded-full bg-foreground/15 ps-2 text-xs font-medium whitespace-nowrap text-foreground"
          in:pop
          out:pop={{ out: true }}
          animate:flip={{ duration: reduced() ? 0 : 220, easing: cubicOut }}
        >
          <span class="min-w-0 truncate" title={tag}>{label(tag)}</span>
          <button
            type="button"
            aria-label="Remove {label(tag)}"
            data-slot="tag-input-chip-remove"
            class="-ms-1 grid size-[1.3125rem] shrink-0 cursor-pointer place-items-center rounded-full opacity-50 outline-none transition-opacity duration-150 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:opacity-100"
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
        class="h-[1.3125rem] min-w-24 flex-1 bg-transparent ps-1 outline-none placeholder:text-muted-foreground placeholder:transition-opacity placeholder:duration-200 data-filled:placeholder:opacity-0"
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
