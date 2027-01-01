<script>
import { PageHeader } from "../../components/cap/index.js";
import { app, pageHref, projectOf } from "../../lib/state.svelte.js";
import OnePage from "../../polish/settings-c/OnePage.svelte";
import AuditLog from "../history/AuditLog.svelte";
import { canOpen } from "../keyTabs.js";

const KINDS = [
  ["", "All changes"],
  ["config", "Settings"],
  ["rules", "Rules"],
  ["blocks", "Blocks"],
  ["lists", "Lists"],
  ["webhooks", "Webhooks"],
  ["feeds", "Ban feeds"],
  ["metrics", "Metrics"],
  ["signals", "Custom signals"],
  ["shares", "Share links"],
  ["accounts", "Account data"],
  ["views", "Event presets"],
  ["keys", "Keys"],
  ["projects", "Project"],
];

const project = $derived(
  app.key.project ?? projectOf(app.key.siteKey) ?? { id: app.key.siteKey },
);
const keys = $derived(
  project.keys ?? [{ siteKey: app.key.siteKey, name: app.key.name }],
);
const siteKey = $derived(app.key.siteKey);
</script>

<PageHeader title="Audit log" back={canOpen("project", siteKey) ? { href: pageHref(`/keys/${siteKey}/project`), label: "Project settings" } : null} />

<OnePage>
  <div>
    <AuditLog
      path="/projects/{encodeURIComponent(project.id)}/audit"
      kinds={KINDS}
      {keys}
      everywhere={[
        ["", "All keys and project"],
        ["project", "Project only"],
      ]}
      elsewhere="Project"
    />
  </div>
</OnePage>
