import { replaceNode } from "../../../../src/account/panel-tree.js";
import { api, qs } from "../../lib/api.js";
import { confirm, toast } from "../../lib/ui.svelte.js";

const lists = $state({});
const listed = new Map();
const views = new Map();
const heights = new Map();
const flights = new Map();
const MAX_VIEWS = 60;
const MAX_WAITS = 20;
const FRESH_MS = 10_000;

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export const panelsOf = (siteKey) => lists[siteKey] ?? null;

const expire = () => {
  for (const view of views.values()) view.at = 0;
};

export async function loadPanels(siteKey) {
  expire();
  const res = await api("GET", `/keys/${siteKey}/panels`);
  if (res?.panels) {
    lists[siteKey] = res.panels;
    listed.set(siteKey, Date.now());
  }
  return res;
}

export const listPanels = (siteKey) => {
  if (Date.now() - (listed.get(siteKey) ?? 0) > FRESH_MS) loadPanels(siteKey);
};

export const panelsAt = (siteKey, place) =>
  (panelsOf(siteKey) ?? []).filter(
    (p) => p.enabled && p.places.includes(place),
  );

const read = (path, place) => {
  if (!flights.has(path))
    flights.set(
      path,
      api("GET", `${path}${qs({ place })}`).finally(() => flights.delete(path)),
    );
  return flights.get(path);
};

const remember = (path, view) => {
  views.delete(path);
  views.set(path, view);
  if (views.size > MAX_VIEWS) views.delete(views.keys().next().value);
};

const pathOf = (siteKey, id, account) =>
  `/keys/${siteKey}/panels/${id}/users/${account}`;

export const panelsAhead = (siteKey, account, place) => {
  const panels = panelsAt(siteKey, place);
  if (panels.length) import("./UserPanel.svelte");
  for (const { id } of panels) {
    const path = pathOf(siteKey, id, account);
    if (!views.has(path))
      read(path, place).then(
        (r) => r?.body && remember(path, { ...r, at: Date.now() }),
      );
  }
};

export class PanelView {
  body = $state.raw(null);
  error = $state("");
  busy = $state(null);
  modal = $state.raw(null);
  open = $state(false);
  errors = $state.raw({});
  problem = $state("");
  source = $state.raw(null);
  refresh = $state(0);

  constructor(siteKey, panel, account, place) {
    this.path = pathOf(siteKey, panel.id, account);
    this.id = panel.id;
    this.place = place;
    const known = views.get(this.path);
    this.body = known?.body ?? null;
    this.refresh = known?.refresh ?? 0;
    this.fresh = Date.now() - (known?.at ?? 0) < FRESH_MS;
  }

  keep(body) {
    this.body = body;
    remember(this.path, { body, refresh: this.refresh, at: Date.now() });
  }

  get height() {
    return heights.get(this.id) ?? 96;
  }

  set height(px) {
    if (this.body && px) heights.set(this.id, px);
  }

  async load() {
    const res = await read(this.path, this.place);
    this.error = res?.body ? "" : res?.error || "Couldn't reach the Cap server";
    if (!res?.body) return;
    this.refresh = res.refresh ?? 0;
    this.keep(res.body);
  }

  async press(node, fields) {
    if (this.busy) return;
    if (
      node.confirm &&
      !(await confirm({
        title: node.confirm.title,
        message: node.confirm.text,
        confirmText: node.confirm.button || node.label,
        danger: node.style === "danger",
      }))
    )
      return;
    this.busy = node;
    this.source = node;
    this.errors = {};
    this.problem = "";
    const body = {
      request: crypto.randomUUID(),
      action: node.action,
      label: node.label,
      data: node.data,
      fields,
      place: this.place,
    };
    let res;
    for (let attempt = 0; attempt <= MAX_WAITS; attempt++) {
      res = await api("POST", `${this.path}/actions`, { ...body, attempt });
      if (!res?.wait) break;
      await pause(res.wait * 1000);
    }
    this.busy = null;
    expire();
    if (!res?.success || res.wait) {
      const problem = res?.wait
        ? "Your server is still working on it"
        : res?.error || "Couldn't reach the Cap server";
      if (this.open) this.problem = problem;
      else toast(problem, "error");
      return;
    }
    if (res.errors) {
      if (this.open || fields) this.errors = res.errors;
      else toast(Object.values(res.errors)[0], "error");
      return;
    }
    if (res.body) this.keep(res.body);
    if (res.update && this.body)
      this.keep(replaceNode(this.body, res.update.id, res.update.body ?? []));
    if (res.reload) this.load();
    if (res.toast) toast(res.toast.text, res.toast.error ? "error" : "ok");
    if (res.modal) this.modal = res.modal;
    this.open = !!res.modal;
  }
}
