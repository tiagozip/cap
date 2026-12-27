<script>
import { app } from "../../lib/state.svelte.js";
import AuditLog from "../history/AuditLog.svelte";
import InstanceTabs from "./InstanceTabs.svelte";

const KINDS = [
  ["", "All changes"],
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
  ["access", "Sign-in and MCP"],
  ["settings", "Server settings"],
];
</script>

<AuditLog
  title="Instance settings"
  path="/audit"
  kinds={KINDS}
  sources={[["dashboard", "Dashboard"]]}
  keys={app.keys}
  everywhere={[["", "All keys"]]}
  blank="Changes to settings, rules, blocks and lists show up here with who made them."
>
  {#snippet tabs()}<InstanceTabs />{/snippet}
</AuditLog>
