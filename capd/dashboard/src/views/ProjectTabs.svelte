<script>
import { LinkTabs } from "../components/cap/index.js";
import { app, navigate, pageHref } from "../lib/state.svelte.js";
import { PROJECT_SETTINGS_TABS } from "./keyTabs.js";

const siteKey = $derived(app.key.siteKey);
</script>

<LinkTabs
  label="Project settings"
  items={PROJECT_SETTINGS_TABS.map((t) => ({
    href: pageHref(`/keys/${siteKey}/${t.id}`),
    label: t.label,
    current: app.route.tab === t.id,
    onclick: (e) => {
      e.preventDefault();
      navigate({ view: "key", siteKey, tab: t.id });
    },
  }))}
/>
