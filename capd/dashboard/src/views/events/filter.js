export const TOKEN_FIELDS = new Set([
  "bot",
  "type",
  "outcome",
  "reason",
  "ip",
  "country",
  "city",
  "asn",
  "asn_org",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "fp",
  "protocol",
  "verdict",
  "agent",
  "agent_confidence",
  "rule",
  "token_id",
  "flag",
  "account",
  "action",
  "path",
]);

export const VIEWS = ["list", "map", "top", "hours"];
const STYLES = ["bar", "line", "top"];
export const GROUP_IDS = [
  "account",
  "fp",
  "ip",
  "country",
  "asn",
  "browser",
  "os",
  "action",
  "outcome",
  "rule",
];
export const BASE_COLUMNS = [
  "time",
  "policy",
  "scores",
  "event",
  "visitor",
  "location",
];

const RANGE_IDS = ["1h", "24h", "7d", "30d", "90d", "1y", "all"];
const MANY = new Set(["flag", "fp", "ip", "account"]);
const TOKEN_LIMIT = 20;
const ONLY_ACCOUNTS = { field: "type", op: "eq", value: "account" };
const OLD_COLUMNS =
  "time policy scores event user location connection device signals";

const split = (token) => {
  const neg = token.startsWith("-");
  const body = neg ? token.slice(1) : token;
  const i = body.indexOf(":");
  return { neg, field: body.slice(0, i), value: body.slice(i + 1) };
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const leaf = (field, value) => ({
  field,
  op: "eq",
  value: field === "asn" ? Number(value) || 0 : value,
});

const anyOf = (field, values) => {
  if (field === "action")
    return {
      $or: values.flatMap((v) => [
        leaf(field, v),
        { field, op: "starts", value: `${v}:` },
      ]),
    };
  if (values.length === 1) return leaf(field, values[0]);
  if (field === "bot" || field === "outcome")
    return { $or: values.map((v) => leaf(field, v)) };
  return {
    field,
    op: "in",
    value: values.map((v) => leaf(field, v).value),
  };
};

const tokenNodes = (tokens) => {
  const groups = new Map();
  for (const token of tokens) {
    const { neg, field, value } = split(token);
    const id = `${neg}:${field}`;
    if (!groups.has(id)) groups.set(id, { neg, field, values: [] });
    groups.get(id).values.push(value);
  }
  return [...groups.values()].flatMap(({ neg, field, values }) =>
    neg
      ? values.map((v) =>
          field === "action"
            ? { $not: anyOf(field, [v]) }
            : { ...leaf(field, v), op: "neq" },
        )
      : [anyOf(field, values)],
  );
};

const searchNode = (q) => ({
  $or: [
    { field: "ip", op: "starts", value: q },
    { field: "id", op: "eq", value: q },
    { field: "token_id", op: "eq", value: q },
    { field: "ua", op: "contains", value: q },
    { field: "asn_org", op: "contains", value: q },
  ],
});

export const wholeTree = (
  { filters = [], q = "", tree = null },
  only = null,
) => {
  const nodes = [
    ...(only ? [{ field: "site_key", op: "eq", value: only }] : []),
    ...tokenNodes(filters),
    ...(q ? [searchNode(q)] : []),
    ...(tree ? [tree] : []),
  ];
  return nodes.length ? { $and: nodes } : null;
};

const tokensOf = (n, taken, accountsOnly) => {
  if (!n?.field || n.off) return null;
  const field = n.field === "signal" ? "flag" : n.field;
  if (!TOKEN_FIELDS.has(field)) return null;
  const list = [n.value].flat();
  const many = Array.isArray(n.value);
  if (!list.length || list.length > TOKEN_LIMIT) return null;
  if (list.some((v) => v == null || v === "" || typeof v === "object"))
    return null;
  let values = list.map(String);
  const neg = n.op === (many ? "nin" : "neq");
  if (field === "action") {
    if (n.op !== "starts" || !/^.+:$/.test(values[0])) return null;
    values = [values[0].slice(0, -1)];
  } else if (!neg && n.op !== (many ? "in" : "eq")) return null;
  if (field === "outcome" && values.includes("pass") && !accountsOnly)
    return null;
  if (!neg && taken.has(field)) return null;
  if (values.some((v) => v.length > 180)) return null;
  const pre = n.field === "signal" ? "signal:" : "";
  return values.map((v) => `${neg ? "-" : ""}${field}:${pre}${v}`);
};

export const hoist = (tree, filters = []) => {
  if (!tree) return { filters, tree: null };
  const flat = tree.field || (tree.$and && !tree.off);
  if (!flat) return { filters, tree };
  const kids = tree.$and ?? [tree];
  const accountsOnly =
    filters.includes("type:account") ||
    kids.some((k) => same(k, ONLY_ACCOUNTS));
  const out = [...filters];
  const left = [];
  for (const kid of kids) {
    const taken = new Set(
      out.filter((t) => !t.startsWith("-")).map((t) => split(t).field),
    );
    const found = tokensOf(kid, taken, accountsOnly);
    if (!found || out.length + found.length > TOKEN_LIMIT) left.push(kid);
    else out.push(...found.filter((t) => !out.includes(t)));
  }
  return { filters: out, tree: left.length ? { $and: left } : null };
};

const readTree = (raw) => {
  try {
    const tree = JSON.parse(raw);
    return tree && typeof tree === "object" && !Array.isArray(tree)
      ? tree
      : null;
  } catch {
    return null;
  }
};

const TOKEN = /^-?[a-z_]+:./;

const named = (token) => {
  const { neg, field, value } = split(token);
  return ["signal", "method", "factor"].includes(field)
    ? `${neg ? "-" : ""}flag:${field}:${value}`
    : token;
};

const readTokens = (raw) => {
  const filters = [];
  const extra = [];
  for (const token of raw.filter((f) => TOKEN.test(f)).map(named)) {
    const { neg, field, value } = split(token);
    if (!TOKEN_FIELDS.has(field))
      extra.push({ field, op: neg ? "neq" : "eq", value });
    else if (MANY.has(field) && value.includes(","))
      filters.push(
        ...value
          .split(",")
          .filter(Boolean)
          .map((v) => `${neg ? "-" : ""}${field}:${v}`),
      );
    else filters.push(token);
  }
  return { filters: [...new Set(filters)], extra };
};

const join = (nodes) => (nodes.length ? { $and: nodes } : null);

export const read = (query) => {
  const p = new URLSearchParams(query);
  const { filters, extra } = readTokens(p.getAll("f"));
  const from = Number(p.get("from"));
  const to = Number(p.get("to"));
  const tree = readTree(p.get("tree"));
  const limit = Number(p.get("limit"));
  const pick = (name, known, other) =>
    known.includes(p.get(name)) ? p.get(name) : other;
  return {
    ...hoist(
      extra.length ? join([...extra, ...(tree ? [tree] : [])]) : tree,
      filters,
    ),
    q: p.get("q") ?? "",
    slice: from && to > from ? { from, to } : null,
    range: pick("range", RANGE_IDS, "24h"),
    keys: pick("keys", ["all", "this"], null),
    by: pick("by", GROUP_IDS, null),
    split: p.get("split") ?? "outcome",
    limit: limit >= 1 && limit <= 10 ? limit : 5,
    style: pick("style", STYLES, "bar"),
    show: pick("show", VIEWS, null),
    view: p.get("view"),
    base: p.get("base"),
  };
};

export const write = ({
  filters = [],
  q = "",
  tree = null,
  slice = null,
  range = "24h",
  keys = null,
  by = null,
  split = "outcome",
  limit = 5,
  style = "bar",
  show = null,
  base = null,
}) => [
  ...filters.map((f) => ["f", f]),
  ...(q ? [["q", q]] : []),
  ...(tree ? [["tree", JSON.stringify(tree)]] : []),
  ...(slice
    ? [
        ["from", slice.from],
        ["to", slice.to],
      ]
    : range === "24h"
      ? []
      : [["range", range]]),
  ...(by ? [["by", by]] : []),
  ...(split === "outcome" ? [] : [["split", split]]),
  ...(limit === 5 ? [] : [["limit", limit]]),
  ...(style === "bar" ? [] : [["style", style]]),
  ...(show ? [["show", show]] : []),
  ...(base ? [["base", base]] : []),
  ...(keys ? [["keys", keys]] : []),
];

const CHART_VIEWS = { geo: "map", heatmap: "hours", lists: "top" };
const VIEW_CHARTS = { map: "geo", hours: "heatmap", top: "lists" };

const fromChart = (chart) => ({
  style: STYLES.includes(chart) ? chart : "bar",
  show: CHART_VIEWS[chart] ?? null,
});

export const fromExplore = (query) => {
  const p = new URLSearchParams(query);
  if (p.get("view"))
    return write({ keys: "all" }).concat([["view", p.get("view")]]);
  const raw = p.getAll("f");
  const { filters, extra } = readTokens(raw);
  const tree = p.has("tree")
    ? readTree(p.get("tree"))
    : join([
        ...filters
          .filter((t) => !MANY.has(split(t).field))
          .map((t) => {
            const { neg, field, value } = split(t);
            return field === "action" && !neg
              ? { field, op: "starts", value: `${value}:` }
              : { ...leaf(field, value), op: neg ? "neq" : "eq" };
          }),
        ...raw
          .filter((f) => TOKEN.test(f))
          .map((f) => split(named(f)))
          .filter(({ field }) => MANY.has(field))
          .map(({ neg, field, value }) => {
            const values = value.split(",").filter(Boolean);
            return values.length > 1
              ? { field, op: neg ? "nin" : "in", value: values }
              : { field, op: neg ? "neq" : "eq", value: values[0] };
          }),
        ...extra,
      ]);
  const scope =
    p.get("scope") ??
    (raw.some((f) => f.startsWith("type:") && f !== "type:account") ||
    raw.some((f) => f.startsWith("-type:"))
      ? "all"
      : "account");
  const only = scope === "account" ? ["type:account"] : [];
  const kids = tree?.$and?.filter((k) => !same(k, ONLY_ACCOUNTS));
  const rest = scope === "account" && kids ? join(kids) : tree;
  const { slice } = read(query);
  const by = GROUP_IDS.includes(p.get("group")) ? p.get("group") : null;
  return write({
    ...hoist(rest, only),
    slice,
    range: RANGE_IDS.includes(p.get("range")) ? p.get("range") : "7d",
    keys: "all",
    by,
    ...fromChart(p.get("chart")),
    base: p.get("base"),
  });
};

const readColumns = (columns) => {
  if (!columns?.length || columns.join(" ") === OLD_COLUMNS) return null;
  return [
    ...new Set(columns.map((id) => (id === "connection" ? "visitor" : id))),
  ];
};

export const fromView = (v) => {
  const by = GROUP_IDS.includes(v.groupBy) ? v.groupBy : null;
  const current = !!v.f || !!v.keys;
  return {
    ...(current
      ? { filters: v.f ?? [], tree: v.filters ?? null }
      : hoist(v.filters ?? null)),
    q: v.q ?? "",
    slice: null,
    range: RANGE_IDS.includes(v.range) ? v.range : "7d",
    keys: v.keys ?? "all",
    by,
    split: v.split ? (v.split.field ?? "outcome") : "",
    limit: v.split?.limit ?? 5,
    ...fromChart(v.chart),
    columns: readColumns(v.columns),
  };
};

export const toView = ({
  filters,
  tree,
  q,
  range,
  keys,
  by,
  split,
  limit,
  style,
  show,
  columns,
}) => ({
  f: [...filters],
  filters: tree,
  q,
  keys,
  groupBy: by,
  range,
  split: split ? { field: split, limit } : null,
  chart: VIEW_CHARTS[show] ?? style,
  ...(columns && { columns: [...columns] }),
});
