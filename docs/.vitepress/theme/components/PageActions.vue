<script setup>
import { useData } from "vitepress";
import { computed } from "vue";
import { usePageMarkdown } from "../pageMarkdown.js";
import CopyCheck from "./CopyCheck.vue";

const { theme, page, frontmatter } = useData();
const { url, status, label, copy } = usePageMarkdown();
const edit = computed(() => {
  if (!theme.value.editLink || frontmatter.value.editLink === false) return null;
  const { pattern, text } = theme.value.editLink;
  return { href: pattern.replace(/:path/g, page.value.filePath), text };
});
</script>

<template>
  <div v-if="url || edit" class="page-actions">
    <button v-if="url" type="button" class="page-action page-action-copy" @click="copy">
      <CopyCheck :copied="status === 'ok'" :size="16" :stroke-width="1.5" />
      <span role="status">{{ label }}</span>
    </button>
    <a v-if="edit" class="page-action" :href="edit.href" target="_blank" rel="noopener">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" /></svg>
      <span>{{ edit.text }}</span>
    </a>
  </div>
</template>

<style scoped>
.page-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
}

.page-action {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 32px;
  font-size: 0.875rem;
  color: var(--text-faint);
  transition: color 120ms;
}

.page-action svg {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) {
  .page-action:hover {
    color: var(--text);
  }
}

@media (pointer: coarse) {
  .page-action {
    min-height: 44px;
  }
}
</style>
