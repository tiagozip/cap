export const groupRequest = ({
  by,
  tree,
  range,
  sort = "events",
  page = 0,
}) => ({
  range,
  filters: tree,
  groupBy: by,
  sort,
  page,
  pageSize: 50,
  chart: false,
});

export const splitRequest = ({ field, tree, range, limit = 5, style }) => ({
  range,
  filters: tree,
  split: field ? { field, limit } : null,
  page: 0,
  pageSize: 1,
  chart: style === "top" ? "top" : "series",
});
