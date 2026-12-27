<script setup>
import { getScrollOffset, onContentUpdated } from "vitepress";
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import PageActions from "./PageActions.vue";

const root = ref(null);
const span = ref({ top: 0, height: 0 });
const settled = ref(false);
let frame = 0;

const sections = (links) => {
  const tops = links.map((link) => {
    const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    return heading?.getClientRects().length ? heading.getBoundingClientRect().top : Number.NaN;
  });
  const end = document.querySelector(".VPDocFooter")?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
  return tops.map((top, i) => ({ top, bottom: tops.slice(i + 1).find((next) => !Number.isNaN(next)) ?? end }));
};

const measure = () => {
  frame = 0;
  const rail = root.value?.closest(".aside-container");
  if (!rail?.offsetParent && !rail?.getClientRects().length) return;
  const links = [...rail.querySelectorAll(".outline-link")];
  const from = getScrollOffset() + 48;
  const to = window.innerHeight - 96;
  const spans = sections(links);
  const shown = links.filter((link, i) => {
    const visible = spans[i].top < to && spans[i].bottom > from;
    link.classList.toggle("in-view", visible);
    return visible;
  });
  if (!shown.length) {
    if (span.value.height) span.value = { ...span.value, height: 0 };
    return;
  }
  const frameBox = rail.getBoundingClientRect();
  const first = shown[0].getBoundingClientRect();
  const last = shown.at(-1).getBoundingClientRect();
  const origin = root.value.offsetParent.getBoundingClientRect().top;
  const top = first.top - origin + 5;
  const height = last.bottom - first.top - 10;
  if (top !== span.value.top || height !== span.value.height) span.value = { top, height };
  if (rail.scrollHeight <= rail.clientHeight) return;
  if (first.top > frameBox.top + 140 && last.bottom < frameBox.bottom - 80) return;
  rail.scrollTop += first.top - frameBox.top - frameBox.height / 3;
};

const schedule = () => {
  if (!frame) frame = requestAnimationFrame(measure);
};

const onScroll = () => {
  settled.value = true;
  schedule();
};

onContentUpdated(() => {
  settled.value = false;
  nextTick(schedule);
});

onMounted(() => {
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  document.fonts?.ready.then(schedule);
  schedule();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("resize", schedule);
});
</script>

<template>
  <div ref="root" class="doc-rail">
    <span
      class="rail-marker"
      :class="{ settled }"
      :style="{ translate: `0 ${span.top}px`, height: `${span.height}px` }"
      aria-hidden="true"
    />
    <PageActions />
  </div>
</template>

<style scoped>
.doc-rail {
  margin-top: 20px;
  padding-top: 14px;
  border-top: 1px solid var(--edge);
}

.rail-marker {
  position: absolute;
  top: 0;
  left: -28px;
  width: 2px;
  background: var(--accent);
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .rail-marker.settled {
    transition:
      translate 200ms var(--ease-out),
      height 200ms var(--ease-out);
  }
}

.VPDocAsideOutline:not(.has-outline) ~ .doc-rail {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

.doc-rail :deep(.page-actions) {
  flex-direction: column;
  align-items: flex-start;
  gap: 0;
}
</style>
