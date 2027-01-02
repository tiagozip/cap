import { laneOrder } from "../../../../src/policy/rule-order.js";
import { locale } from "../../lib/locale.js";
import { navigate } from "../../lib/state.svelte.js";
import {
  botOfRule,
  stageOf,
  warmImpact,
} from "../../polish/protection/impact.js";
import { accountsOn } from "../keyTabs.js";
import { ruleDraft } from "../rules/draft.svelte.js";
import { listOf, listOptions, sharedAction } from "../rules/list-actions.js";
import { rulePieces, subjectOf } from "../rules/rules.js";
import { createRules } from "../rules/store.svelte.js";

const isAccountRule = (r) => (r.stage ?? stageOf(r)) === "account";

export const SECOND_PUZZLE = "Adds a second, longer puzzle";

export const optionsFor = (stage) => [
  "allow",
  "none",
  "flag",
  stage === "account" ? "challenge" : "harder",
  "block",
];

export const shapeOf = (r) =>
  JSON.stringify(
    r.conditions.map(({ field, op, value, header }) => [
      field,
      op,
      field === "account_list" ? "" : (value ?? ""),
      header ?? "",
    ]),
  );

const grouped = (list, keyOf) => {
  const groups = new Map();
  for (const item of list) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
};

export const bySeen = (rows) =>
  rows.toSorted((a, b) => (b.count ?? 0) - (a.count ?? 0));

export const search = (groups, query) => {
  const q = query.trim().toLowerCase();
  return groups
    .map((g) => ({
      ...g,
      rows: q
        ? g.rows.filter((r) =>
            `${r.title} ${r.note ?? ""} ${g.label}`.toLowerCase().includes(q),
          )
        : g.rows,
    }))
    .filter((g) => g.rows.length);
};

export function createRuleBook(sk, { kept, account = false }) {
  const store = createRules(sk);
  const book = $state({
    moves: { ...kept },
    editor: null,
    preparing: false,
  });
  const rules = $derived(
    store.rules.map((r) => {
      const move = book.moves[r.id];
      if (!move) return r;
      return {
        ...r,
        ...move,
        ...(move.action === "harder" && {
          factor: move.factor ?? r.factor ?? 2,
        }),
      };
    }),
  );
  const savedAction = $derived(
    new Map(store.rules.map((r) => [r.id, r.action])),
  );
  const own = $derived(rules.filter((r) => isAccountRule(r) === account));
  const beforeMoves = () =>
    Object.fromEntries(
      Object.keys(book.moves).flatMap((id) => {
        const was = store.rules.find((r) => r.id === id);
        if (!was) return [];
        const { action, enabled, factor } = $state.snapshot(was);
        return [
          [
            id,
            {
              action,
              enabled,
              name: subjectOf(was.name),
              ...(factor && { factor }),
            },
          ],
        ];
      }),
    );
  const moved = $derived(own.filter((r) => book.moves[r.id]));
  const shapes = $derived(grouped(own, shapeOf));

  const ruleWeek = (list) => () => {
    const all = list
      .map((r) => store.activity[r.id]?.series)
      .filter((s) => s?.length);
    return all[0]?.map((_, i) => all.reduce((n, s) => n + (s[i] ?? 0), 0));
  };

  const misfireOf = (r) => {
    const back = store.activity[r.id]?.returned;
    if (!r.enabled || !(back?.verified >= 3)) return null;
    const share = back.verified / back.visitors;
    return share >= 0.05
      ? {
          text: `${Math.round(share * 100)}% verified later`,
          title: `${back.verified.toLocaleString(locale)} of ${back.visitors.toLocaleString(locale)} visitors it blocked last week were verified later`,
          tip: `${back.verified.toLocaleString(locale)} of ${back.visitors.toLocaleString(locale)} blocked last week`,
        }
      : null;
  };

  function setRule(id, value) {
    const was = store.rules.find((r) => r.id === id);
    const next =
      value === "none"
        ? { action: book.moves[id]?.action ?? was.action, enabled: false }
        : { action: value, enabled: true };
    if (next.action === was.action && next.enabled === was.enabled) {
      delete book.moves[id];
      return;
    }
    book.moves[id] =
      next.action === was.action
        ? next
        : { ...next, name: subjectOf(was.name) };
  }

  const noteOf = (r) => {
    const pieces = rulePieces(r, store.lists);
    return { pieces, note: pieces.map((p) => p.text ?? p).join(" ") };
  };

  const savedValue = (r) => (r?.enabled ? r.action : "none");

  const buildRow = (r) => {
    const edit = () => {
      book.editor = { rule: r };
    };
    return {
      id: `rule:${r.id}`,
      title: subjectOf(r.name),
      ...(!botOfRule(r) && noteOf(r)),
      bot: botOfRule(r)?.id,
      rules: [r],
      expires: r.expires,
      value: r.enabled ? r.action : "none",
      options: optionsFor(stageOf(r)),
      set: (v) => setRule(r.id, v),
      factor: r.enabled && r.action === "harder" ? (r.factor ?? 2) : null,
      about: stageOf(r) === "redeem" ? { harder: SECOND_PUZZLE } : {},
      count: store.activity[r.id]?.hits ?? 0,
      week: ruleWeek([r]),
      filter:
        savedAction.get(r.id) === "flag" ? `flag:rule:${r.id}` : `rule:${r.id}`,
      misfire: misfireOf(r),
      changed: !!book.moves[r.id],
      was: savedValue(store.rules.find((x) => x.id === r.id)),
      open: edit,
      warm: () => warmImpact(sk, r),
      menu: [
        { icon: "edit", label: "Edit", run: edit },
        {
          icon: "duplicate",
          label: "Duplicate",
          run: () => {
            const copy = $state.snapshot(r);
            delete copy.id;
            delete copy.stage;
            delete copy.expires;
            book.editor = {
              rule: { ...copy, name: `${r.name} copy`.slice(0, 80) },
              fresh: true,
            };
          },
        },
        {
          icon: "trash",
          label: "Delete",
          danger: true,
          run: () => {
            delete book.moves[r.id];
            store.remove(r.id);
          },
        },
      ],
    };
  };

  const built = $derived.by(() => {
    store.activity;
    store.lists;
    savedAction;
    return new WeakMap();
  });
  const ruleRow = (r) => {
    if (book.moves[r.id]) return buildRow(r);
    const hit = built.get(r);
    if (hit) return hit;
    const row = buildRow(r);
    built.set(r, row);
    return row;
  };

  const listRow = (id, list) => {
    const busy = list.filter((r) => store.activity[r.id]?.hits);
    return {
      ...ruleRow(list[0]),
      id: `list:${id}`,
      rules: list,
      expires: list.length === 1 ? list[0].expires : null,
      title:
        store.lists.find((l) => l.id === id)?.name ?? subjectOf(list[0].name),
      note: "",
      pieces: null,
      value: sharedAction(list),
      options: listOptions(list),
      set: (v) => {
        for (const r of list)
          setRule(r.id, optionsFor(stageOf(r)).includes(v) ? v : "none");
      },
      count: busy.reduce((n, r) => n + store.activity[r.id].hits, 0),
      filter: busy.length === 1 ? `rule:${busy[0].id}` : null,
      week: ruleWeek(list),
      changed: list.some((r) => book.moves[r.id]),
      was: sharedAction(
        list.map((r) => store.rules.find((x) => x.id === r.id) ?? r),
      ),
      href: `/keys/${sk}/lists/${encodeURIComponent(id)}`,
      ...(list.length > 1 && { menu: null }),
    };
  };

  const rowsOf = (list) => {
    const listed = new Map(
      [...grouped(list, listOf)].filter(
        ([id, group]) => id && sharedAction(group) !== null,
      ),
    );
    return list.flatMap((r) => {
      const id = listOf(r);
      const group = listed.get(id);
      if (!group) return [ruleRow(r)];
      return group[0] === r ? [listRow(id, group)] : [];
    });
  };

  const known = $derived(new Set(store.rules.map(shapeOf)));

  async function usePreset(t) {
    book.preparing = true;
    const rule = await store.fromTemplate(t);
    book.preparing = false;
    if (rule) book.editor = { rule, fresh: true };
  }

  const elsewhere = (rule) =>
    (stageOf(rule) === "account") !== account &&
    (account || accountsOn(sk)) &&
    (account ? "protection" : "account-settings");

  const follow = (tab) =>
    navigate({ view: "key", siteKey: sk, tab, query: "section=rules" });

  async function saveRule(rule) {
    const res = await store.save(rule);
    if (!res.success) return res;
    delete book.moves[rule.id];
    const tab = elsewhere(rule);
    if (tab) follow(tab);
    return res;
  }

  $effect(() => {
    if (!store.ready || store.stale || store.failed) return;
    const rule =
      ruleDraft.rule ?? store.rules.find((r) => r.id === ruleDraft.edit);
    if (!rule) {
      ruleDraft.edit = null;
      return;
    }
    const tab = elsewhere(rule);
    if (tab) return follow(tab);
    book.editor = { rule: $state.snapshot(rule), fresh: !!ruleDraft.rule };
    ruleDraft.rule = null;
    ruleDraft.edit = null;
  });

  return {
    store,
    book,
    setRule,
    rowsOf,
    ruleRow,
    usePreset,
    saveRule,
    unused: (templates) => templates.filter((t) => !known.has(shapeOf(t.rule))),
    ready: async () => {
      if (store.stale || store.failed) await store.reload();
      return !store.stale && !store.failed;
    },
    others: () => laneOrder($state.snapshot(rules)),
    get rules() {
      return rules;
    },
    get own() {
      return own;
    },
    beforeMoves,
    get moved() {
      return moved;
    },
    get shapes() {
      return shapes;
    },
  };
}
