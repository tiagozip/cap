<script>
import { hold } from "../explore/hold.js";

let {
  field,
  value,
  text,
  onfilter,
  onmore,
  plain = false,
  class: className = "",
  ...rest
} = $props();

const touch = navigator.maxTouchPoints > 0;
const more = (ev) => {
  if (!onmore) return;
  ev.preventDefault();
  onmore({
    el: ev.currentTarget,
    at:
      ev.clientX || ev.clientY
        ? {
            getBoundingClientRect: () =>
              new DOMRect(ev.clientX, ev.clientY, 0, 0),
          }
        : null,
    field,
    value,
    text,
  });
};
</script>

<button
  {...rest}
  type="button"
  class="ev-filter min-w-0 cursor-pointer truncate rounded-sm text-start outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring {className}"
  title={plain ? undefined : `Show only ${text}. Alt-click to exclude it${onmore ? ", right-click for more" : ""}.`}
  onclick={(ev) => onfilter(field, value, ev.altKey)}
  oncontextmenu={more}
  {@attach touch && hold(more)}
>{text}</button>
