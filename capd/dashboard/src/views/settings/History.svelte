<script>
import { app } from "../../lib/state.svelte.js";
import AuditLog from "../history/AuditLog.svelte";

const KINDS = [
  ["", "Everything"],
  ["rules", "Rules"],
  ["config", "Settings"],
  ["blocks", "Blocks"],
  ["lists", "Lists"],
  ["webhooks", "Webhooks"],
  ["feeds", "Ban feeds"],
  ["metrics", "Metrics"],
  ["signals", "Custom signals"],
  ["shares", "Share links"],
  ["accounts", "Account data"],
  ["keys", "Site keys"],
  ["projects", "Projects"],
  ["apikeys", "API keys"],
  ["signins", "Sign-ins"],
  ["failed_signins", "Failed sign-ins"],
  ["access", "Access"],
  ["settings", "Server settings"],
];
</script>

<AuditLog
  title="Audit log"
  path="/audit"
  kinds={KINDS}
  sources={[["dashboard", "Dashboard"]]}
  keys={app.keys}
  everywhere={[["", "All keys"]]}
/>
