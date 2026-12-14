import { boundValues, serializeBound } from "capjs-core";
import * as layout from "../../node_modules/capjs-core/src/instrumentation.js";

export function instrPayload(meta, data) {
  const ly = meta.binding?.ly;
  const d = serializeBound(ly ? layout.aliasLayout(ly, data) : data);
  const vals = boundValues(meta.binding, d);
  return {
    i: meta.id,
    state: Object.fromEntries(meta.vars.map((v, i) => [v, vals[i]])),
    d: ly ? layout.encryptLayout(ly, d) : d,
  };
}
