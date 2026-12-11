import { DuckDBInstance } from "@duckdb/node-api";

const [path] = process.argv.slice(2);
const db = await DuckDBInstance.create(path);
const conn = await db.connect();
await conn.run(
  "CREATE TABLE events (site_key VARCHAR NOT NULL DEFAULT '', flags VARCHAR[] NOT NULL DEFAULT [])",
);
await conn.run("INSERT INTO events (site_key) VALUES ('site0'), ('site1')");
await conn.run("CHECKPOINT");
await conn.run("ALTER TABLE events ADD COLUMN account VARCHAR DEFAULT ''");
process.kill(process.pid, "SIGKILL");
