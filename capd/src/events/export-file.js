import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COLUMNS } from "./schema.js";

const BUSY = 2;
let writing = 0;

const SQLITE_TYPES = {
  string: "TEXT",
  int: "INTEGER",
  nint: "INTEGER",
  nfloat: "REAL",
  array: "TEXT",
};

const openSqlite = async (path) => {
  const { Database } = await import("bun:sqlite");
  const file = new Database(path, { create: true });
  file.run("PRAGMA journal_mode = OFF");
  file.run("PRAGMA synchronous = OFF");
  file.run(
    `CREATE TABLE events (time TEXT, ${COLUMNS.map(([name, kind]) => `${name} ${SQLITE_TYPES[kind]}`).join(", ")})`,
  );
  const insert = file.query(
    `INSERT INTO events VALUES (${Array(COLUMNS.length + 1)
      .fill("?")
      .join(", ")})`,
  );
  return {
    write: file.transaction((rows) => {
      for (const row of rows)
        insert.run(
          new Date(row.ts).toISOString(),
          ...COLUMNS.map(([name, kind]) =>
            kind === "array"
              ? JSON.stringify(row[name] ?? [])
              : (row[name] ?? null),
          ),
        );
    }),
    close: () => file.close(),
  };
};

const openDuckdb = async (path) => {
  const { createEventFile } = await import("./duckdb.js");
  return createEventFile(path);
};

const OPENERS = { sqlite: openSqlite, duckdb: openDuckdb };

export const canExport = (format) => format in OPENERS;

export async function exportFile(format, pages) {
  if (writing >= BUSY)
    throw Object.assign(
      new Error("Two exports are already running, try again in a minute"),
      { status: 503 },
    );
  writing += 1;
  const dir = mkdtempSync(join(tmpdir(), "cap-export-"));
  const discard = () => rmSync(dir, { recursive: true, force: true });
  try {
    const path = join(dir, `events.${format}`);
    const file = await OPENERS[format](path);
    try {
      for await (const events of pages) await file.write(events);
    } finally {
      await file.close();
    }
    const reader = Bun.file(path).stream().getReader();
    return new ReadableStream({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (!done) return controller.enqueue(value);
        controller.close();
        discard();
      },
      async cancel() {
        await reader.cancel();
        discard();
      },
    });
  } catch (e) {
    discard();
    throw e;
  } finally {
    writing -= 1;
  }
}
