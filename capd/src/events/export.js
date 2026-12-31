import { canExport, exportFile } from "#export-file";
import { resolveRange } from "./analytics.js";
import { getQueries, getStore } from "./index.js";
import { ExploreError } from "./queries.js";
import { COLUMN_NAMES } from "./schema.js";

const PAGE = 1000;
const MAX_ROWS = 100_000;
const D1_MAX_ROWS = 20_000;
const FIRST_SLICE = 600_000;
const MIN_SLICE = 1000;

const parseCursor = (next) => {
  const i = next.indexOf(".");
  return { ts: Number(next.slice(0, i)), id: next.slice(i + 1) };
};

const readInSlices = (ctx) => {
  let to = ctx.to;
  let slice = FIRST_SLICE;
  let cursor = null;
  return async (limit) => {
    for (;;) {
      const from = Math.max(ctx.from, to - slice);
      const page = await getQueries().list(
        { ...ctx, from, to },
        { cursor, limit },
      );
      if (page.next) {
        cursor = parseCursor(page.next);
        slice = Math.max(MIN_SLICE, (to - cursor.ts) * 4);
        to = cursor.ts + 1;
        return { events: page.events, more: true };
      }
      cursor = null;
      to = from;
      slice *= 4;
      const more = from > ctx.from;
      if (page.events.length || !more) return { events: page.events, more };
    }
  };
};

const readInOrder = (ctx) => {
  let cursor = null;
  return async (limit) => {
    const page = await getQueries().list(ctx, { cursor, limit });
    if (page.next) cursor = parseCursor(page.next);
    return { events: page.events, more: !!page.next };
  };
};

const csvCell = (v) => {
  if (v == null) return "";
  const s = Array.isArray(v) ? v.join(" ") : String(v);
  const safe = typeof v !== "number" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",;\t\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const HEADER = ["time", ...COLUMN_NAMES.filter((c) => c !== "site_key")];

const csvRow = (e, header) =>
  header
    .map((c) => csvCell(c === "time" ? new Date(e.ts).toISOString() : e[c]))
    .join(",");

const TYPES = {
  csv: "text/csv; charset=utf-8",
  ndjson: "application/x-ndjson; charset=utf-8",
  sqlite: "application/vnd.sqlite3",
  duckdb: "application/octet-stream",
};
export const EXPORT_FORMATS = Object.keys(TYPES);

async function* pagesOf(read, limit) {
  let sent = 0;
  for (;;) {
    const { events, more } = await read(Math.min(PAGE, limit - sent));
    if (events.length) yield events;
    sent += events.length;
    if (!more || sent >= limit) return;
  }
}

const textStream = (pages, csv, header) => {
  const encoder = new TextEncoder();
  let started = false;
  return new ReadableStream({
    async pull(controller) {
      try {
        if (!started) {
          started = true;
          if (csv) controller.enqueue(encoder.encode(`${header.join(",")}\n`));
        }
        const { done, value } = await pages.next();
        if (done) return controller.close();
        const body = value
          .map((e) => (csv ? csvRow(e, header) : JSON.stringify(e)))
          .join("\n");
        controller.enqueue(encoder.encode(`${body}\n`));
      } catch (e) {
        controller.error(e);
      }
    },
  });
};

export async function exportEvents(
  siteKey,
  {
    format = "csv",
    range,
    from,
    to,
    filters,
    q,
    name = siteKey,
    keyed = false,
  },
) {
  const text = format === "csv" || format === "ndjson";
  if (!text && !canExport(format))
    throw new ExploreError(
      "This server can only export events as CSV or NDJSON",
    );
  const r = resolveRange({ range, from, to });
  const limit = getStore()?.kind === "d1" ? D1_MAX_ROWS : MAX_ROWS;
  const ctx = { siteKey, from: r.from, to: r.to, filters, q };
  const read =
    getStore()?.kind === "duckdb" ? readInSlices(ctx) : readInOrder(ctx);
  const pages = pagesOf(read, limit);
  const body = text
    ? textStream(
        pages,
        format === "csv",
        keyed ? ["site_key", ...HEADER] : HEADER,
      )
    : await exportFile(format, pages);
  const stamp = new Date(r.from).toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "content-type": TYPES[format],
      "content-disposition": `attachment; filename="cap-${name}-events-${stamp}.${format}"`,
      "cache-control": "no-store",
      "x-export-limit": String(limit),
    },
  });
}
