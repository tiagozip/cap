import { hasGeoSource, hasNetworkSource } from "../../lib/state.svelte.js";
import { COLUMNS } from "../explore/fields.js";
import { BASE_COLUMNS } from "./filter.js";

export const SHORT_FIELDS = new Set([
  "city",
  "type",
  "lang",
  "platform",
  "agent",
  "verdict",
  "asn",
  "solve",
]);

const PEOPLE = ["user", "changes", "signals"];
const GEO = ["location", "city", "isp", "asn"];

export const COLUMN_LABELS = {
  time: "Time",
  policy: "Decision",
  scores: "Risk",
  event: "Event",
  key: "Key",
  user: "User",
  visitor: "IP",
  location: "ASN",
  ...Object.fromEntries(
    Object.entries(COLUMNS)
      .filter(
        ([id]) =>
          !BASE_COLUMNS.includes(id) && id !== "user" && id !== "connection",
      )
      .map(([id, c]) => [id, id === "asn" ? "AS number" : c.label]),
  ),
};

export const columnLabel = (id) =>
  id === "location" && !hasNetworkSource() ? "Country" : COLUMN_LABELS[id];

const ORDER = Object.keys(COLUMN_LABELS);

export const columnsFor = ({ people, project }) =>
  ORDER.filter(
    (id) =>
      (people || !PEOPLE.includes(id)) &&
      (project || id !== "key") &&
      (hasGeoSource() || !GEO.includes(id)),
  );

export const defaultColumns = ({ people, project }) =>
  columnsFor({ people, project }).filter(
    (id) => BASE_COLUMNS.includes(id) || id === "key" || id === "user",
  );

export const inOrder = (ids) => ORDER.filter((id) => ids.includes(id));
