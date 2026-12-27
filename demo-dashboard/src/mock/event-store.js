import {
  hoist,
  wholeTree,
} from "../../../capd/dashboard/src/views/events/filter.js";
import { FILTER_FIELDS } from "../../../capd/src/events/schema.js";
import {
  categoryOf,
  insights,
  listEvents,
  overview,
  parseFilters,
  resolveRange,
  seriesRows,
  summaryRows,
  topDimensions,
  topRows,
} from "./analytics.js";

const WINDOWS = 12;
const SCANS = 25;
const COUNTS = [
  "challenges",
  "solved",
  "failed",
  "blocked",
  "limited",
  "verified",
  "flagged",
];

const flagged = (e) =>
  e.type === "redeem" && e.outcome === "pass" && e.flags.length > 0;

const sum = (rows) => {
  const out = { ...rows[0] };
  const solved = rows.reduce((n, r) => n + r.solved, 0);
  for (const field of Object.keys(out))
    if (typeof out[field] === "number" && field !== "b")
      out[field] = rows.reduce((n, r) => n + (r[field] ?? 0), 0);
  out.avg_solve = solved
    ? Math.round(rows.reduce((n, r) => n + r.avg_solve * r.solved, 0) / solved)
    : 0;
  return out;
};

export function eventStore({ keysOf, retention, match, accountRows }) {
  const samples = new Map();

  const read = (sk, query) => {
    const tokens = query.getAll("f").slice(0, 24);
    const at = hoist(JSON.parse(query.get("tree") ?? "null"), []);
    const simple = at.filters.filter((t) =>
      FILTER_FIELDS.has(t.replace(/^-/, "").split(":")[0]),
    );
    return {
      keys: query.get("keys") === "all" ? keysOf(sk) : [sk],
      tokens,
      extra: simple,
      left: at.tree,
      q: query.get("q")?.trim() || undefined,
      range: query.get("range") ?? undefined,
      from: query.get("from") ?? undefined,
      to: query.get("to") ?? undefined,
    };
  };

  const plan = (ask) => {
    const taken = new Set(
      ask.tokens.filter((t) => !t.startsWith("-")).map((t) => t.split(":")[0]),
    );
    const clash = ask.extra.filter((t) => taken.has(t.split(":")[0]));
    const extra = ask.extra.filter((t) => !clash.includes(t));
    const nodes = [
      ...clash.map((t) => wholeTree({ filters: [t] })),
      ...(ask.left ? [ask.left] : []),
    ];
    return {
      range: ask.range,
      from: ask.from,
      to: ask.to,
      q: ask.q,
      filters: parseFilters([...ask.tokens, ...extra]),
      left: nodes.length ? { $and: nodes } : null,
    };
  };

  const people = (ask) => {
    const r = resolveRange(ask, retention());
    const tree = {
      $and: [
        wholeTree({ filters: [...ask.tokens], q: ask.q }),
        ask.extra.length ? wholeTree({ filters: ask.extra }) : null,
        ask.left,
      ].filter(Boolean),
    };
    return ask.keys
      .flatMap((sk) => accountRows(sk, r))
      .filter((e) => match(e, tree))
      .sort((a, b) => b.ts - a.ts || (a.id < b.id ? 1 : -1));
  };

  const sample = (sk, p) => {
    const id = JSON.stringify([sk, p]);
    const known = samples.get(id);
    if (known && Date.now() - known.at < 30_000) return known;
    const r = resolveRange(p, retention());
    const span = (r.to - r.from) / WINDOWS;
    const rows = Array.from({ length: WINDOWS }, (_, i) =>
      listEvents(
        sk,
        {
          ...p,
          range: undefined,
          from: r.from + i * span,
          to: r.from + (i + 1) * span,
          limit: 200,
        },
        retention(),
      ).events.map((e, at, page) => ({
        ...e,
        site_key: sk,
        spot: r.from + (i + (at + 0.5) / page.length) * span,
      })),
    ).flat();
    const hits = p.left ? rows.filter((e) => match(e, p.left)) : rows;
    const share = (test) => {
      const all = rows.filter(test).length;
      return all ? hits.filter(test).length / all : 0;
    };
    const out = {
      at: Date.now(),
      rows,
      hits,
      total: share(() => true),
      shares: Object.fromEntries(
        COUNTS.map((c) => [
          c,
          share(
            c === "flagged"
              ? flagged
              : (e) => categoryOf(e.type, e.outcome) === c,
          ),
        ]),
      ),
    };
    samples.set(id, out);
    if (samples.size > 40) samples.delete(samples.keys().next().value);
    return out;
  };

  const answers = (row) => ({
    ...row,
    passed: row.challenges + row.solved + row.verified,
    rejected: row.failed,
    challenged: 0,
  });
  const thin = (row, s) =>
    answers({
      ...row,
      ...Object.fromEntries(
        COUNTS.map((c) => [c, Math.round((row[c] ?? 0) * s.shares[c])]),
      ),
    });

  const counted = (sk, p) => {
    const base = overview(sk, p, retention());
    if (!p.left)
      return {
        ...base,
        summary: answers(base.summary),
        previous: answers(base.previous),
        series: base.series.map(answers),
        previousSeries: base.previousSeries.map(answers),
      };
    const s = sample(sk, p);
    const summary = (row) => ({
      ...thin(row, s),
      total: Math.round(row.total * s.total),
      ips: Math.round(row.ips * s.total),
      clients: Math.round(row.clients * s.total),
      agents: Math.round(row.agents * s.total),
    });
    return {
      ...base,
      summary: summary(base.summary),
      previous: summary(base.previous),
      series: base.series.map((row) => thin(row, s)),
      previousSeries: base.previousSeries.map((row) => thin(row, s)),
    };
  };

  const analytics = (sk, query) => {
    const ask = read(sk, query);
    const p = plan(ask);
    const parts = ask.keys.map((key) => counted(key, p));
    const { range } = parts[0];
    const mine = people(ask);
    const extra = seriesRows(mine, range.from, range.to, range.bucket);
    return {
      ...parts[0],
      summary: sum([...parts.map((x) => x.summary), summaryRows(mine)]),
      previous: sum(parts.map((x) => x.previous)),
      series: extra.map((row, i) =>
        sum([row, ...parts.flatMap((x) => (x.series[i] ? [x.series[i]] : []))]),
      ),
      previousSeries: parts[0].previousSeries.map((_, i) =>
        sum(
          parts.flatMap((x) =>
            x.previousSeries[i] ? [x.previousSeries[i]] : [],
          ),
        ),
      ),
    };
  };

  const top = (sk, query) => {
    const ask = read(sk, query);
    const p = plan(ask);
    const dims = (
      query.get("dims") ?? "country,asn_org,flag,agent,reason,browser,os"
    ).split(",");
    const limit = Number(query.get("limit")) || 10;
    const mine = people(ask);
    const parts = ask.keys.map((key) => {
      if (!p.left)
        return topDimensions(key, { ...p, dims, limit: 100 }, retention());
      const s = sample(key, p);
      const weight =
        overview(key, p, retention()).summary.total / (s.rows.length || 1);
      return Object.fromEntries(
        dims.map((dim) => [
          dim,
          topRows(s.hits, dim, 100).map((r) => ({
            ...r,
            n: Math.max(1, Math.round(r.n * weight)),
            blocked: Math.round(r.blocked * weight),
            ...(r.flagged != null && {
              flagged: Math.round(r.flagged * weight),
            }),
          })),
        ]),
      );
    });
    return Object.fromEntries(
      dims.map((dim) => {
        const found = new Map();
        for (const r of [
          ...parts.flatMap((x) => x[dim] ?? []),
          ...topRows(mine, dim, 100),
        ]) {
          const was = found.get(r.value);
          found.set(
            r.value,
            was
              ? {
                  ...was,
                  n: was.n + r.n,
                  blocked: was.blocked + r.blocked,
                  ...(was.flagged != null && {
                    flagged: was.flagged + (r.flagged ?? 0),
                  }),
                }
              : r,
          );
        }
        return [
          dim,
          [...found.values()].sort((a, b) => b.n - a.n).slice(0, limit),
        ];
      }),
    );
  };

  const hourly = (sk, query) => {
    const ask = read(sk, query);
    const p = plan(ask);
    const parts = ask.keys.map((key) => insights(key, p, retention()));
    const hours = new Map();
    const add = (b, n, bad) => {
      const was = hours.get(b) ?? { b, n: 0, bad: 0 };
      hours.set(b, { b, n: was.n + n, bad: was.bad + bad });
    };
    parts.forEach((x, i) => {
      const s = p.left ? sample(ask.keys[i], p) : null;
      for (const h of x.hours)
        add(
          h.b,
          Math.round(h.n * (s ? s.total : 1)),
          Math.round(h.bad * (s ? s.shares.blocked : 1)),
        );
    });
    for (const e of people(ask))
      add(
        Math.floor(e.ts / 3_600_000) * 3_600_000,
        1,
        +(e.outcome === "block"),
      );
    return {
      ...parts[0],
      hours: [...hours.values()].filter((h) => h.n).sort((a, b) => a.b - b.b),
    };
  };

  const scan = (sk, p, cursor, limit) => {
    if (!p.left) {
      const page = listEvents(sk, { ...p, cursor, limit }, retention());
      return page.events.map((e) => ({ ...e, site_key: sk }));
    }
    const out = [];
    let next = cursor;
    for (let i = 0; i < SCANS && out.length < limit; i++) {
      const page = listEvents(
        sk,
        { ...p, cursor: next, limit: 200 },
        retention(),
      );
      out.push(
        ...page.events
          .map((e) => ({ ...e, site_key: sk }))
          .filter((e) => match(e, p.left)),
      );
      if (!page.next) break;
      next = page.next;
    }
    return out;
  };

  const list = (sk, query) => {
    const ask = read(sk, query);
    const p = plan(ask);
    const limit = Math.min(200, Number(query.get("limit")) || 50);
    const cursor = query.get("cursor") ?? undefined;
    const dot = cursor?.indexOf(".");
    const after = cursor
      ? { ts: Number(cursor.slice(0, dot)), id: cursor.slice(dot + 1) }
      : null;
    const rows = [
      ...ask.keys.flatMap((key) =>
        scan(key, p, cursor, Math.min(200, limit + 1)),
      ),
      ...people(ask).filter(
        (e) =>
          !after || e.ts < after.ts || (e.ts === after.ts && e.id < after.id),
      ),
    ].sort((a, b) => b.ts - a.ts || (a.id < b.id ? 1 : -1));
    const events = rows.slice(0, limit);
    const last = events.at(-1);
    return {
      events,
      next:
        (rows.length > limit || (limit === 200 && rows.length === limit)) &&
        last
          ? `${last.ts}.${last.id}`
          : null,
    };
  };

  const gather = (sk, range, filters) => {
    const kids = filters?.$and ?? (filters ? [filters] : []);
    const only = kids.find((k) => k.field === "site_key" && k.op === "eq");
    const rest = kids.filter((k) => k !== only);
    const query = new URLSearchParams({
      ...(rest.length && { tree: JSON.stringify({ $and: rest }) }),
      ...(typeof range === "string"
        ? { range }
        : { from: range.from, to: range.to }),
    });
    const ask = {
      ...read(sk, query),
      keys: only ? [only.value] : keysOf(sk),
    };
    const p = plan(ask);
    return [
      ...people(ask).map((e) => ({ ...e, weight: 1 })),
      ...ask.keys.flatMap((key) => {
        const s = sample(key, p);
        if (!s.hits.length) return [];
        const { summary, series, range } = overview(key, p, retention());
        const weight = summary.total / s.rows.length;
        const volumes = series.map((b) =>
          COUNTS.reduce((n, c) => n + (b[c] ?? 0), 0),
        );
        const usual = volumes.reduce((n, v) => n + v, 0) / volumes.length || 1;
        return s.hits.map((e) => {
          const at = Math.floor((e.spot - series[0].b) / range.bucket);
          const busy = (volumes[at] ?? usual) / usual;
          return { ...e, weight: Math.max(0.01, weight * busy) };
        });
      }),
    ].sort((a, b) => b.ts - a.ts);
  };

  return { analytics, top, hourly, list, gather };
}
