import { SIGNAL_LABELS } from "../../../../src/policy/reasons.js";
import { api } from "../../lib/api.js";
import { app } from "../../lib/state.svelte.js";

let seq = 0;

export async function loadCustomSignals(sk) {
  const id = ++seq;
  const res = await api("GET", `/keys/${sk}/custom-signals`);
  if (!res || res.error) return null;
  if (id !== seq || app.key?.siteKey !== sk) return res.signals;
  for (const label of Object.keys(SIGNAL_LABELS))
    if (label.startsWith("custom_")) delete SIGNAL_LABELS[label];
  for (const s of res.signals) SIGNAL_LABELS[`custom_${s.id}`] = s.name;
  return res.signals;
}
