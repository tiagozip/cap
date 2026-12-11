export const actorName = (a) => {
  if (!a) return "Cap";
  if (a.type === "api") return `API key ${a.name || ""}`.trim();
  if (a.type === "mcp") return a.name || "An MCP app";
  if (a.type === "feed") return `Ban feed ${a.name || ""}`.trim();
  if (a.type === "sync") return "Your site's sync";
  if (a.type === "cap") return "Cap";
  return a.name || "Dashboard";
};

export const actorDetail = (a) =>
  [a?.via, a?.device].filter(Boolean).join(", ");

export const fieldName = (k) =>
  k
    .replace(/\./g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

export const valueText = (v) =>
  v === null || v === undefined
    ? "default"
    : typeof v === "object"
      ? JSON.stringify(v)
      : String(v);

export const dayLabel = (ts) => {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(d.getFullYear() !== today.getFullYear() && { year: "numeric" }),
  });
};

export const hasDetail = (e) =>
  !!(
    e.detail?.changes?.length ||
    e.detail?.added?.length ||
    e.detail?.removed?.length ||
    e.detail?.changed?.length ||
    e.detail?.sample?.length ||
    e.detail?.note
  );
