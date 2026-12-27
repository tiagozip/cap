<script>
import { onMount, tick } from "svelte";
import {
  Button,
  Dialog,
  Icon,
  LoadError,
  Menu,
  MenuItem,
  MenuSub,
  PageHeader,
  SectionNav,
} from "../../components/cap/index.js";
import {
  Card,
  CardContent,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { locale } from "../../lib/locale.js";
import { trackSections } from "../../lib/sections.svelte.js";
import { app, loadKeys, navigate, projectOf } from "../../lib/state.svelte.js";
import { toast, undoable } from "../../lib/ui.svelte.js";
import { describe } from "../../polish/key-settings/changes.js";
import SaveBar from "../../polish/key-settings/SaveBar.svelte";
import { calm } from "../../polish/protection/motion.js";
import { editorLists, loadCustomSignals } from "../accounts/custom-signals.js";
import { lazy } from "../accounts/lazy.js";
import Metrics from "../accounts/Metrics.svelte";
import { keep, recall } from "../accounts/place.js";
import ChoiceHint from "../protection/ChoiceHint.svelte";
import { details } from "../protection/details/details.svelte.js";
import RuleDetails from "../protection/details/RuleDetails.svelte";
import { accountDraft } from "../protection/draft.js";
import EmailChecks from "../protection/EmailChecks.svelte";
import PointSettings from "../protection/PointSettings.svelte";
import RuleGroup from "../protection/RuleGroup.svelte";
import {
  bySeen,
  createRuleBook,
  search,
  shapeOf,
} from "../protection/rule-book.svelte.js";
import { warmHistory } from "../rules/history-ahead.js";
import RuleHistory from "../rules/RuleHistory.svelte";
import { ACTION_LABELS, subjectOf } from "../rules/rules.js";
import { ACCOUNT_TEMPLATES } from "../rules/templates.js";
import Accounts from "./Accounts.svelte";
import Connectors from "./Connectors.svelte";
import {
  ACCOUNT_LIMITS,
  accountChangesOf,
  accountFormFrom,
  accountPayloadOf,
  badDomain,
  CODE_LIMIT_FIELDS,
  EMAIL_CLASSES,
  EMAIL_SIGNALS,
  keepEdits,
  withChanges,
} from "./form.js";
import { SENSITIVITY, sensitivityOf, THRESHOLD_FIELDS } from "./sensitivity.js";

const STATES = [
  ["off", "Off", "No login or signup checks", "shieldOff"],
  ["observe", "Only record", "Your own rules still act", "eye"],
  ["enforce", "Act", "Codes, blocks and harder puzzles", "shieldFill"],
];
const SCORES = ["takeover", "abuse", "bot"];
const FOLD_AFTER = 10;

const sk = app.key.siteKey;
const project = projectOf(sk);
const pid = project?.id ?? sk;
const kept = accountDraft.get(pid);

const baseline = $derived(accountFormFrom(app.key?.config?.account));
const rulebook = createRuleBook(sk, { kept: kept?.moves, account: true });
const { store, book } = rulebook;
let checkMoves = $state({ ...kept?.checkMoves });
let form = $state(
  kept
    ? keepEdits(accountFormFrom(app.key.config?.account), kept.base, kept.form)
    : accountFormFrom(app.key.config?.account),
);
let errors = $state({});
let failure = $state("");
let saving = $state("");
let bar = $state();
let failing = $state(0);
let turningOff = $state(false);
let historyOpen = $state(false);
let query = $state("");
let listing = $state(false);
let scoring = $state(null);
let scoreLists = $state([]);
const metricsKey = `metrics-used|${sk}`;
let metricsUsed = $state(!!recall(metricsKey));
let metricsKnown = $state(recall(metricsKey) != null);

const mode = $derived(
  !form.accountEnabled ? "off" : form.accountEnforce ? "enforce" : "observe",
);
const setMode = (next) => {
  form.accountEnabled = next !== "off";
  if (next !== "off") form.accountEnforce = next === "enforce";
};
const stepMode = (event, i) => {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
    event.key
  ];
  const next = STATES[i + by];
  if (!next) return;
  event.preventDefault();
  event.currentTarget.parentElement.children[i + by].focus();
  setMode(next[0]);
};

const checksKey = `signals|${sk}|7d`;
let found = $state.raw(recall(checksKey));
let checksError = $state("");
let quality = $state.raw(null);
async function loadChecks() {
  const res = await api("GET", `/keys/${sk}/signals${qs({ range: "7d" })}`);
  checksError = res?.signals ? "" : res?.error || "The server didn't answer";
  if (checksError) return;
  keep(checksKey, res);
  found = res;
}
loadChecks();
api("GET", `/keys/${sk}/review/quality`).then((res) => {
  if (res && !res.error) quality = res;
});
api("GET", `/keys/${sk}/metrics?top=0`).then((res) => {
  metricsKnown = true;
  if (!res?.metrics) return;
  const used = res.metrics.some((m) => !m.builtin || m.rules?.length);
  keep(metricsKey, used);
  if (used) metricsUsed = true;
});

const conditionOf = (s) =>
  s.kind === "signal"
    ? { field: "account_signal", op: "has", value: s.id }
    : { field: "flag", op: "has", value: s.flag };
const signalShape = (s) => shapeOf({ conditions: [conditionOf(s)] });
const ruleFor = $derived(
  new Map(
    store.rules.filter((r) => !r.unless?.length).map((r) => [shapeOf(r), r]),
  ),
);
const checks = $derived.by(() => {
  const all = found?.signals ?? [];
  const parents = new Set(
    all.filter((s) => s.kind === "signal").map((s) => s.id),
  );
  return all.filter((s) => !(s.adds && parents.has(s.adds)));
});
const ofEmail = new Set(Object.values(EMAIL_SIGNALS));
const checkRules = $derived(
  new Set(checks.map((s) => ruleFor.get(signalShape(s))?.id).filter(Boolean)),
);
const isCheckRule = (r) =>
  checkRules.has(r.id) ||
  (!found &&
    !checksError &&
    r.conditions.length === 1 &&
    r.conditions[0].field === "account_signal");

const checkSaved = (s) => {
  const rule = s.kind === "signal" ? ruleFor.get(signalShape(s)) : null;
  const off = !!s.override?.off || s.custom?.enabled === false;
  return {
    value: off ? "none" : rule?.enabled ? rule.action : "flag",
    weights: s.tunable
      ? Object.fromEntries(
          SCORES.map((k) => [k, s.override?.[k] ?? s.defaults[k]]),
        )
      : { ...s.weights },
  };
};
const checkNow = (s) => ({ ...checkSaved(s), ...checkMoves[s.id] });
const isSaved = (s, move) =>
  JSON.stringify(move) === JSON.stringify(checkSaved(s));

function setCheck(s, patch) {
  const next = { ...checkNow(s), ...patch };
  if (isSaved(s, next)) delete checkMoves[s.id];
  else checkMoves[s.id] = $state.snapshot(next);
}

const NOTES = {
  multiple_accounts_per_device: (l) => `${l.deviceAccounts}+ accounts in a day`,
  high_activity_device: (l) => `${l.deviceAttempts}+ attempts in an hour`,
  high_activity_account: (l) =>
    `${l.accountAttempts}+ attempts or codes in an hour`,
  high_activity_ip: (l) =>
    `${l.ipAccounts}+ accounts, most failing, or ${l.ipSendsPerHour}+ codes in an hour`,
  busy_network_browser: (l) => `${l.networkBrowserAccounts}+ accounts in a day`,
  account_ring: () => "5+ linked accounts",
  signup_surge: (l) => `${l.signupSurge}+ signups in 5 minutes`,
  impossible_travel: (l) => `Over ${l.travelKm} km apart at plane speed`,
  ip_many_accounts: (l) => `${l.ipAccounts}+ accounts in an hour`,
  ip_many_signups: (l) => `${l.ipSignups}+ signups in an hour`,
  ip_many_sends: (l) => `${l.ipSendsPerHour}+ codes or links in an hour`,
  ip_many_send_accounts: (l) => `${l.ipSendAccounts}+ accounts in an hour`,
  network_many_accounts: (l) => `${l.asnAccounts}+ accounts in an hour`,
  password_spray: (l) => `${l.sprayAccounts}+ accounts in an hour`,
  account_many_failures: (l) => `${l.accountFailures}+ failed logins in a day`,
  account_many_sends: (l) => `${l.sendsPerHour}+ codes or links in an hour`,
  phone_many_sms: (l) => `${l.smsPerPhoneHour}+ texts in an hour`,
  new_network_after_failures: (l) =>
    `${l.newNetworkFailures}+ failed logins in a day`,
  account_many_networks: (l) => `${l.accountNetworks}+ networks in an hour`,
  account_many_success_networks: (l) =>
    `${l.successNetworks}+ networks in a day`,
  dormant_new_country: (l) => `${l.dormantDays}+ days inactive`,
  dormant_new_network: () => "A year inactive",
  email_domain_burst: (l) => `${l.domainSignups}+ signups in an hour`,
  high_takeover_risk: (l) => `Score of ${l.takeoverScore} or more`,
  high_abuse_risk: (l) => `Score of ${l.abuseScore} or more`,
};

const pointsText = (weights) => {
  const [name, n] = Object.entries(weights).reduce((a, b) =>
    b[1] > a[1] ? b : a,
  );
  return n
    ? `Lets the user through, tells your server and adds ${n} points to the ${name} score`
    : "Lets the user through and tells your server";
};

const checkRow = (s) => {
  const now = checkNow(s);
  const judged = quality?.signals?.[s.flag];
  const off = now.value === "none";
  const acts = s.kind === "signal";
  return {
    id: `check:${s.id}`,
    flag: s.flag,
    filter: `flag:${s.flag}`,
    weights: now.weights,
    last: s.last,
    custom: !!s.custom,
    conditions: s.custom,
    title: s.name,
    note: s.custom
      ? (s.description ?? "")
      : (NOTES[s.id]?.(form.accountLimits) ?? ""),
    hover: s.custom ? "" : (s.description ?? ""),
    points: off ? 0 : Math.max(0, ...Object.values(now.weights)),
    value: now.value,
    options: [
      ...(acts ? ["allow"] : []),
      ...(s.tunable || s.custom ? ["none"] : []),
      "flag",
      ...(acts ? ["challenge", "block"] : []),
    ],
    why: acts
      ? "Cap always records this one"
      : "Cap decides what to do when this one fires",
    about: {
      allow: "Lets the user through and skips your other account rules",
      none: "Cap ignores it on every key in this project",
      flag: pointsText(now.weights),
      block: "Tells your site to turn the user away",
    },
    set: (value) => setCheck(s, { value }),
    count: s.events,
    wide: true,
    week: () => s.series,
    seen: `/keys/${sk}/signals/${s.id}`,
    misfire:
      judged?.legit >= 2 && judged.legit > judged.fraud
        ? {
            text: `${judged.legit} of ${judged.legit + judged.fraud} reviewed accounts were safe`,
            title: "Accounts it fired on that you marked safe",
          }
        : null,
    changed: !!checkMoves[s.id],
    settings: s.tunable && !off ? s.id : null,
    menu: [
      ...(s.custom
        ? [{ icon: "edit", label: "Edit", run: () => editCheck(s.custom) }]
        : []),
      {
        icon: "user",
        label: "See who it fired on",
        run: () =>
          navigate({ view: "key", siteKey: sk, tab: "signals", id: s.id }),
      },
    ],
  };
};

let mailCounts = $state.raw(null);
api(
  "GET",
  `/keys/${sk}/analytics/top${qs({ range: "7d", dims: "flag", f: "action:signup", limit: 100, keys: "all" })}`,
).then((top) => {
  if (!top?.error)
    mailCounts = new Map((top?.flag ?? []).map((r) => [r.value, r.n]));
});

const STRENGTH = ["flag", "challenge", "block"];
const mailValue = (action, check) => {
  if (action === "off") return "none";
  if (check === "allow") return "allow";
  if (check === "none") return action === "flag" ? "none" : action;
  return STRENGTH[Math.max(STRENGTH.indexOf(action), STRENGTH.indexOf(check))];
};
const mailCheck = (id) => checks.find((s) => s.id === EMAIL_SIGNALS[id]);
const mailNow = (id) => {
  const s = mailCheck(id);
  return mailValue(form.accountEmail[id], s ? checkNow(s).value : "flag");
};
const mailWas = (id) => {
  const s = mailCheck(id);
  return mailValue(baseline.accountEmail[id], s ? checkSaved(s).value : "flag");
};

function setMail(id, value) {
  const s = mailCheck(id);
  form.accountEmail[id] =
    value === "none" ? "off" : value === "allow" ? "flag" : value;
  if (s) setCheck(s, { value: value === "allow" ? "allow" : "flag" });
}

const mailWeek = async (flag) => {
  const res = await api("POST", `/keys/${sk}/explore`, {
    range: "7d",
    filters: {
      $and: [
        { field: "type", op: "eq", value: "account" },
        { field: "action", op: "starts", value: "signup" },
        { field: "flag", op: "eq", value: flag },
      ],
    },
    pageSize: 1,
  });
  return res?.series?.points.map((p) => p.n);
};

const fraudList = `frd_${pid}`;
const mailRow = ([id, title, example]) => {
  const s = mailCheck(id);
  const value = mailNow(id);
  const flag = `email:${id}`;
  const row = s && checkRow(s);
  return {
    ...row,
    id: `email:${id}`,
    flag,
    title,
    note: "",
    hover: s?.description,
    pieces: example ? [{ text: example }] : null,
    points: value === "none" ? 0 : row?.points,
    value,
    options: [...(s ? ["allow"] : []), "none", "flag", "challenge", "block"],
    set: (v) => setMail(id, v),
    count: mailCounts ? (mailCounts.get(flag) ?? 0) : null,
    wide: true,
    week: () => mailWeek(flag),
    seen: null,
    filter: [`flag:${flag}`, "action:signup"],
    changed: value !== mailWas(id) || !!row?.changed,
    settings: s?.tunable && value !== "none" ? s.id : null,
    menu: [
      ...(row?.menu ?? []),
      ...(id === "fraudulent"
        ? [
            {
              icon: "list",
              label: "Edit domains",
              run: () =>
                navigate({
                  view: "key",
                  siteKey: sk,
                  tab: "lists",
                  id: fraudList,
                }),
            },
          ]
        : []),
    ],
  };
};
const mailGroup = $derived({
  id: "email",
  label: "Email checks",
  icon: "inbox",
  rows: EMAIL_CLASSES.map(mailRow),
});
const mailRecommended = $derived(
  EMAIL_CLASSES.every(
    ([id, , , action]) => mailNow(id) === (action === "off" ? "none" : action),
  ),
);

const DIALOGS = {
  list: lazy(() => import("../accounts/ListFormDialog.svelte")),
  scoring: lazy(() => import("../accounts/CustomSignalEditor.svelte")),
  rule: lazy(() => import("../rules/RuleEditor.svelte")),
};
let dialogs = $state.raw({});
const pull = async (id) => {
  const View = await DIALOGS[id]();
  dialogs = { ...dialogs, [id]: View };
};
const pullAll = () => {
  for (const id of Object.keys(DIALOGS))
    if (!dialogs[id]) pull(id).catch(() => {});
};
onMount(() => {
  const idle = setTimeout(pullAll, 800);
  return () => clearTimeout(idle);
});
const wanted = $derived(
  book.editor ? "rule" : scoring ? "scoring" : listing ? "list" : null,
);
$effect(() => {
  if (!wanted || dialogs[wanted]) return;
  pull(wanted).catch(() => {
    book.editor = null;
    scoring = null;
    listing = false;
    toast("Couldn't open this, try again", "error");
  });
});
const warmNew = () => {
  pullAll();
  editorLists();
};

async function editCheck(signal) {
  scoring = { signal };
  const res = await editorLists();
  if (res.error) return toast(res.error, "error");
  scoreLists = res;
}

async function saveScoring(draft) {
  const { signal } = scoring;
  const res = await api(
    signal ? "PUT" : "POST",
    `/keys/${sk}/custom-signals${signal ? `/${signal.id}` : ""}`,
    draft,
  );
  if (!res?.success) return res ?? { error: "Couldn't save this rule" };
  scoring = null;
  toast(signal ? "Rule saved" : "Rule added");
  await Promise.all([loadCustomSignals(sk), loadChecks()]);
  return res;
}

const groups = $derived(
  [
    {
      id: "rules",
      label: "Your rules",
      icon: "sliders",
      rows: rulebook.rowsOf(rulebook.own.filter((r) => !isCheckRule(r))),
    },
    {
      id: "checks",
      label: "Checks",
      icon: "shield",
      rows: bySeen(checks.filter((s) => !ofEmail.has(s.id)).map(checkRow)).map(
        (row, i) => ({
          ...row,
          folded:
            !row.changed &&
            row.value === "flag" &&
            (i >= FOLD_AFTER || !row.count),
        }),
      ),
    },
  ].filter((g) => g.rows.length),
);
const arrived = $derived(
  store.ready && store.counted && metricsKnown && (!!found || !!checksError),
);
const shownGroups = $derived(
  search(query.trim() ? [...groups, mailGroup] : groups, query),
);

const SECTION_OF = {
  ...Object.fromEntries(CODE_LIMIT_FIELDS.map((k) => [k, "limits"])),
  ...Object.fromEntries(
    Object.keys(accountPayloadOf(accountFormFrom()).email).map((k) => [
      k,
      "email",
    ]),
  ),
  refusePaidNumbers: "limits",
  sensitiveEvents: "proof",
  networkProof: "proof",
  mailProof: "proof",
  mode: "top",
};

const changes = $derived(accountChangesOf(form, baseline));
const settingItems = $derived.by(() => {
  const mailIds = new Set(EMAIL_CLASSES.map(([id]) => id));
  const all = describe(
    { account: changes },
    {
      account: accountPayloadOf(baseline),
    },
    {},
  )
    .map((item) => ({
      ...item,
      section: SECTION_OF[item.key] ?? "sensitivity",
    }))
    .filter((item) => !mailIds.has(item.key));
  const level = sensitivityOf(form.accountLimits);
  const was = sensitivityOf(baseline.accountLimits);
  if (level === "custom" || level === was) return all;
  return [
    {
      key: "sensitivity",
      label: "Sensitivity",
      target: "cfgAccounts",
      section: "sensitivity",
      from: SENSITIVITY[was],
      to: SENSITIVITY[level],
    },
    ...all.filter((item) => !THRESHOLD_FIELDS.includes(item.key)),
  ];
});
const actionName = (value) =>
  value === "none" ? "Do nothing" : ACTION_LABELS[value];
const ruleItems = $derived(
  rulebook.moved.map((r) => {
    const was = store.rules.find((x) => x.id === r.id);
    return {
      key: `rule:${r.id}`,
      label: subjectOf(was.name),
      target: `row-rule:${r.id}`,
      folded: "group-rules",
      section: "rules",
      from: actionName(was.enabled ? was.action : "none"),
      to: actionName(r.enabled ? r.action : "none"),
    };
  }),
);
const pointsOf = (now, was) => (weights) =>
  SCORES.filter((k) => now.weights[k] !== was.weights[k])
    .map((k) => `+${weights[k]} ${k}`)
    .join(", ");
const mailItems = $derived(
  EMAIL_CLASSES.flatMap(([id, name]) => {
    const s = mailCheck(id);
    const was = mailWas(id);
    const now = mailNow(id);
    const points = s ? pointsOf(checkNow(s), checkSaved(s)) : () => "";
    const text = (value, weights) =>
      [now !== was && actionName(value), weights && points(weights)]
        .filter(Boolean)
        .join(", ");
    const touched =
      form.accountEmail[id] !== baseline.accountEmail[id] ||
      (s && checkMoves[s.id] && !isSaved(s, checkMoves[s.id]));
    if (!touched) return [];
    return [
      {
        key: `email:${id}`,
        label: `${name} emails`,
        target: `row-email:${id}`,
        section: "email",
        from: text(was, s && checkSaved(s).weights) || actionName(was),
        to: text(now, s && checkNow(s).weights) || actionName(now),
      },
    ];
  }),
);
const checkItems = $derived(
  checks
    .filter(
      (s) =>
        !ofEmail.has(s.id) && checkMoves[s.id] && !isSaved(s, checkMoves[s.id]),
    )
    .map((s) => {
      const was = checkSaved(s);
      const now = checkNow(s);
      const points = pointsOf(now, was);
      const text = ({ value, weights }) =>
        [now.value !== was.value && actionName(value), points(weights)]
          .filter(Boolean)
          .join(", ");
      return {
        key: `check:${s.id}`,
        label: s.name,
        target: `row-check:${s.id}`,
        section: "checks",
        from: text(was),
        to: text(now),
      };
    }),
);
const items = $derived(
  mode === "off"
    ? [
        {
          key: "enabled",
          label: "Account protection",
          target: "accountState",
          section: "top",
          from: baseline.accountEnforce ? "Act" : "Only record",
          to: "Off",
        },
      ]
    : [...ruleItems, ...checkItems, ...mailItems, ...settingItems],
);
const dirty = $derived(items.length > 0);

const remember = () => {
  const edited =
    Object.keys(changes).length > 0 ||
    Object.keys(book.moves).length + Object.keys(checkMoves).length > 0;
  if (!edited) return accountDraft.delete(pid);
  accountDraft.set(
    pid,
    $state.snapshot({
      base: baseline,
      form,
      moves: book.moves,
      checkMoves,
    }),
  );
};
$effect(remember);
$effect(() => {
  if (new URLSearchParams(app.route.query).get("section") === "metrics")
    metricsUsed = true;
});

$effect(() => {
  JSON.stringify([form, book.moves, checkMoves]);
  errors = {};
  failure = "";
});

const changedIn = (id) => items.some((item) => item.section === id);
const sections = $derived([
  ...groups.map(({ id, label, icon }) => ({ id, label, icon })),
  ...(metricsUsed ? [{ id: "metrics", label: "Metrics", icon: "bars" }] : []),
  { id: "sensitivity", label: "Sensitivity", icon: "gauge" },
  { id: "email", label: "Email checks", icon: "inbox" },
  { id: "proof", label: "Sensitive changes", icon: "lock" },
  { id: "limits", label: "Code limits", icon: "hourglass" },
  { id: "connectors", label: "Connectors", icon: failing ? "alert" : "link" },
]);
const sectionIds = $derived(sections.map((s) => s.id).join("\n"));
const spy = trackSections({
  ids: () => sectionIds.split("\n"),
  path: () => `/keys/${sk}/account-settings`,
  body: "accountBody",
  top: false,
});

async function show(id) {
  query = "";
  await tick();
  if (id !== "top") spy.show(id);
}

function validate() {
  const p = accountPayloadOf(form);
  const next = {};
  for (const [k, [, min, max]] of Object.entries(ACCOUNT_LIMITS))
    if (k in changes && !(Number.isInteger(p[k]) && p[k] >= min && p[k] <= max))
      next[`account.${k}`] =
        `Enter a whole number from ${min.toLocaleString(locale)} to ${max.toLocaleString(locale)}.`;
  const { allow, block } = form.accountEmail;
  if (changes.email?.allowDomains && badDomain(allow)) next.emailAllow = true;
  if (changes.email?.blockDomains && badDomain(block)) next.emailBlock = true;
  errors = next;
  const first = Object.keys(next)[0];
  if (!first) return true;
  const field = first.replace("account.", "");
  show(SECTION_OF[field] ?? (field === first ? "email" : "sensitivity"))
    .then(tick)
    .then(() =>
      document
        .getElementById(field === first ? field : `cfgAccount-${field}`)
        ?.focus(),
    );
  if (!calm())
    bar?.animate(
      { translate: ["0", "-4px", "3px", "-2px", "1px", "0"] },
      { duration: 300, easing: "ease-out" },
    );
  return false;
}

const withChecks = (list, moves) => {
  const next = [...list];
  for (const s of checks) {
    const move = moves[s.id];
    if (!move || s.kind !== "signal") continue;
    const id = ruleFor.get(signalShape(s))?.id;
    const at = next.findIndex((r) => r.id && r.id === id);
    const acts = !["none", "flag"].includes(move.value);
    if (at >= 0)
      next[at] = acts
        ? { ...next[at], action: move.value, enabled: true }
        : { ...next[at], enabled: false };
    else if (acts)
      next.push({
        name: s.name.slice(0, 80),
        enabled: true,
        match: "all",
        action: move.value,
        conditions: [conditionOf(s)],
      });
  }
  return next;
};

const saveCheck = (s, move) => {
  const off = move.value === "none";
  if (s.custom)
    return api("PUT", `/keys/${sk}/custom-signals/${s.custom.id}`, {
      ...$state.snapshot(s.custom),
      enabled: !off,
    });
  const path = `/keys/${sk}/signal-weights/${s.id}`;
  const { bot, ...points } = move.weights;
  if (!off && SCORES.every((k) => move.weights[k] === s.defaults[k]))
    return api("DELETE", path);
  return api("PUT", path, {
    ...points,
    ...(s.defaults.bot && { bot }),
    ...(off && { off: true }),
  });
};

const settle = (moves, sent) => {
  for (const [id, move] of Object.entries(sent))
    if (JSON.stringify(moves[id]) === JSON.stringify(move)) delete moves[id];
};

async function save() {
  if (saving || !dirty) return;
  if (mode === "off") {
    turningOff = true;
    return;
  }
  if (!validate()) return;
  saving = "Saving";
  failure = "";
  const sent = $state.snapshot({ form, moves: book.moves, checkMoves });
  const body = $state.snapshot(changes);
  let saved = 0;

  const saveRules = async () => {
    if (!rulebook.moved.length && !Object.keys(sent.checkMoves).length)
      return null;
    if (!(await rulebook.ready())) return "Couldn't load your rules";
    const next = withChecks($state.snapshot(rulebook.rules), sent.checkMoves);
    if (JSON.stringify(next) !== JSON.stringify($state.snapshot(store.rules))) {
      const res = await store.put(next);
      if (!res?.success) return res?.error || "Couldn't save your rules";
      saved++;
    }
    settle(book.moves, sent.moves);
    return null;
  };

  const saveChecks = async () => {
    const tuned = checks.filter((s) => {
      const move = sent.checkMoves[s.id];
      const was = checkSaved(s);
      return (
        move &&
        ((move.value === "none") !== (was.value === "none") ||
          JSON.stringify(move.weights) !== JSON.stringify(was.weights))
      );
    });
    let error = null;
    for (const s of tuned) {
      const res = await saveCheck(s, sent.checkMoves[s.id]);
      if (!res?.success) {
        error = res?.error || `Couldn't save ${s.name}`;
        break;
      }
      saved++;
    }
    if (tuned.length) await loadChecks();
    if (!error) settle(checkMoves, sent.checkMoves);
    else
      for (const s of checks)
        if (checkMoves[s.id] && isSaved(s, $state.snapshot(checkMoves[s.id])))
          delete checkMoves[s.id];
    return error;
  };

  const saveSettings = async () => {
    if (!Object.keys(body).length) return null;
    const res = await api("PUT", `/keys/${sk}/config`, { account: body });
    if (!res?.success) return res?.error || "Couldn't save your settings";
    if (app.key?.siteKey !== sk) return null;
    app.key.config = withChanges(app.key.config, { account: body });
    form = keepEdits(
      accountFormFrom(app.key.config.account),
      sent.form,
      $state.snapshot(form),
    );
    return null;
  };

  let error = null;
  for (const step of [saveRules, saveChecks, saveSettings]) {
    error = await step();
    if (error) break;
  }
  await tick();
  saving = "";
  if (error) failure = saved ? `Only some changes were saved. ${error}` : error;
}

async function turnOff(wipe) {
  saving = wipe ? "Deleting" : "Saving";
  const account = { enabled: false };
  const res = await api("PUT", `/keys/${sk}/config`, { account });
  if (!res?.success) {
    turningOff = false;
    saving = "";
    await tick();
    failure = res?.error || "Couldn't turn off account protection";
    return;
  }
  if (wipe) {
    const gone = await api("DELETE", `/keys/${sk}/accounts/data`);
    if (!gone?.success)
      toast(gone?.error || "Couldn't delete account data", "error");
  }
  turningOff = false;
  if (app.key?.siteKey === sk) {
    app.key.config = withChanges(app.key.config, { account });
    remember();
    navigate({ view: "key", siteKey: sk, tab: "project" });
  }
  toast("Account protection is off");
  await loadKeys();
}

function discard() {
  const was = $state.snapshot({ form, moves: book.moves, checkMoves });
  form = accountFormFrom(app.key.config.account);
  book.moves = {};
  checkMoves = {};
  undoable({
    message: "Changes discarded",
    commit: () => null,
    undo: () => {
      ({ form, checkMoves } = was);
      book.moves = was.moves;
    },
  });
}

const blank = () => ({
  name: "",
  enabled: true,
  match: "all",
  action: "challenge",
  conditions: [{ field: "account_event", op: "eq", value: "login" }],
});
const presets = $derived(rulebook.unused(ACCOUNT_TEMPLATES));
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key !== "s" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    if (!dirty || document.querySelector("[role=dialog]")) return;
    e.preventDefault();
    save();
  }}
  onbeforeunload={(e) => {
    if (dirty || accountDraft.has(pid)) e.preventDefault();
  }}
/>

{#snippet settings(id)}
  {@const check = checks.find((s) => s.id === id)}
  {#if check}
    <PointSettings weights={checkNow(check).weights} defaults={check.defaults} onchange={(score, n) => setCheck(check, { weights: { ...checkNow(check).weights, [score]: n } })} />
  {/if}
{/snippet}

{#snippet recommended()}
  <Button size="sm" variant="ghost" class="-me-2.5" disabled={mailRecommended} onclick={() => {
    for (const [id, , , action] of EMAIL_CLASSES) setMail(id, action === "off" ? "none" : action);
  }}>Use recommended actions</Button>
{/snippet}

{#snippet mailSettings()}
  <EmailChecks bind:email={form.accountEmail} />
{/snippet}

{#snippet email()}
  <RuleGroup group={mailGroup} {settings} aside={recommended} footer={mailSettings} />
{/snippet}

<PageHeader title="Account protection">
  {#snippet actions()}
    <Button size="sm" variant="ghost" onpointerenter={() => warmHistory(sk, ["project"])} onfocus={() => warmHistory(sk, ["project"])} onclick={() => (historyOpen = true)}><Icon name="clock" size={15} />History</Button>
  {/snippet}
</PageHeader>

<RuleHistory bind:open={historyOpen} siteKey={sk} scopes={["project"]} lists={store.lists} onrestored={store.reload} />

<Dialog
  bind:open={turningOff}
  title="Turn off account protection?"
  description="Cap stops checking logins and signups, and the Accounts pages leave the sidebar. You can keep what Cap has collected or delete it for good."
>
  {#snippet footer()}
    <Button disabled={!!saving} onclick={() => (turningOff = false)}>Cancel</Button>
    <Button loading={saving === "Saving"} disabled={!!saving} onclick={() => turnOff(false)}>Keep data</Button>
    <Button variant="danger" loading={saving === "Deleting"} disabled={!!saving} onclick={() => turnOff(true)}>Delete data</Button>
  {/snippet}
</Dialog>

<div class="flex flex-col gap-6 px-4 pt-5 pb-28 md:px-5">
  <Card variant="layered">
    <div class="flex min-h-11 items-center justify-between gap-4 px-4 pb-1 sm:px-5">
      <h2 id="accountState" class="scroll-mt-24 font-semibold">Protection mode</h2>
      {#if project?.keys.length > 1}<span class="truncate text-[13px] text-muted-foreground">All {project.keys.length} keys in {project.name}</span>{/if}
    </div>
    <CardContent class="p-4! sm:p-5!">
      <div role="radiogroup" aria-labelledby="accountState" class="grid gap-2 sm:grid-cols-3 sm:gap-3">
        {#each STATES as [id, name, text, icon], i (id)}
          {@const on = id === mode}
          <button
            type="button"
            role="radio"
            aria-checked={on}
            tabindex={on ? 0 : -1}
            class="flex cursor-pointer flex-col gap-1 rounded-lg border p-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:active:scale-[0.98] {on ? 'border-foreground/70 bg-foreground/[0.06]' : 'border-border bg-card [@media(hover:hover)]:hover:bg-muted/60'}"
            onclick={() => setMode(id)}
            onkeydown={(e) => stepMode(e, i)}
          >
            <span class="flex min-h-6 w-full items-center gap-2.5">
              <span class="text-base font-semibold">{name}</span>
              <Icon name={icon} size={16} class="ms-auto {on ? 'text-foreground' : 'text-muted-foreground'}" />
            </span>
            <span class="text-[13px] text-pretty text-muted-foreground">{text}</span>
          </button>
        {/each}
      </div>
    </CardContent>
  </Card>

  {#if mode !== "off"}
  <div id="accountBody" class="flex items-start gap-8 lg:max-xl:gap-5 max-lg:flex-col max-lg:gap-4">
    <SectionNav label="Account protection sections" class="lg:w-40 xl:w-52 max-md:sticky max-md:top-12 max-md:z-20 max-md:-mx-4 max-md:-my-2 max-md:w-auto! max-md:self-stretch! max-md:bg-background max-md:px-4 max-md:py-2" items={sections.map((s) => ({ ...s, dot: changedIn(s.id) }))} href={spy.href} bind:current={spy.current} onselect={show} />
    <div class="flex w-full min-w-0 flex-1 flex-col gap-4">
      <div class="flex items-center gap-2">
        <InputGroup class="h-9 min-w-0 flex-1">
          <InputGroupAddon><Icon name="search" size={15} /></InputGroupAddon>
          <InputGroupInput bind:value={query} type="search" placeholder="Search checks and rules" aria-label="Search checks and rules" />
        </InputGroup>
        <Menu width="w-52">
          {#snippet trigger(props)}<Button onpointerenter={warmNew} onfocus={warmNew} {...props} class="px-2.5" loading={book.preparing}><Icon name="plus" size={14} />New rule<Icon name="down" size={14} class="text-muted-foreground" /></Button>{/snippet}
          <MenuItem icon="edit" onselect={() => (book.editor = { rule: blank(), fresh: true })}>Custom rule</MenuItem>
          <MenuItem icon="gauge" onselect={() => editCheck(null)}>Scoring rule</MenuItem>
          <MenuItem icon="list" onselect={() => (listing = true)}>List</MenuItem>
          {#if !metricsUsed}<MenuItem icon="bars" onselect={() => {
            metricsUsed = true;
            show("metrics");
          }}>Metric</MenuItem>{/if}
          {#if presets.length}
            <MenuSub icon="rules" label="Presets">
              {#each presets as t (t.id)}<MenuItem onselect={() => rulebook.usePreset(t)}>{t.title}</MenuItem>{/each}
            </MenuSub>
          {/if}
        </Menu>
      </div>
      {#if arrived}
      {#if store.failed}
        <p class="text-sm text-destructive" role="alert">Couldn't load your account rules.</p>
      {/if}
      {#if checksError && !found}
        <LoadError message={checksError} onretry={loadChecks} />
      {/if}
      {#each shownGroups as group, i (group.id)}
        <RuleGroup {group} {settings} whole={!!query.trim()} week={!i} />
      {:else}
        {#if query.trim()}<p class="py-6 text-sm text-muted-foreground">No checks or rules match "{query.trim()}".</p>{/if}
      {/each}
      <div class="contents" hidden={!!query.trim()}>
        {#if metricsUsed}
          <div id="sec-metrics" class="scroll-mt-16 max-md:scroll-mt-28"><Metrics /></div>
        {/if}
        <form
          class="contents"
          novalidate
          onsubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Accounts bind:form {baseline} {errors} {email} />
        </form>
        <div id="sec-connectors" class="scroll-mt-16 max-md:scroll-mt-28">
          <Connectors bind:failing />
        </div>
      </div>
      {/if}
    </div>
  </div>
  {/if}
</div>

<ChoiceHint />
<RuleDetails groups={[...groups, mailGroup]} {settings} activity={store.activity} limits={form.accountLimits} draft={{ dirty, error: failure, saving: !!saving && !turningOff, save, discard }} />
{#if listing && dialogs.list}
  <dialogs.list kind="user" onclose={() => (listing = false)} onsaved={(id) => navigate({ view: "key", siteKey: sk, tab: "lists", id })} />
{/if}
{#if scoring && dialogs.scoring}
  <dialogs.scoring signal={scoring.signal} lists={scoreLists} onsave={saveScoring} onclose={() => (scoring = null)} />
{/if}
{#if book.editor && dialogs.rule}{#key book.editor}
  <dialogs.rule rule={book.editor.rule} editing={!book.editor.fresh} others={rulebook.others()} lists={store.lists} onsave={rulebook.saveRule} onclose={() => (book.editor = null)} />
{/key}{/if}

<SaveBar
  bind:bar
  class={details.id ? "xl:me-[31rem] 2xl:me-[35rem]" : ""}
  {dirty}
  {items}
  invalid={Object.keys(errors).length > 0}
  error={failure}
  saving={!!saving && !turningOff}
  onsave={save}
  ondiscard={discard}
  onjump={(item) => show(item.section)}
/>
