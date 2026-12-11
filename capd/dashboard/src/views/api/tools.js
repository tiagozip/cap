import * as session from "../../lib/api.js";

const ACRONYMS = new Set([
  "ip",
  "url",
  "api",
  "id",
  "asn",
  "mcp",
  "os",
  "cors",
]);

export const toolName = (name) => {
  const text = name
    .split("_")
    .map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w === "ips" ? "IPs" : w))
    .join(" ");
  return text[0].toUpperCase() + text.slice(1);
};

const rpc = (method, params) =>
  fetch(session.url("mcp"), {
    method: "POST",
    headers: {
      Authorization: session.authHeader?.() ?? "",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((r) => r?.result);

let pending = null;

export const loadTools = () => {
  pending ??= Promise.all([
    rpc("tools/list"),
    rpc("tools/call", { name: "search_operations", arguments: {} }),
  ])
    .then(([list, search]) => {
      const tools = (list?.tools ?? []).map((t) => ({
        name: t.name,
        title: toolName(t.name),
        description: t.description ?? "",
      }));
      const areas = JSON.parse(search?.content?.[0]?.text ?? "{}").areas ?? [];
      return {
        tools,
        areas: areas.map(({ area, operations }) => ({
          area,
          operations: operations.map((o) => ({
            name: o.name,
            title: toolName(o.name),
            description: o.summary ?? "",
            write: !!o.write,
            destructive: !!o.destructive,
          })),
        })),
      };
    })
    .catch(() => ({ tools: [], areas: [] }))
    .then((r) => {
      if (!r.tools.length) pending = null;
      return r;
    });
  return pending;
};
