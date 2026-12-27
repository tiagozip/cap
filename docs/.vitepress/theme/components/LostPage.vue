<script setup>
import { useData, useRoute } from "vitepress";
import { computed, onMounted, ref } from "vue";
import { usePageStrings } from "./pages.strings.js";

const { theme } = useData();
const route = useRoute();
const { t, prefix } = usePageStrings("lost");

const mounted = ref(false);
const query = ref("");

const path = computed(() => {
  if (!mounted.value) return "";
  const clean = route.path && location.pathname;
  try {
    return decodeURIComponent(clean);
  } catch {
    return clean;
  }
});
const body = computed(() => t.value.body(path.value));

const pages = computed(() => {
  const flat = [];
  const walk = (items, group) => {
    for (const item of items) {
      const text = item.text.replace(/<[^>]*>/g, "");
      if (item.link)
        flat.push({ text, group, href: item.link.replace(/index\.md$/, "").replace(/\.md$/, ".html") });
      if (item.items) walk(item.items, group ?? text);
    }
  };
  walk(theme.value.sidebar[`${prefix.value}/`] ?? [], null);
  return flat;
});

const IGNORED = new Set(["guide", "docs", "index", "html", "md", "de", "fr", "th", "zh", "en"]);
const words = (value) => value.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !IGNORED.has(word));

const alike = (a, b) => {
  if (a === b) return 1;
  if (a.length > 3 && b.length > 3 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[b.length] / Math.max(a.length, b.length);
};

const matches = computed(() => {
  const wanted = words(path.value);
  if (!wanted.length) return [];
  const best = (word, options) => Math.max(0, ...options.map((option) => alike(word, option)).filter((score) => score >= 0.6));
  return pages.value
    .map((page) => {
      const own = words(`${page.href} ${page.text}`);
      const score = wanted.reduce((sum, word) => sum + best(word, own), 0) / wanted.length;
      return { page, score: score - own.length * 0.01 };
    })
    .filter(({ score }) => score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ page }) => page);
});

const starts = computed(() =>
  ["/guide/", "/guide/widget.html", "/guide/capd/", "/guide/error-codes.html"]
    .map((link) => pages.value.find(({ href }) => href.replace(/^\/(de|fr|th|zh)\//, "/") === link))
    .filter(Boolean),
);
const shown = computed(() => (matches.value.length ? matches.value : starts.value));

const search = () => {
  try {
    sessionStorage.setItem("vitepress:local-search-filter", query.value.trim());
  } catch {}
  document.querySelector(".VPNavBar .DocSearch-Button")?.click();
};

onMounted(() => {
  mounted.value = true;
});
</script>

<template>
  <main class="lost">
    <div class="lost-copy">
      <h1>{{ t.title }}</h1>
      <p v-if="path" class="lost-path">{{ body[0] }}<code>{{ path }}</code>{{ body[2] }}</p>

      <form class="lost-search" role="search" @submit.prevent="search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
        <input v-model="query" type="search" :aria-label="t.search" :placeholder="t.search" enterkeyhint="search" autocomplete="off" />
        <button type="submit">{{ t.go }}</button>
      </form>

      <nav v-if="mounted" aria-labelledby="lost-links">
        <h2 id="lost-links">{{ matches.length ? t.matches : t.start }}</h2>
        <ul>
          <li v-for="page in shown" :key="page.href">
            <a :href="page.href">
              <span v-if="page.group" class="lost-group">{{ page.group }}</span>
              <svg v-if="page.group" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
              <span>{{ page.text }}</span>
            </a>
          </li>
        </ul>
      </nav>
    </div>
    <img src="/assets/lost-cap.webp" :alt="t.alt" width="880" height="594" />
  </main>
</template>

<style scoped>
.lost {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 420px);
  align-items: center;
  gap: 72px;
  max-width: 1120px;
  min-height: calc(100vh - var(--vp-nav-height) - 128px);
  margin: 0 auto;
  padding: 56px 48px 72px;
}

.lost > img {
  width: 100%;
  height: auto;
}

.lost h1 {
  color: var(--text);
  font-family: var(--font-serif);
  font-size: 48px;
  font-weight: 300;
  line-height: 54px;
  letter-spacing: -0.02em;
  text-wrap: balance;
}

.lost-path {
  margin: 12px 0 0;
  color: var(--text-secondary);
  font-size: 16px;
  line-height: 26px;
  overflow-wrap: anywhere;
}

.lost-path code {
  color: var(--text);
  font-family: var(--vp-font-family-mono);
  font-size: 0.9em;
}

.lost-search {
  position: relative;
  display: flex;
  align-items: center;
  margin-top: 32px;
  padding: 4px;
  border-radius: 14px;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--edge-strong);
}

.lost-search:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.lost-search > svg {
  position: absolute;
  left: 16px;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.75;
  stroke-linecap: round;
  pointer-events: none;
}

.lost-search input {
  flex: 1;
  min-width: 0;
  height: 44px;
  padding: 0 12px 0 42px;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: 16px;
  outline: none;
  appearance: none;
}

.lost-search input::placeholder {
  color: var(--text-faint);
}

.lost-search input::-webkit-search-cancel-button {
  display: none;
}

.lost-search button {
  height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  background: var(--text);
  color: var(--ground);
  font-size: 15px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    background-color 150ms ease,
    scale 160ms var(--ease-out);
}

.lost-search button:active {
  scale: 0.98;
}

.lost h2 {
  margin: 36px 0 4px;
  color: var(--text-faint);
  font-size: 14px;
  font-weight: 400;
  line-height: 20px;
}

.lost ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.lost li + li {
  box-shadow: inset 0 1px var(--edge);
}

.lost li a {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 48px;
  color: var(--text);
  font-size: 16px;
  transition: color 150ms ease;
}

.lost li svg {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lost-group {
  color: var(--text-faint);
}

.lost li a:focus-visible,
.lost-search button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 8px;
}

@media (max-width: 1023px) {
  .lost {
    grid-template-columns: minmax(0, 1fr) minmax(0, 280px);
    gap: 40px;
  }
}

@media (max-width: 767px) {
  .lost {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
    padding: 32px 24px 64px;
  }

  .lost > img {
    order: -1;
    width: 200px;
  }

  .lost h1 {
    font-size: 36px;
    line-height: 42px;
  }
}

@media (hover: hover) {
  .lost li a:hover {
    color: var(--accent);
  }

  .lost-search button:hover {
    background: #dfe5fa;
  }
}
</style>
