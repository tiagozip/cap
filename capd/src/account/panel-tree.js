export const MAX_BYTES = 262_144;
const MAX_NODES = 600;
const MAX_DEPTH = 6;
const TONES = ["neutral", "success", "warning", "danger"];
const STYLES = ["secondary", "primary", "danger"];
const ID = /^[\w.:-]{1,64}$/;

const text = (v, max = 2_000) =>
  typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "";
const pick = (v, choices) => (choices.includes(v) ? v : choices[0]);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const ident = (v) => (ID.test(v ?? "") ? String(v) : null);

const time = (v) => {
  if (v == null) return null;
  const at =
    typeof v === "number"
      ? v < 1e11
        ? v * 1000
        : v
      : typeof v === "string"
        ? Date.parse(v)
        : Number.NaN;
  return Number.isFinite(at) ? at : null;
};

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
export const webUrl = (v) => {
  if (typeof v !== "string" || v.length > 2_048 || !URL.canParse(v))
    return null;
  const url = new URL(v);
  if (url.username || url.password) return null;
  return url.protocol === "https:" ||
    (url.protocol === "http:" && LOCAL.test(url.hostname))
    ? url.href
    : null;
};

const sendable = (v) => {
  if (v === undefined) return null;
  const json = JSON.stringify(v);
  return json && json.length <= 4_096 ? JSON.parse(json) : null;
};

const compact = (o) =>
  Object.fromEntries(
    Object.entries(o).filter(([, v]) => v != null && v !== "" && v !== false),
  );

const confirmOf = (v) =>
  v && typeof v === "object"
    ? compact({
        title: text(v.title, 120) || "Are you sure?",
        text: text(v.text, 400),
        button: text(v.button, 40),
      })
    : null;

const buttonOf = (n, ctx) => {
  const label = text(n.label, 60);
  if (!label) return ctx.warn("button needs a label");
  const url = n.url == null ? null : webUrl(n.url);
  const action = ident(n.action);
  if (n.url != null && !url)
    return ctx.warn(`button "${label}" needs an https url`);
  if (!url && !action)
    return ctx.warn(`button "${label}" needs an action or a url`);
  return compact({
    type: "button",
    label,
    ...(url ? { url } : { action, data: sendable(n.data) }),
    style: pick(n.style, STYLES),
    confirm: confirmOf(n.confirm),
  });
};

const cellOf = (v) => {
  if (!v || typeof v !== "object") return { text: text(v, 500) };
  return compact({
    text: text(v.text, 500),
    time: time(v.time),
    url: webUrl(v.url),
    tone: TONES.includes(v.tone) ? v.tone : null,
    badge: v.badge === true,
    image: webUrl(v.image),
    user: text(v.user, 320),
    copy: v.copy === true,
  });
};

const number = (v) =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

const SPAN = /^[1-6]$/;

const actionsOf = (v, ctx) =>
  list(v, 8).flatMap((b) => buttonOf(b ?? {}, ctx) ?? []);

const imageOf = (v) => {
  const n = typeof v === "string" ? { url: v } : (v ?? {});
  const url = webUrl(n.url);
  return url ? { type: "image", url, alt: text(n.alt, 300) } : null;
};

const optionsOf = (v) =>
  list(v, 100).flatMap((o) => {
    const value = text(o?.value ?? o, 200);
    return value ? [{ value, label: text(o?.label, 120) || value }] : [];
  });

const field = (make) => (n, ctx) => {
  const name = ident(n.name);
  if (!name) return ctx.warn(`${n.type} needs a name`);
  return compact({
    type: n.type,
    name,
    label: text(n.label, 120) || name,
    help: text(n.help, 300),
    required: n.required === true,
    ...make(n),
  });
};

const mediaOf = (type) => (n, ctx) => {
  const url = webUrl(n.url);
  return url
    ? compact({
        type,
        url,
        title: text(n.title, 120),
        poster: webUrl(n.poster),
      })
    : ctx.warn(`${type} needs an https url`);
};

const NODES = {
  text: (n, ctx) => {
    const value = text(n.text, 8_000);
    return value
      ? compact({
          type: "text",
          text: value,
          muted: n.muted === true,
          tone: TONES.includes(n.tone) ? n.tone : null,
        })
      : ctx.warn("text needs text");
  },
  heading: (n, ctx) => {
    const value = text(n.text, 200);
    return value
      ? { type: "heading", text: value }
      : ctx.warn("heading needs text");
  },
  badges: (n) => ({
    type: "badges",
    items: list(n.items, 30).flatMap((b) => {
      const value = text(b?.text ?? b, 60);
      return value ? [{ text: value, tone: pick(b?.tone, TONES) }] : [];
    }),
  }),
  facts: (n) => ({
    type: "facts",
    items: list(n.items, 40).flatMap((f) => {
      const label = text(f?.label, 80);
      return label ? [{ label, value: cellOf(f.value) }] : [];
    }),
  }),
  table: (n, ctx) => {
    const columns = list(n.columns, 10).map((c) => ({
      label: text(c?.label ?? c, 80),
      end: c?.align === "end",
    }));
    if (!columns.length) return ctx.warn("table needs columns");
    const rows = list(n.rows, 100).map((r) => {
      const cells = Array.isArray(r) ? r : r?.cells;
      return {
        cells: columns.map((_, i) => cellOf(list(cells, 10)[i])),
        actions: actionsOf(r?.actions, ctx),
      };
    });
    return compact({
      type: "table",
      columns,
      rows,
      empty: text(n.empty, 200),
      acts: rows.some((r) => r.actions.length),
    });
  },
  image: (n, ctx) => imageOf(n) ?? ctx.warn("image needs an https url"),
  chart: (n, ctx) => {
    const series = list(n.series, 4)
      .map((s) => text(s, 60))
      .filter(Boolean);
    const points = list(n.points, 120).flatMap((p) => {
      const values = Array.isArray(p?.values) ? p.values : [p?.value];
      const read = Array.from({ length: series.length || 1 }, (_, i) =>
        number(values[i]),
      );
      return read.some((v) => v !== null)
        ? [{ label: text(p.label, 60), values: read.map((v) => v ?? 0) }]
        : [];
    });
    return points.length
      ? compact({
          type: "chart",
          kind: pick(n.kind, ["bar", "line"]),
          label: text(n.label, 120) || "Chart",
          series,
          points,
        })
      : ctx.warn("chart needs points");
  },
  post: (n, ctx) =>
    compact({
      type: "post",
      author: text(n.author, 120),
      avatar: webUrl(n.avatar),
      text: text(n.text, 8_000),
      at: time(n.at),
      url: webUrl(n.url),
      tone: TONES.includes(n.tone) ? n.tone : null,
      badge: text(n.badge, 60),
      images: list(n.images, 8).flatMap((i) => imageOf(i) ?? []),
      details: list(n.details, 6)
        .map((d) => text(d, 60))
        .filter(Boolean),
      actions: actionsOf(n.actions, ctx),
    }),
  thread: (n) => ({
    type: "thread",
    messages: list(n.messages, 100).flatMap((m) => {
      const value = text(m?.text, 4_000);
      const images = list(m?.images, 4).flatMap((i) => imageOf(i) ?? []);
      return value || images.length
        ? [
            compact({
              text: value,
              images,
              name: text(m.name, 120),
              at: time(m.at),
              mine: m.from === "user",
            }),
          ]
        : [];
    }),
  }),
  markdown: (n, ctx) => {
    const value = text(n.text, 16_000);
    return value
      ? { type: "markdown", text: value }
      : ctx.warn("markdown needs text");
  },
  code: (n, ctx) => {
    const value =
      n.json === undefined
        ? text(n.text, 32_000)
        : JSON.stringify(n.json, null, 2)?.slice(0, 32_000);
    return value
      ? compact({ type: "code", text: value, title: text(n.title, 120) })
      : ctx.warn("code needs text or json");
  },
  callout: (n, ctx) => {
    const value = text(n.text, 2_000);
    return value || n.title
      ? compact({
          type: "callout",
          title: text(n.title, 120),
          text: value,
          tone: pick(n.tone, TONES),
          actions: actionsOf(n.actions, ctx),
        })
      : ctx.warn("callout needs a title or text");
  },
  stats: (n) => ({
    type: "stats",
    items: list(n.items, 12).flatMap((s) => {
      const label = text(s?.label, 80);
      const value = text(s?.value, 60);
      return label && value
        ? [
            compact({
              label,
              value,
              note: text(s.note, 80),
              tone: TONES.includes(s.tone) ? s.tone : null,
            }),
          ]
        : [];
    }),
  }),
  progress: (n, ctx) => {
    const value = number(n.value);
    const max = number(n.max) ?? 100;
    return value !== null && max > 0
      ? {
          type: "progress",
          label: text(n.label, 120) || "Progress",
          value: clamp(value, 0, max),
          max,
          text: text(n.text, 60),
          tone: pick(n.tone, TONES),
        }
      : ctx.warn("progress needs a value and a max above 0");
  },
  rating: (n, ctx) => {
    const value = number(n.value);
    const max = clamp(Math.round(number(n.max) ?? 5), 1, 10);
    return value !== null
      ? {
          type: "rating",
          value: clamp(value, 0, max),
          max,
          text: text(n.text, 120),
        }
      : ctx.warn("rating needs a value");
  },
  item: (n, ctx) => {
    const title = text(n.title, 200);
    return title
      ? compact({
          type: "item",
          title,
          text: text(n.text, 1_000),
          image: webUrl(n.image),
          at: time(n.at),
          url: webUrl(n.url),
          badge: text(n.badge, 60),
          tone: TONES.includes(n.tone) ? n.tone : null,
          value: text(n.value, 60),
          actions: actionsOf(n.actions, ctx),
        })
      : ctx.warn("item needs a title");
  },
  user: (n, ctx) => {
    const user = text(n.user, 320);
    return user
      ? compact({
          type: "user",
          user,
          name: text(n.name, 120),
          avatar: webUrl(n.avatar),
          text: text(n.text, 200),
          actions: actionsOf(n.actions, ctx),
        })
      : ctx.warn("user needs the user's ID");
  },
  timeline: (n) => ({
    type: "timeline",
    items: list(n.items, 100).flatMap((e) => {
      const title = text(e?.title, 200);
      return title
        ? [
            compact({
              title,
              text: text(e.text, 1_000),
              at: time(e.at),
              url: webUrl(e.url),
              tone: TONES.includes(e.tone) ? e.tone : null,
            }),
          ]
        : [];
    }),
  }),
  gallery: (n, ctx) => ({
    type: "gallery",
    items: list(n.items, 60).flatMap((i) => {
      const image = imageOf(i);
      return image
        ? [
            compact({
              ...image,
              text: text(i.text, 120),
              hidden: i.hidden === true,
              actions: actionsOf(i.actions, ctx),
            }),
          ]
        : [];
    }),
  }),
  video: mediaOf("video"),
  audio: mediaOf("audio"),
  file: (n, ctx) => {
    const url = webUrl(n.url);
    const name = text(n.name, 200);
    return url && name
      ? compact({ type: "file", url, name, text: text(n.text, 120) })
      : ctx.warn("file needs a name and an https url");
  },
  diff: (n) => ({
    type: "diff",
    label: text(n.label, 120),
    before: text(n.before, 4_000),
    after: text(n.after, 4_000),
  }),
  columns: (n, ctx) => ({
    type: "columns",
    items: list(n.items, 4).map((c) => ({
      width: SPAN.test(c?.width ?? "") ? Number(c.width) : 1,
      body: ctx.walk(Array.isArray(c) ? c : c?.body, "column"),
    })),
  }),
  card: (n, ctx) => ({
    type: "card",
    ...compact({
      title: text(n.title, 120),
      badge: text(n.badge, 60),
      tone: TONES.includes(n.tone) ? n.tone : null,
      url: webUrl(n.url),
    }),
    actions: actionsOf(n.actions, ctx),
    items: ctx.walk(n.body, "card"),
  }),
  collapse: (n, ctx) => {
    const label = text(n.label, 120);
    return label
      ? {
          type: "collapse",
          label,
          open: n.open === true,
          items: ctx.walk(n.body, "collapse"),
        }
      : ctx.warn("collapse needs a label");
  },
  form: (n, ctx) => {
    const submit = buttonOf({ label: "Save", ...n.submit, url: null }, ctx);
    return submit
      ? {
          type: "form",
          inline: n.inline === true,
          submit,
          items: ctx.fields(n.body, "form"),
        }
      : null;
  },
  row: (n, ctx) => ({ type: "row", items: ctx.walk(n.items, "row") }),
  tabs: (n, ctx) => ({
    type: "tabs",
    items: list(n.items, 8).flatMap((tab) => {
      const label = text(tab?.label, 60);
      return label ? [{ label, body: ctx.walk(tab.body, "tab") }] : [];
    }),
  }),
  divider: () => ({ type: "divider" }),
  button: buttonOf,
  menu: (n, ctx) => {
    const items = actionsOf(n.items, ctx);
    return items.length
      ? { type: "menu", label: text(n.label, 60) || "More", items }
      : ctx.warn("menu needs items");
  },
  frame: (n, ctx) => {
    const url = webUrl(n.url);
    return url
      ? {
          type: "frame",
          url,
          title: text(n.title, 120) || "Embedded page",
          height: Math.min(900, Math.max(80, Number(n.height) || 320)),
        }
      : ctx.warn("frame needs an https url");
  },
  input: field((n) => ({
    kind: pick(n.kind, [
      "text",
      "number",
      "email",
      "url",
      "date",
      "time",
      "datetime-local",
      "tel",
      "search",
      "color",
    ]),
    value: text(n.value, 1_000),
    placeholder: text(n.placeholder, 200),
  })),
  textarea: field((n) => ({
    value: text(n.value, 8_000),
    placeholder: text(n.placeholder, 200),
  })),
  select: field((n) => ({
    value: text(n.value, 200),
    options: optionsOf(n.options),
  })),
  switch: field((n) => ({ on: n.on === true })),
  radio: field((n) => ({
    value: text(n.value, 200),
    options: optionsOf(n.options),
  })),
  checkboxes: field((n) => ({
    values: list(n.values, 100).map((v) => text(v, 200)),
    options: optionsOf(n.options),
  })),
  slider: field((n) => {
    const min = number(n.min) ?? 0;
    const max = Math.max(min + 1, number(n.max) ?? 100);
    return {
      min: String(min),
      max: String(max),
      step: String(Math.max(0.01, number(n.step) ?? 1)),
      value: String(clamp(number(n.value) ?? min, min, max)),
      unit: text(n.unit, 20),
    };
  }),
};

export const FIELDS = new Set([
  "input",
  "textarea",
  "select",
  "switch",
  "radio",
  "checkboxes",
  "slider",
]);

const walker = () => {
  const warnings = [];
  let left = MAX_NODES;
  let depth = 0;
  let form = false;
  const warn = (message) => {
    if (warnings.length < 20) warnings.push(message);
    return null;
  };
  const walk = (nodes, where) => {
    if (nodes == null) return [];
    if (!Array.isArray(nodes)) {
      warn(`${where} needs a list of components`);
      return [];
    }
    if (depth >= MAX_DEPTH) {
      warn(`components can be nested ${MAX_DEPTH} levels deep`);
      return [];
    }
    depth++;
    const out = [];
    for (const n of nodes) {
      if (left-- <= 0) {
        warn(`a panel can have ${MAX_NODES} components`);
        break;
      }
      if (!Object.hasOwn(NODES, n?.type ?? "")) {
        warn(`unknown component ${JSON.stringify(n?.type ?? null)}`);
        continue;
      }
      if (FIELDS.has(n.type) && !form) {
        warn(`${n.type} only works in a form or a modal`);
        continue;
      }
      const node = NODES[n.type](n, { warn, walk, fields });
      if (!node) continue;
      const id = ident(n.id);
      const hover = n.hover && plain(n.hover, "hover");
      out.push({ ...node, ...(id && { id }), ...(hover?.length && { hover }) });
    }
    depth--;
    return out;
  };
  const walkAs = (inForm) => (nodes, where) => {
    const before = form;
    form = inForm;
    const out = walk(nodes, where);
    form = before;
    return out;
  };
  const fields = walkAs(true);
  const plain = walkAs(false);
  return { warnings, walk, fields };
};

const modalOf = (v, tree) => {
  const title = text(v.title, 120);
  if (!title) return tree.warnings.push("modal needs a title") && null;
  const action = ident(v.submit?.action);
  return compact({
    title,
    text: text(v.text, 600),
    body: tree.fields(v.body, "modal"),
    submit: action
      ? compact({
          action,
          label: text(v.submit.label, 60) || "Save",
          style: v.submit.style === "danger" ? "danger" : "primary",
          data: sendable(v.submit.data),
        })
      : null,
  });
};

export function readPanel(input) {
  const tree = walker();
  if (!Array.isArray(input?.body))
    return { error: "The answer needs a body, a list of components" };
  const body = tree.walk(input.body, "body");
  const refresh = Number(input.refresh);
  return {
    body,
    ...(refresh > 0 && { refresh: clamp(refresh, 5, 3_600) }),
    warnings: tree.warnings,
  };
}

export function readAnswer(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { error: "The answer has to be a JSON object" };
  const tree = walker();
  const wait = Number(input.wait);
  if (wait > 0) return { wait: Math.min(30, Math.max(1, wait)), warnings: [] };
  const errors = Object.entries(input.errors ?? {})
    .slice(0, 20)
    .flatMap(([k, v]) => (ident(k) && text(v) ? [[k, text(v, 300)]] : []));
  const change = (v, where) => {
    const id = ident(v?.id);
    return id ? { id, body: tree.walk(v.body, where) } : null;
  };
  return {
    ...compact({
      body: Array.isArray(input.body) ? tree.walk(input.body, "body") : null,
      update: change(input.update, "update"),
      reload: input.reload === true,
      toast: text(input.toast?.text ?? input.toast, 200)
        ? {
            text: text(input.toast?.text ?? input.toast, 200),
            error: input.toast?.tone === "danger",
          }
        : null,
      modal: input.modal ? modalOf(input.modal, tree) : null,
      errors: errors.length ? Object.fromEntries(errors) : null,
    }),
    warnings: tree.warnings,
  };
}

const NESTED = new Set(["row", "card", "collapse", "form"]);

const mapInside = (n, map) => {
  if (NESTED.has(n.type)) return { ...n, items: map(n.items) };
  if (n.type === "tabs" || n.type === "columns")
    return {
      ...n,
      items: n.items.map((part) => ({ ...part, body: map(part.body) })),
    };
  return n;
};

export const replaceNode = (nodes, id, body) =>
  nodes.flatMap((n) =>
    n.id === id
      ? body
      : [mapInside(n, (inside) => replaceNode(inside, id, body))],
  );

export function startingValues(nodes = [], out = {}) {
  for (const n of nodes) {
    if (n.type === "switch") out[n.name] = !!n.on;
    else if (n.type === "checkboxes") out[n.name] = n.values ?? [];
    else if (FIELDS.has(n.type)) out[n.name] = n.value ?? "";
    if (n.type !== "form")
      mapInside(n, (inside) => {
        startingValues(inside, out);
        return inside;
      });
  }
  return out;
}

export const linkUsers = (nodes, link) =>
  nodes.map((node) => {
    const n = node.hover
      ? { ...node, hover: linkUsers(node.hover, link) }
      : node;
    if (n.type === "user") return { ...n, account: link(n.user) };
    const cell = (c) => (c.user ? { ...c, account: link(c.user) } : c);
    if (n.type === "table")
      return {
        ...n,
        rows: n.rows.map((r) => ({ ...r, cells: r.cells.map(cell) })),
      };
    if (n.type === "facts")
      return {
        ...n,
        items: n.items.map((f) => ({ ...f, value: cell(f.value) })),
      };
    return mapInside(n, (inside) => linkUsers(inside, link));
  });
