import { db } from "#db";
import { createDuckdbStore } from "../../src/events/duckdb.js";
import {
  closeEvents,
  flush,
  getStore,
  initEvents,
  pruneEvents,
  recordEvent,
} from "../../src/events/index.js";

const event = (id) => ({
  id,
  site_key: "close",
  type: "redeem",
  outcome: "pass",
});
const stored = async (store) =>
  (await store.query("SELECT id FROM events ORDER BY id")).map((r) => r.id);

await initEvents();
recordEvent(event("a"));
await flush();
recordEvent(event("b"));
const writing = flush();
recordEvent(event("c"));
await closeEvents();
await writing;
recordEvent(event("late"));
await flush();
const file = await createDuckdbStore({
  path: `${process.env.DATA_DIR}/events.duckdb`,
});
const kept = await stored(file);
await file.insert([]);
await file.close();
const refused = await file.query("SELECT 1").then(
  () => false,
  () => true,
);
await initEvents();
await flush();
const reopened = await stored(getStore());
recordEvent({
  ...event("old"),
  ip: "198.51.100.77",
  ts: Date.now() - 90 * 86_400_000,
});
await flush();
const store = getStore();
const { query } = store;
let closing;
store.query = async (sql, ...rest) => {
  const rows = await query(sql, ...rest);
  if (sql.includes("DISTINCT ip")) closing = closeEvents();
  return rows;
};
await pruneEvents();
await closing;
const closedMidway = !!closing;
const marker = await db.get("analytics:anonymized");
console.log(JSON.stringify({ kept, refused, reopened, closedMidway, marker }));
process.exit(0);
