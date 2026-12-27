<script setup>
import { useData } from "vitepress";
import { useSidebar, VPLink } from "vitepress/theme";
import { computed, onMounted, ref, watchEffect } from "vue";
import PageActions from "./PageActions.vue";

const { theme, page, frontmatter, lang } = useData();
const { sidebar } = useSidebar();

const plain = (text = "") => text.replace(/<[^>]+>/g, "").replace(/^←\s*/, "").trim();
const flatten = (items, group = "") =>
  items.flatMap(({ text, link, items: children }) => [
    ...(text && link ? [{ text: plain(text), group, link }] : []),
    ...(children ? flatten(children, plain(text)) : []),
  ]);

const pages = computed(() => {
  const seen = new Set();
  return flatten(sidebar.value ?? []).filter(({ link }) => !/^https?:/.test(link) && !seen.has(link) && seen.add(link));
});

const resolve = (key, step) => {
  const own = frontmatter.value[key];
  if (own === false) return null;
  const index = pages.value.findIndex(({ link }) => link.replace(/^\//, "") === page.value.relativePath);
  const fallback = pages.value[index + step];
  const link = own?.link ?? fallback?.link;
  const text = typeof own === "string" ? own : own?.text;
  if (!link) return null;
  return { link, text: text ?? fallback?.text, group: text ? "" : fallback?.group, label: theme.value.docFooter?.[key] };
};

const pager = computed(() => ({ prev: resolve("prev", -1), next: resolve("next", 1) }));

const updated = ref("");
onMounted(() => {
  watchEffect(() => {
    const at = page.value.lastUpdated;
    updated.value = at ? new Intl.DateTimeFormat(lang.value, { dateStyle: "medium" }).format(new Date(at)) : "";
  });
});
</script>

<template>
  <footer class="VPDocFooter doc-footer">
    <div class="doc-meta">
      <PageActions />
      <p v-if="page.lastUpdated" class="doc-updated">
        {{ theme.lastUpdated?.text }} <time :datetime="new Date(page.lastUpdated).toISOString()">{{ updated }}</time>
      </p>
    </div>
    <nav v-if="pager.prev || pager.next" class="pager" :aria-label="theme.pageActions.pager">
      <VPLink v-if="pager.prev" class="pager-cell prev" :href="pager.prev.link">
        <svg class="pager-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M16 10H4M9 5l-5 5 5 5" /></svg>
        <span class="pager-text">
          <span class="pager-label">{{ pager.prev.label }}</span>
          <span class="pager-title"><span v-if="pager.prev.group" class="pager-group">{{ pager.prev.group }} / </span>{{ pager.prev.text }}</span>
        </span>
      </VPLink>
      <VPLink v-if="pager.next" class="pager-cell next" :href="pager.next.link">
        <span class="pager-text">
          <span class="pager-label">{{ pager.next.label }}</span>
          <span class="pager-title"><span v-if="pager.next.group" class="pager-group">{{ pager.next.group }} / </span>{{ pager.next.text }}</span>
        </span>
        <svg class="pager-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
      </VPLink>
    </nav>
  </footer>
</template>

<style scoped>
.doc-footer {
  margin-top: auto;
  padding-top: 72px;
}

.doc-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 20px;
  padding-bottom: 20px;
}

@media (min-width: 768px) {
  .has-sidebar .doc-meta {
    padding-inline: var(--gutter);
  }

  .has-sidebar .pager {
    margin-inline: 0;
  }
}

.doc-updated {
  font-size: 0.875rem;
  line-height: 32px;
  color: var(--text-faint);
}

.pager {
  display: flex;
  margin-inline: calc(var(--gutter) * -1);
  border-block: 1px solid var(--edge);
}

.pager-cell {
  flex: 1 1 0;
  display: flex;
  align-items: center;
  gap: 18px;
  min-width: 0;
  padding: 26px var(--gutter) 28px;
  transition: background-color 150ms var(--ease-out);
}

.pager-cell + .pager-cell {
  border-left: 1px solid var(--edge);
}

.prev:not(:last-child) {
  padding-right: 24px;
}

.next:not(:first-child) {
  padding-left: 28px;
}

.pager-cell:focus-visible {
  outline-offset: -4px;
}

.pager-text {
  flex: 1;
  min-width: 0;
}

.pager-label {
  display: block;
  font-size: 0.875rem;
  line-height: 20px;
  color: var(--text-faint);
}

.pager-title {
  display: block;
  margin-top: 4px;
  font-size: 1.125rem;
  line-height: 1.35;
  letter-spacing: -0.01em;
  color: var(--text);
  text-wrap: balance;
}

.pager-group {
  color: var(--text-faint);
}

.pager-arrow {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    stroke 150ms var(--ease-out),
    translate 200ms var(--ease-out);
}

@media (hover: hover) {
  .pager-cell:hover {
    background: #ffffff08;
  }

  .pager-cell:hover .pager-arrow {
    stroke: var(--text);
  }
}

@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .next:hover .pager-arrow {
    translate: 3px 0;
  }

  .prev:hover .pager-arrow {
    translate: -3px 0;
  }
}

@media (min-width: 1280px) {
  .doc-meta :deep(.page-actions) {
    display: none;
  }
}

@media (max-width: 639px) {
  .pager {
    flex-direction: column-reverse;
  }

  .pager-cell,
  .next:not(:first-child),
  .prev:not(:last-child) {
    padding: 20px var(--gutter) 22px;
  }

  .pager-cell + .pager-cell {
    border-left: 0;
    border-bottom: 1px solid var(--edge);
  }
}
</style>
