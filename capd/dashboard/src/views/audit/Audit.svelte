<script>
import { app, projectOf } from "../../lib/state.svelte.js";
import AuditLog from "../history/AuditLog.svelte";
import ProjectTabs from "../ProjectTabs.svelte";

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
</script>

<AuditLog
  title="Project settings"
  path="/projects/{encodeURIComponent(project.id)}/audit"
  kinds={KINDS}
  {keys}
  everywhere={[
    ["", "All keys and project"],
    ["project", "Project only"],
  ]}
  elsewhere="Project"
  blank="Changes to this project's keys, rules, lists and blocks show up here."
>
  {#snippet tabs()}<ProjectTabs />{/snippet}
</AuditLog>
