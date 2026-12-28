<script setup>
import VPLink from "vitepress/dist/client/theme-default/components/VPLink.vue";
import { useSidebarControl } from "vitepress/dist/client/theme-default/composables/sidebar.js";
import { computed, useId } from "vue";

defineOptions({ name: "SidebarItem" });

const props = defineProps({
  item: { type: Object, required: true },
  depth: { type: Number, required: true },
});

const { collapsed, collapsible, isLink, isActiveLink, hasActiveLink, hasChildren, toggle } = useSidebarControl(
  computed(() => props.item),
);

const itemsId = useId();
const opens = computed(() => collapsible.value && hasChildren.value);
const textTag = computed(() => (hasChildren.value && props.depth < 5 ? `h${props.depth + 2}` : "p"));
const classes = computed(() => [
  `level-${props.depth}`,
  {
    collapsible: collapsible.value,
    collapsed: collapsed.value,
    "is-link": isLink.value,
    "is-active": isActiveLink.value,
    "has-active": hasActiveLink.value,
  },
]);
const row = computed(() =>
  opens.value && !isLink.value
    ? {
        role: "button",
        tabindex: 0,
        "aria-expanded": !collapsed.value,
        "aria-controls": itemsId,
      }
    : {},
);

const press = (e) => {
  if (!row.value.role) return;
  if (e.type === "keydown") {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
  }
  toggle();
};
</script>

<template>
  <component :is="hasChildren ? 'section' : 'div'" class="VPSidebarItem" :class="classes">
    <div v-if="item.text" class="item" v-bind="row" @click="press" @keydown="press">
      <div class="indicator" />
      <VPLink v-if="item.link" class="link" :href="item.link" :rel="item.rel" :target="item.target" :aria-current="isActiveLink ? 'page' : undefined">
        <component :is="textTag" class="text" v-html="item.text" />
      </VPLink>
      <component v-else :is="textTag" class="text" v-html="item.text" />
      <button v-if="opens && isLink" type="button" class="caret" :aria-label="item.text.replace(/<[^>]*>/g, '')" :aria-expanded="!collapsed" :aria-controls="itemsId" @click="toggle">
        <span class="vpi-chevron-right caret-icon" />
      </button>
      <span v-else-if="opens" class="caret" aria-hidden="true">
        <span class="vpi-chevron-right caret-icon" />
      </span>
    </div>
    <div v-if="hasChildren" :id="itemsId" class="items">
      <SidebarItem v-for="i in item.items" :key="i.text" :item="i" :depth="depth + 1" />
    </div>
  </component>
</template>

<style scoped>
.VPSidebarItem.level-0 {
  padding-bottom: 24px;
}

.VPSidebarItem.collapsed.level-0 {
  padding-bottom: 10px;
}

.item {
  position: relative;
  display: flex;
  width: 100%;
}

.VPSidebarItem.collapsible > .item {
  cursor: pointer;
}

.indicator {
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: -17px;
  width: 2px;
  border-radius: 2px;
  transition: background-color 0.1s;
}

.VPSidebarItem.level-2.is-active > .item > .indicator,
.VPSidebarItem.level-3.is-active > .item > .indicator,
.VPSidebarItem.level-4.is-active > .item > .indicator,
.VPSidebarItem.level-5.is-active > .item > .indicator {
  background-color: var(--vp-c-brand-1);
}

.link {
  display: flex;
  align-items: center;
  flex-grow: 1;
}

.text {
  flex-grow: 1;
  padding: 4px 0;
  line-height: 24px;
  font-size: 14px;
  transition: color 0.1s;
}

.VPSidebarItem.level-0 .text {
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.VPSidebarItem.level-1 .text,
.VPSidebarItem.level-2 .text,
.VPSidebarItem.level-3 .text,
.VPSidebarItem.level-4 .text,
.VPSidebarItem.level-5 .text {
  font-weight: 500;
  color: var(--vp-c-text-2);
}

.VPSidebarItem.level-0.is-link > .item > .link:hover .text,
.VPSidebarItem.level-1.is-link > .item > .link:hover .text,
.VPSidebarItem.level-2.is-link > .item > .link:hover .text,
.VPSidebarItem.level-3.is-link > .item > .link:hover .text,
.VPSidebarItem.level-4.is-link > .item > .link:hover .text,
.VPSidebarItem.level-5.is-link > .item > .link:hover .text {
  color: var(--vp-c-brand-1);
}

.VPSidebarItem.level-0.has-active > .item > .text,
.VPSidebarItem.level-1.has-active > .item > .text,
.VPSidebarItem.level-2.has-active > .item > .text,
.VPSidebarItem.level-3.has-active > .item > .text,
.VPSidebarItem.level-4.has-active > .item > .text,
.VPSidebarItem.level-5.has-active > .item > .text,
.VPSidebarItem.level-0.has-active > .item > .link > .text,
.VPSidebarItem.level-1.has-active > .item > .link > .text,
.VPSidebarItem.level-2.has-active > .item > .link > .text,
.VPSidebarItem.level-3.has-active > .item > .link > .text,
.VPSidebarItem.level-4.has-active > .item > .link > .text,
.VPSidebarItem.level-5.has-active > .item > .link > .text {
  color: var(--vp-c-text-1);
}

.VPSidebarItem.level-0.is-active > .item .link > .text,
.VPSidebarItem.level-1.is-active > .item .link > .text,
.VPSidebarItem.level-2.is-active > .item .link > .text,
.VPSidebarItem.level-3.is-active > .item .link > .text,
.VPSidebarItem.level-4.is-active > .item .link > .text,
.VPSidebarItem.level-5.is-active > .item .link > .text {
  color: var(--vp-c-brand-1);
}

.caret {
  display: flex;
  justify-content: center;
  align-items: center;
  margin-right: -7px;
  width: 32px;
  height: 32px;
  color: var(--vp-c-text-3);
  cursor: pointer;
  transition: color 0.1s;
  flex-shrink: 0;
}

.item:hover .caret {
  color: var(--vp-c-text-2);
}

.item:hover .caret:hover {
  color: var(--vp-c-text-1);
}

.caret-icon {
  font-size: 18px;
  transform: rotate(90deg);
  transition: transform 0.2s;
}

.VPSidebarItem.collapsed > .item .caret-icon {
  transform: rotate(0);
}

.VPSidebarItem.level-1 .items,
.VPSidebarItem.level-2 .items,
.VPSidebarItem.level-3 .items,
.VPSidebarItem.level-4 .items,
.VPSidebarItem.level-5 .items {
  border-left: 1px solid var(--vp-c-divider);
  padding-left: 16px;
}

.VPSidebarItem.collapsed > .items {
  display: none;
}
</style>
