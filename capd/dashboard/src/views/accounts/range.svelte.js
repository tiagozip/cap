const KEY = "cap_accounts_range";

const stored = () => {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const accountRange = $state({ id: stored() ?? "7d" });

export const setAccountRange = (id) => {
  accountRange.id = id;
  try {
    sessionStorage.setItem(KEY, id);
  } catch {}
};

export const rangeIn = (ranges) =>
  ranges.some((r) => r.id === accountRange.id) ? accountRange.id : "7d";
