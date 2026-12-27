import { SIGNAL_LABELS } from "../../../../src/policy/reasons.js";
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { app } from "../../lib/state.svelte.js";

let seq = 0;

export const nameSignals = (signals) => {
  for (const label of Object.keys(SIGNAL_LABELS))
    if (label.startsWith("custom_")) delete SIGNAL_LABELS[label];
  for (const s of signals) SIGNAL_LABELS[`custom_${s.id}`] = s.name;
};

export async function loadCustomSignals(sk) {
  const id = ++seq;
  const res = await api("GET", `/keys/${sk}/custom-signals`);
  if (!res || res.error) return null;
  if (id === seq && app.key?.siteKey === sk) nameSignals(res.signals);
  return res.signals;
}

const FRESH = 10_000;
let asked = null;
let askedAt = 0;
let askedFor = null;

export const editorLists = () => {
  const sk = app.key.siteKey;
  if (asked && askedFor === sk && Date.now() - askedAt < FRESH) return asked;
  askedAt = Date.now();
  askedFor = sk;
  asked = Promise.all([api("GET", `/lists?project=${sk}`), loadCatalog()]).then(
    ([res]) => {
      if (Array.isArray(res))
        return res.filter((l) => !l.id.startsWith("blk_"));
      asked = null;
      return { error: res?.error || "Couldn't load lists for this signal" };
    },
  );
  return asked;
};
