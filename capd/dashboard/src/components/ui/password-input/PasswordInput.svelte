<script>
import { flushSync } from "svelte";
import InputGroup from "../input-group/InputGroup.svelte";
import InputGroupAddon from "../input-group/InputGroupAddon.svelte";
import InputGroupButton from "../input-group/InputGroupButton.svelte";
import InputGroupInput from "../input-group/InputGroupInput.svelte";
import PasswordEye from "./PasswordEye.svelte";

let {
  class: className,
  value = $bindable(""),
  ref = $bindable(null),
  ...rest
} = $props();

let visible = $state(false);
let revealed = $state(false);
let hiding = null;

const easeOut = "cubic-bezier(0.23, 1, 0.32, 1)";
const reduced = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const swap = (input, next) => {
  const { selectionStart, selectionEnd, selectionDirection } = input;
  const scrolled = input.scrollLeft / input.scrollWidth;
  flushSync(() => {
    visible = next;
  });
  const left = scrolled * input.scrollWidth;
  const restore = () => {
    input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    input.scrollLeft = left;
  };
  restore();
  if (document.activeElement === input) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== input) restore();
  });
};

const toggle = () => {
  const input = ref;
  const next = !revealed;
  revealed = next;
  const pending = hiding;
  hiding = null;
  if (pending) {
    pending.reverse();
    return;
  }
  if (!input) {
    visible = next;
    return;
  }
  for (const animation of input.getAnimations()) animation.cancel();
  if (next) {
    swap(input, true);
    if (reduced()) return;
    const rtl = getComputedStyle(input).direction === "rtl";
    const mask = {
      maskImage: `linear-gradient(${rtl ? 260 : 100}deg, #000 35%, rgb(0 0 0 / 0.4) 65%)`,
      maskSize: "250% 100%",
    };
    input.animate(
      [
        { ...mask, maskPosition: rtl ? "10% 0%" : "90% 0%" },
        { ...mask, maskPosition: rtl ? "100% 0%" : "0% 0%" },
      ],
      { duration: 180, easing: "cubic-bezier(0.25, 0.15, 0.4, 1)" },
    );
    input.animate(
      [
        { opacity: 0.8, filter: "blur(2px)" },
        { opacity: 1, filter: "blur(0px)" },
      ],
      { duration: 180, easing: easeOut },
    );
    return;
  }
  if (reduced()) {
    swap(input, false);
    return;
  }
  const animation = input.animate(
    [
      { opacity: 1, filter: "blur(0px)" },
      { opacity: 0, filter: "blur(2px)" },
    ],
    { duration: 120, easing: "ease-out", fill: "forwards" },
  );
  hiding = animation;
  animation.finished.then(
    () => {
      if (hiding !== animation) return;
      hiding = null;
      swap(input, false);
      input.animate(
        [
          { opacity: 0, filter: "blur(2px)" },
          { opacity: 1, filter: "blur(0px)" },
        ],
        { duration: 200, easing: easeOut },
      );
      animation.cancel();
    },
    () => {},
  );
};
</script>

<InputGroup class={className}>
  <InputGroupInput bind:ref bind:value type={visible ? "text" : "password"} {...rest} />
  <InputGroupAddon align="inline-end">
    <InputGroupButton size="icon-xs" class="text-muted-foreground" aria-label={revealed ? "Hide password" : "Show password"} onmousedown={(event) => event.preventDefault()} onclick={toggle}>
      <PasswordEye {revealed} />
    </InputGroupButton>
  </InputGroupAddon>
</InputGroup>
