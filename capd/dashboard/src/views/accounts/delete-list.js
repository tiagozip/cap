import { api } from "../../lib/api.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { count } from "./list-kinds.js";

export async function refreshDisposable() {
  const res = await api("POST", "/lists/disposable");
  if (!res?.success) {
    toast(res?.error || "Couldn't download the domains", "error");
    return null;
  }
  toast(`Downloaded ${count(res.count, ["email domain", "email domains"])}`);
  return res.id;
}

export async function deleteList({ id, name, count: entries, source, ruled }) {
  const ok = await confirm({
    title: `Delete ${name}?`,
    message: `This removes the list and its ${count(entries, ["entry", "entries"])} from ${source ? "every project on this server" : "this project"}${ruled ? ", and the rule that acts on it" : ""}. You can't undo it.`,
    confirmText: "Delete list",
    danger: true,
  });
  if (!ok) return false;
  const res = await api("DELETE", `/lists/${encodeURIComponent(id)}`);
  if (!res?.success) {
    toast(res?.error || "Couldn't delete the list", "error");
    return false;
  }
  toast(`Deleted ${name}`);
  return true;
}
