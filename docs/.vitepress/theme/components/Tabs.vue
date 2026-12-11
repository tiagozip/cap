<script setup>
import { computed, nextTick, onMounted, ref, useId } from "vue";

const props = defineProps({ labels: { type: String, required: true } });
const tabs = computed(() =>
  props.labels.split(",").map((label) => {
    const name = label.trim();
    return { name, slot: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") };
  }),
);
const active = ref(0);
const touched = ref(false);
const bar = ref(null);
const indicator = ref({});
const id = useId();

const place = () => {
  const button = bar.value?.children[active.value];
  if (!button) return;
  indicator.value = { width: `${button.offsetWidth - 16}px`, transform: `translateX(${button.offsetLeft + 8}px)` };
};

const select = async (index) => {
  touched.value = true;
  active.value = index;
  await nextTick();
  place();
  bar.value.children[index].scrollIntoView({ block: "nearest", inline: "nearest" });
};

const move = (event, index) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  const next = (index + step + tabs.value.length) % tabs.value.length;
  select(next);
  bar.value.children[next].focus();
};

onMounted(() => {
  place();
  document.fonts?.ready.then(place);
});
</script>

<template>
  <div class="doc-tabs" :class="{ touched }">
    <div class="doc-tabs-head">
      <div ref="bar" class="doc-tabs-bar" role="tablist">
        <button
          v-for="(tab, i) in tabs"
          :key="tab.slot"
          :id="`${id}-tab-${i}`"
          type="button"
          role="tab"
          :aria-selected="active === i"
          :aria-controls="`${id}-panel-${i}`"
          :tabindex="active === i ? 0 : -1"
          @click="select(i)"
          @keydown="move($event, i)"
        >
          {{ tab.name }}
        </button>
        <span class="doc-tabs-indicator" :style="indicator" />
      </div>
    </div>
    <div
      v-for="(tab, i) in tabs"
      v-show="active === i"
      :key="tab.slot"
      :id="`${id}-panel-${i}`"
      class="doc-tabs-panel"
      role="tabpanel"
      :aria-labelledby="`${id}-tab-${i}`"
    >
      <slot :name="tab.slot" />
    </div>
  </div>
</template>

<style scoped>
.doc-tabs {
  margin: 16px 0;
  border-radius: 10px;
  box-shadow: inset 0 0 0 1px var(--edge);
}

.doc-tabs-head {
  box-shadow: inset 0 -1px var(--edge);
}

.doc-tabs-bar {
  position: relative;
  display: flex;
  padding: 0 8px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.doc-tabs-bar::-webkit-scrollbar {
  display: none;
}

.doc-tabs-bar button {
  flex: none;
  padding: 0 12px;
  line-height: 42px;
  font-size: 14px;
  white-space: nowrap;
  color: var(--vp-code-tab-text-color);
  transition: color 0.15s ease;
}

@media (hover: hover) {
  .doc-tabs-bar button:hover {
    color: var(--vp-code-tab-hover-text-color);
  }
}

.doc-tabs-bar button[aria-selected="true"] {
  color: var(--vp-code-tab-active-text-color);
}

.doc-tabs-bar button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -6px;
  border-radius: 8px;
}

.doc-tabs-indicator {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--vp-code-tab-active-bar-color);
  pointer-events: none;
}

.touched .doc-tabs-indicator {
  transition:
    transform 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.3s cubic-bezier(0.22, 1, 0.36, 1);
}

.doc-tabs-panel {
  padding: 4px 20px;
}

.doc-tabs-panel :deep(> :first-child) {
  margin-top: 16px;
}

.doc-tabs-panel :deep(div[class*="language-"]),
.doc-tabs-panel :deep(.vp-code-group) {
  margin-inline: 0;
}

@media (prefers-reduced-motion: reduce) {
  .touched .doc-tabs-indicator {
    transition: none;
  }
}

@media (max-width: 639px) {
  .doc-tabs {
    margin-inline: -24px;
    border-radius: 0;
    box-shadow: inset 0 1px var(--edge), inset 0 -1px var(--edge);
  }

  .doc-tabs-panel {
    padding-inline: 24px;
  }
}
</style>
