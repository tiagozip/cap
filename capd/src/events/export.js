import { resolveRange } from "./analytics.js";
import { getQueries, getStore } from "./index.js";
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

export function exportEvents(
  siteKey,
  { format, range, from, to, filters, q, name = siteKey, keyed = false },
) {
  const r = resolveRange({ range, from, to });
  const limit = getStore()?.kind === "d1" ? D1_MAX_ROWS : MAX_ROWS;
  const ctx = { siteKey, from: r.from, to: r.to, filters, q };
  const csv = format !== "ndjson";
  const header = keyed ? ["site_key", ...HEADER] : HEADER;
  const encoder = new TextEncoder();
  const read =
    getStore()?.kind === "duckdb" ? readInSlices(ctx) : readInOrder(ctx);
  let sent = 0;
  let started = false;
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        if (!started) {
          started = true;
          if (csv) controller.enqueue(encoder.encode(`${header.join(",")}\n`));
        }
        const page = await read(Math.min(PAGE, limit - sent));
        if (page.events.length) {
          const body = page.events
            .map((e) => (csv ? csvRow(e, header) : JSON.stringify(e)))
            .join("\n");
          controller.enqueue(encoder.encode(`${body}\n`));
          sent += page.events.length;
        }
        if (!page.more || sent >= limit) controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
  });
  const stamp = new Date(r.from).toISOString().slice(0, 10);
  return new Response(stream, {
    headers: {
      "content-type": csv
        ? "text/csv; charset=utf-8"
        : "application/x-ndjson; charset=utf-8",
      "content-disposition": `attachment; filename="cap-${name}-events-${stamp}.${csv ? "csv" : "ndjson"}"`,
      "cache-control": "no-store",
      "x-export-limit": String(limit),
    },
  });
}
