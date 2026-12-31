import { api } from "./api.js";

const MEMBER = "cap_member";
const member = (() => {
  try {
    return localStorage.getItem(MEMBER) === "1";
  } catch {
    return false;
  }
})();

export const me = $state({ admin: !member, manages: !member });

export const here = $state({ siteKey: null });

export const loadMe = async () => {
  const r = await api("GET", "/me");
  if (r?.admin === undefined) return;
  Object.assign(me, { access: null, projectNames: {}, ...r });
  try {
    if (me.admin) localStorage.removeItem(MEMBER);
    else localStorage.setItem(MEMBER, "1");
  } catch {}
};

const accessFor = (siteKey) =>
  siteKey
    ? me.access.keys[siteKey]
    : (Object.values(me.access.keys)[0] ?? me.access.all);

export const can = (area, level = 1, siteKey) => {
  if (me.admin || !me.access) return true;
  return Number(accessFor(siteKey)?.[area] ?? 0) >= level;
};

export const edits = (area) => can(area, 2, here.siteKey);

export const managesProject = (pid) =>
  me.admin || !!(me.access?.projects[pid] ?? me.access?.all)?.manage;

export const personName = () => me.person?.name || me.person?.email || "";

export const canCreateKey = (pid) => {
  if (me.admin) return true;
  const grant = me.access?.projects[pid] ?? me.access?.all;
  return !!grant && !grant.limited && grant.keys >= 2 && grant.secrets;
};
