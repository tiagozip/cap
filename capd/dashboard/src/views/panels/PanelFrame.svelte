<script>
import { untrack } from "svelte";

let { url, title, height } = $props();

let frame = $state();
let tall = $state(untrack(() => height));
const MAX = 900;

const send = () =>
  frame?.contentWindow?.postMessage(
    {
      type: "cap:theme",
      theme: document.documentElement.classList.contains("dark")
        ? "dark"
        : "light",
    },
    "*",
  );

$effect(() => {
  const watch = new MutationObserver(send);
  watch.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => watch.disconnect();
});

const onmessage = (e) => {
  if (e.source !== frame?.contentWindow || e.data?.type !== "cap:resize")
    return;
  const asked = Number(e.data.height);
  if (asked > 0) tall = Math.min(MAX, Math.ceil(asked));
};
</script>

<svelte:window {onmessage} />

<iframe bind:this={frame} src={url} {title} loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-forms allow-popups" class="w-full rounded-md border-0 bg-background" style:height="{tall}px" onload={send}></iframe>
