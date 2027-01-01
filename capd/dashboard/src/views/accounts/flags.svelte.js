import { SvelteMap } from "svelte/reactivity";
import { toast } from "../../components/ui/toast.svelte.js";
import { api } from "../../lib/api.js";
import { can } from "../../lib/me.svelte.js";
import { forgetAnswers } from "./answers.js";
import { refreshEntityLists } from "./lists.svelte.js";

export const isFlagList = (id) => id.startsWith("flg_");

const upcoming = new SvelteMap();
const spot = (sk, { kind, value }) => `${sk}|${kind}:${value}`;

export const isFlagged = (sk, item, target) =>
  upcoming.get(spot(sk, target)) ??
  !!item?.lists?.some((l) => isFlagList(l.id));

export async function setFlag(siteKey, targets, flagged, name, onapplied) {
  if (!targets.length || !can("accounts", 2, siteKey)) return;
  const spots = targets.map((t) => spot(siteKey, t));
  for (const at of spots) upcoming.set(at, flagged);
  const settle = () => {
    for (const at of spots)
      if (upcoming.get(at) === flagged) upcoming.delete(at);
  };
  const r = await api("POST", `/keys/${siteKey}/flags`, { targets, flagged });
  if (!r?.success) {
    settle();
    toast.error(r?.error || "Couldn't save the flag, try again");
    return;
  }
  forgetAnswers();
  refreshEntityLists(siteKey);
  const { changed } = r;
  toast.success(
    flagged
      ? `Added ${name} to ${r.list.name}`
      : `Removed the flag from ${name}`,
    changed.length && {
      action: {
        label: "Undo",
        run: () => setFlag(siteKey, changed, !flagged, name, onapplied),
      },
    },
  );
  Promise.resolve(onapplied?.()).finally(settle);
}
