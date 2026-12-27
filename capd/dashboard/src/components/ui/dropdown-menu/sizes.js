const base =
  "trail flex cursor-default pointer-coarse:min-h-11 items-center gap-2 rounded-md py-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

export const row = `${base} px-2.5`;

export const checkRow = `${base} ps-2.5 pe-9 relative data-highlighted:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50`;

export const panel =
  "relative z-50 max-h-(--bits-floating-available-height) min-w-48 overflow-x-hidden overflow-y-auto rounded-xl bg-popover p-1.5 text-popover-foreground outline-none data-ending-style:overflow-hidden";
