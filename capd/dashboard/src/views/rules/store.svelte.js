import { laneOrder } from "../../../../src/policy/rule-order.js";
import { api, qs } from "../../lib/api.js";
import {
  fetchRules,
  loadCatalog,
  setRuleNames,
} from "../../lib/catalog.svelte.js";
import { toast, undoable } from "../../lib/ui.svelte.js";
import { loadMetricFields } from "../accounts/metrics.js";
import { ruleCache } from "./draft.svelte.js";
import { dropHistory } from "./history-ahead.js";
import { VIP_LIST_NAME } from "./templates.js";

const COUNTS_WITHIN = 400;

const bare = ({ scope, stage, ...rule }) => rule;

export function createRules(sk, { rulesOnly = false } = {}) {
  const kept = ruleCache.get(sk);
  const cached = rulesOnly || !kept?.partial ? kept : null;
  const partial = rulesOnly && (!cached || cached.partial);
  const fetchLists = () =>
    rulesOnly ? null : api("GET", `/lists?project=${sk}`);
  let rules = $state.raw(cached?.rules ?? []);
  let lists = $state(cached?.lists ?? []);
  let activity = $state.raw(cached?.activity ?? {});
  let ready = $state(!!cached);
  let counted = $state(!!cached?.activity);
  if (!counted)
    setTimeout(() => {
      counted = true;
    }, COUNTS_WITHIN);
  let loaded = cached?.activity;
  let stale = $state(true);
  let failed = $state(false);
  let seen = cached?.rules ?? [];
  let wanted = false;
  let recount = false;
  let version = 0;
  let queue = Promise.resolve();

  const remember = () => {
    ruleCache.set(sk, {
      ...$state.snapshot({ rules, lists }),
      activity: loaded,
      partial,
    });
    setRuleNames(sk, rules);
  };

  async function loadActivity() {
    recount = false;
    const res = await api(
      "GET",
      `/keys/${sk}/rules/stats${qs({ range: "7d" })}`,
    );
    counted = true;
    if (!res?.rules) return;
    activity = loaded = res.rules;
    if (ready && !failed) remember();
  }

  const want = () => {
    if (wanted) return;
    wanted = true;
    queueMicrotask(loadActivity);
  };

  async function refresh() {
    const mine = version;
    const metrics =
      !rulesOnly && loadCatalog().then(() => loadMetricFields(sk));
    const loading = Promise.all([fetchRules(sk), fetchLists(), metrics]);
    if (wanted) loadActivity();
    const [r, l] = await loading;
    if (mine !== version) return;
    failed = !Array.isArray(r);
    if (!failed) {
      rules = r;
      seen = r;
    }
    if (Array.isArray(l)) lists = l;
    ready = true;
    stale = false;
    if (!failed) remember();
  }

  function put(next) {
    const mine = ++version;
    const turn = queue.then(async () => {
      const found = fetchLists();
      const res = await api("PUT", `/keys/${sk}/rules`, {
        rules: laneOrder(next).map(bare),
        base: seen,
        clearAccountRules:
          seen.some((r) => r.scope === "project") &&
          !seen.some(
            (r) => r.scope === "project" && next.some((x) => x.id === r.id),
          ),
      });
      dropHistory();
      const saved = Array.isArray(res?.rules);
      if (saved) {
        const actions = new Map(seen.map((r) => [r.id, r.action]));
        recount ||= res.rules.some((r) => actions.get(r.id) !== r.action);
        seen = res.rules;
      }
      if (mine !== version) return res;
      if (!saved) {
        await refresh();
        return res;
      }
      const l = await found;
      if (mine !== version) return res;
      rules = res.rules;
      if (Array.isArray(l)) lists = l;
      ready = true;
      stale = failed = false;
      remember();
      if (wanted && recount) loadActivity();
      return res;
    });
    queue = turn.catch(() => {});
    return turn;
  }

  const current = () => $state.snapshot(rules).map(bare);

  async function remove(id) {
    const gone = current().find((r) => r.id === id);
    if (!gone) return;
    rules = rules.filter((r) => r.id !== id);
    const res = await put(current());
    if (!res?.success) {
      toast(res?.error || "Couldn't delete the rule", "error");
      return;
    }
    undoable({
      message: `${gone.name} deleted`,
      commit: () => null,
      undo: async () => {
        const back = await put([...current(), gone]);
        if (!back?.success)
          toast(back?.error || "Couldn't bring the rule back", "error");
      },
    });
  }

  async function save(rule) {
    if (stale || failed) await refresh();
    if (stale || failed)
      return {
        success: false,
        error: "Couldn't load this key's other rules. Try again in a moment.",
      };
    const all = current();
    const known = all.some((r) => r.id === rule.id);
    const res = await put(
      known ? all.map((r) => (r.id === rule.id ? rule : r)) : [...all, rule],
    );
    if (res?.success) toast(known ? "Rule saved" : "Rule added");
    return res ?? { success: false };
  }

  async function vipList() {
    const vip = lists.find((l) => l.name === VIP_LIST_NAME);
    if (vip) return vip.id;
    const res = await api("POST", "/lists", {
      name: VIP_LIST_NAME,
      project: sk,
    });
    if (!res?.id) {
      toast(res?.error || `Couldn't create the ${VIP_LIST_NAME} list`, "error");
      return null;
    }
    toast(
      `Created the ${VIP_LIST_NAME} list. Add accounts to it from the rule.`,
    );
    return res.id;
  }

  async function fromTemplate(t) {
    const rule = { ...structuredClone(t.rule), enabled: true };
    if (!t.needs) return rule;
    const id = await vipList();
    if (!id) return null;
    if (!lists.some((l) => l.id === id)) {
      const l = await api("GET", `/lists?project=${sk}`);
      if (Array.isArray(l)) lists = l;
    }
    for (const c of rule.conditions)
      if (c.field === "account_list") c.value = id;
    return rule;
  }

  $effect(() => {
    const tick = setInterval(() => {
      if (wanted && document.visibilityState === "visible" && !stale && !failed)
        loadActivity();
    }, 60_000);
    return () => clearInterval(tick);
  });

  refresh();

  return {
    get rules() {
      return rules;
    },
    get lists() {
      return lists;
    },
    get activity() {
      want();
      return activity;
    },
    get counted() {
      want();
      return counted;
    },
    get ready() {
      return ready;
    },
    get stale() {
      return stale;
    },
    get failed() {
      return failed;
    },
    current,
    put,
    save,
    remove,
    fromTemplate,
    reload: () => queue.then(refresh),
  };
}
