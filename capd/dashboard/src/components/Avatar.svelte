<script>
let { person, size = 32, class: className = "" } = $props();

const words = $derived(
  (person.name || person.email?.split("@")[0] || "?").trim().split(/\s+/),
);
const initials = $derived(
  [words[0], ...(words.length > 1 ? [words.at(-1)] : [])]
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase(),
);
const colors = [
  "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
];
const tone = $derived(
  colors[Number.parseInt(person.id?.slice(-2) || "0", 16) % colors.length],
);
</script>

<span
  aria-hidden="true"
  class="inline-grid shrink-0 select-none place-items-center overflow-hidden rounded-[30%] font-semibold leading-none outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8 {person.picture ? 'bg-muted' : tone} {className}"
  style:width="{size}px"
  style:height="{size}px"
  style:font-size="{Math.round(size * 0.39)}px"
>
  {#if person.picture}
    <img
      alt=""
      src="data:image/png;base64,{person.picture}"
      width={size}
      height={size}
      class="size-full object-cover"
    />
  {:else}
    {initials}
  {/if}
</span>