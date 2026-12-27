<script setup>
import { useData } from "vitepress";

const { theme } = useData();
</script>

<template>
  <nav class="sidebar-links" :aria-label="theme.pageActions.project">
    <a href="https://github.com/tiagozip/cap/releases" target="_blank" rel="noopener">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v4l2 2" /><path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5" /></svg>
      <span>{{ theme.pageActions.changelog }}</span>
    </a>
    <a href="https://github.com/tiagozip/cap" target="_blank" rel="noopener">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" /></svg>
      <span>GitHub</span>
    </a>
  </nav>
</template>

<style scoped>
.sidebar-links {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--edge);
}

.sidebar-links a {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  margin-inline: -10px;
  padding: 0 10px;
  border-radius: 9px;
  font-size: 0.9375rem;
  color: var(--text-faint);
  transition:
    color 120ms,
    background-color 120ms;
}

.sidebar-links svg {
  flex: none;
  width: 16px;
  height: 16px;
}

@media (hover: hover) {
  .sidebar-links a:hover {
    color: var(--text);
    background: #ffffff08;
  }
}

@media (max-width: 959px) {
  .sidebar-links a {
    min-height: 44px;
  }
}
</style>
