<script>
import { LinkTabs } from "../../components/cap/index.js";
import { app, navigate, pageHref } from "../../lib/state.svelte.js";

const TABS = [
  { id: "settings", label: "Settings", path: "/settings" },
  { id: "audit", label: "Audit log", path: "/settings/audit" },
];
const ROUTES = {
  settings: { view: "settings" },
  audit: { view: "settings", section: "audit" },
};

const current = $derived(
  ["audit", "history"].includes(app.route.section) ? "audit" : "settings",
);
</script>

<LinkTabs
  label="Instance settings"
  items={TABS.map((t) => ({
    href: pageHref(t.path),
    label: t.label,
    current: current === t.id,
    onclick: (e) => {
      e.preventDefault();
      navigate(ROUTES[t.id]);
    },
  }))}
/>
