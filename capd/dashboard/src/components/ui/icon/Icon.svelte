<script module>
const circle = "M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0";
const paths = {
  "chevron-down": ["M6 9l6 6l6 -6"],
  "chevron-right": ["M9 6l6 6l-6 6"],
  "chevron-left": ["M15 6l-6 6l6 6"],
  check: ["M5 12l5 5l10 -10"],
  x: ["M18 6l-12 12", "M6 6l12 12"],
  search: ["M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0", "M21 21l-6 -6"],
  "layout-sidebar": [
    "M2 8a4 4 0 0 1 4 -4h12a4 4 0 0 1 4 4v8a4 4 0 0 1 -4 4h-12a4 4 0 0 1 -4 -4z",
    "M6.5 8.5v7",
  ],
  "info-circle": [circle, "M12 9h.01", "M11 12h1v4h1"],
  "alert-circle": [circle, "M12 8v4", "M12 16h.01"],
  "circle-check": [circle, "M9 12l2 2l4 -4"],
  "alert-triangle": [
    "M12 9v4",
    "M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z",
    "M12 16h.01",
  ],
  terminal: ["M5 7l5 5l-5 5", "M12 19l7 0"],
  code: ["M7 8l-4 4l4 4", "M17 8l4 4l-4 4", "M14 4l-4 16"],
};
</script>

<script>
import Glyph from "./Glyph.svelte";

const { name, class: className, size = 24, stroke = 1.75, ...rest } = $props();
</script>

<Glyph
  {name}
  {paths}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  class={className}
  {...rest}
/>
