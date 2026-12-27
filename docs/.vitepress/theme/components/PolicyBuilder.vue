<script setup>
import { computed, onBeforeUnmount, reactive, ref } from "vue";
import aiRaw from "../../../../gate/rules/ai-crawlers.yaml?raw";
import badRaw from "../../../../gate/rules/bad-clients.yaml?raw";
import fakeRaw from "../../../../gate/rules/fake-search-engines.yaml?raw";
import previewsRaw from "../../../../gate/rules/link-previews.yaml?raw";
import searchRaw from "../../../../gate/rules/search-engines.yaml?raw";
import signedRaw from "../../../../gate/rules/signed-bots.yaml?raw";
import feedSummary from "../../../../gate/feed/summary.json";
import wellKnownRaw from "../../../../gate/rules/well-known.yaml?raw";
import CopyCheck from "./CopyCheck.vue";
import PolicySeg from "./PolicySeg.vue";

const blocks = (raw) =>
  raw
    .split(/^(?=- name: )/m)
    .filter((b) => b.trim())
    .map((b) => ({ name: /- name: (\S+)/.exec(b)[1], text: b.trimEnd() }));
const actionOf = (text) => /^\s*action: (\w+)/m.exec(text)[1];

const LABELS = {
  "headless-browsers": "Headless browsers",
  "domain-fronting": "Domain-fronted requests",
  googlebot: "Google",
  bingbot: "Bing",
  applebot: "Apple",
  duckduckbot: "DuckDuckGo",
  yandexbot: "Yandex",
  baiduspider: "Baidu",
  discordbot: "Discord",
  twitterbot: "X",
  facebookexternalhit: "Meta and WhatsApp",
  linkedinbot: "LinkedIn",
  pinterestbot: "Pinterest",
  telegrambot: "Telegram",
  iframely: "Iframely",
  "well-known": "/.well-known/",
  favicon: "Favicons and touch icons",
  "robots-txt": "robots.txt",
  sitemap: "Sitemaps",
};

const file = (id, name, raw, label) => {
  const items = blocks(raw);
  return { id, file: name, label, items, fileAction: actionOf(items[0].text) };
};

const FILES = {
  bad: file("bad", "bad-clients", badRaw, "Headless and domain-fronted"),
  search: file("search", "search-engines", searchRaw, "Search engines"),
  fake: file("fake", "fake-search-engines", fakeRaw, "Fake search engines"),
  previews: file("previews", "link-previews", previewsRaw, "Link previews"),
  wellKnown: file("wellKnown", "well-known", wellKnownRaw, "Site files"),
};
const AI_TOKENS = /user_agent_regex: (.+)/.exec(aiRaw)[1].trim().split("|");
const SIGNED_CATS = feedSummary.categories;
const SIGNED_CHALLENGED = ["security", "ai-crawlers", "other"];
const signedDefault = (id) => (SIGNED_CHALLENGED.includes(id) ? "CHALLENGE" : "ALLOW");
const SIGNED_LIMIT = { requests: +/requests: (\d+)/.exec(signedRaw)[1], total: +/total: (\d+)/.exec(signedRaw)[1] };

const ACTION_OPTIONS = [
  { value: "ALLOW", label: "Allow", tone: "allow" },
  { value: "CHALLENGE", label: "Challenge", tone: "challenge" },
  { value: "DENY", label: "Block", tone: "deny" },
];
const SCOPE_OPTIONS = [
  { value: "all", label: "Every client" },
  { value: "browsers", label: "Only browsers" },
];
const DIFFICULTY_OPTIONS = [
  { value: 0, label: "Normal" },
  { value: 4, label: "4× harder" },
  { value: 6, label: "16× harder" },
];
const MATCHES = {
  path: "Path starts with",
  pathRegex: "Path matches regex",
  ua: "User agent contains",
  uaRegex: "User agent matches regex",
  ip: "IP ranges",
  ipUrl: "IP list URL",
};
const PLACEHOLDERS = {
  path: "/api/",
  pathRegex: "^/(api|webhooks)/",
  ua: "MyMonitor",
  uaRegex: "(?i)uptime",
  ip: "203.0.113.0/24 2001:db8::/32",
  ipUrl: "https://example.com/ips.txt",
};
const CHALLENGE_CODES = [200, 401, 403, 429];
const DENY_CODES = [403, 404, 410, 451];

const all = (items) => Object.fromEntries(items.map((i) => [i.name ?? i, true]));
const defaults = () => ({
  actions: {
    bad: FILES.bad.fileAction,
    ai: "CHALLENGE",
    search: FILES.search.fileAction,
    fake: FILES.fake.fileAction,
    previews: FILES.previews.fileAction,
    wellKnown: FILES.wellKnown.fileAction,
  },
  picked: {
    bad: all(FILES.bad.items),
    search: all(FILES.search.items),
    fake: all(FILES.fake.items),
    previews: all(FILES.previews.items),
    wellKnown: all(FILES.wellKnown.items),
    ai: all(AI_TOKENS),
  },
  aiExtra: [],
  signed: Object.fromEntries(SIGNED_CATS.map((c) => [c.id, signedDefault(c.id)])),
  extraSigners: [],
  limits: {
    bad: { requests: "", total: "" },
    ai: { requests: "", total: "" },
    signed: { ...SIGNED_LIMIT },
    search: { requests: "", total: "" },
    previews: { requests: "", total: "" },
    wellKnown: { requests: "", total: "" },
  },
  rules: [],
  rest: "CHALLENGE",
  scope: "all",
  difficulty: 0,
  challengeCode: 200,
  denyCode: 403,
});

const s = reactive(defaults());
const open = reactive({});
const drafts = reactive({ ai: "", signer: "" });
const copied = ref(false);
let nextId = 1;
let timer = 0;

const pickedCount = (id) => Object.values(s.picked[id]).filter(Boolean).length;
const signedAll = computed({
  get: () => {
    const set = new Set(Object.values(s.signed));
    return set.size === 1 ? [...set][0] : "MIXED";
  },
  set: (v) => {
    for (const c of SIGNED_CATS) s.signed[c.id] = v;
  },
});
const signedAllowed = computed(() =>
  SIGNED_CATS.filter((c) => s.signed[c.id] === "ALLOW").reduce((n, c) => n + c.count, 0) + s.extraSigners.length,
);
const aiCount = computed(() => pickedCount("ai") + s.aiExtra.length);

const rows = computed(() => [
  { id: "bad", label: FILES.bad.label, items: FILES.bad.items.map((i) => ({ key: i.name, label: LABELS[i.name] ?? i.name })) },
  { id: "ai", label: "AI training crawlers", meta: `${aiCount.value} agents`, empty: aiCount.value === 0 },
  {
    id: "signed",
    label: "Authed web bots",
    meta: `${signedAllowed.value} allowed`,
  },
  { id: "search", label: FILES.search.label, items: FILES.search.items.map((i) => ({ key: i.name, label: LABELS[i.name] ?? i.name })) },
  { id: "fake", label: FILES.fake.label },
  { id: "previews", label: FILES.previews.label, items: FILES.previews.items.map((i) => ({ key: i.name, label: LABELS[i.name] ?? i.name })) },
  { id: "wellKnown", label: FILES.wellKnown.label, items: FILES.wellKnown.items.map((i) => ({ key: i.name, label: LABELS[i.name] ?? i.name })) },
].map((r) => {
  if (!r.items) return r;
  const n = pickedCount(r.id);
  return { ...r, meta: `${n} of ${r.items.length}`, empty: n === 0 };
}));

const toggleOpen = (id) => {
  open[id] = !open[id];
};

const addAi = () => {
  const token = drafts.ai.trim();
  if (token && !AI_TOKENS.includes(token) && !s.aiExtra.includes(token)) s.aiExtra.push(token);
  drafts.ai = "";
};

const addSigner = () => {
  const text = drafts.signer.trim().replace(/\/+$/, "");
  const url = URL.canParse(text) ? new URL(text) : URL.canParse(`https://${text}`) ? new URL(`https://${text}`) : null;
  if (!url || url.protocol !== "https:") return;
  if (!s.extraSigners.includes(url.origin)) s.extraSigners.push(url.origin);
  drafts.signer = "";
};

const addRule = () => s.rules.push({ id: nextId++, action: "ALLOW", match: "path", value: "", limit: "" });
const removeRule = (id) => {
  s.rules = s.rules.filter((r) => r.id !== id);
};
const raiseRule = (i) => {
  s.rules.splice(i - 1, 2, s.rules[i], s.rules[i - 1]);
};

const reset = () => {
  Object.assign(s, defaults());
  for (const k of Object.keys(open)) open[k] = false;
};
const changed = computed(() => JSON.stringify({ ...s, rules: s.rules.map(({ id, ...r }) => r) }) !== JSON.stringify(defaults()));

const limitLines = (l, indent) => {
  if (!(+l.requests > 0)) return [];
  const out = [`${indent}rate_limit:`, `${indent}  requests: ${+l.requests}`];
  if (+l.total > 0) out.push(`${indent}  total: ${+l.total}`);
  out.push(`${indent}  per: 1m`);
  return out;
};
const withExtras = (text, action, limit) =>
  text.replace(/^(\s*)action: \w+/m, (m, indent) =>
    [...limitLines(limit, indent), `${indent}action: ${action}`].join("\n"),
  );

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const quote = (text) => `'${text.replace(/'/g, "''")}'`;

const ruleLines = (r, i) => {
  const value = r.value.trim();
  if (!value) return [];
  const out = [`  - name: custom-${i + 1}`];
  const list = (key) => {
    out.push(`    ${key}:`);
    for (const v of value.split(/[\s,]+/).filter(Boolean)) out.push(`      - ${v}`);
  };
  if (r.match === "path") out.push(`    path_regex: ${quote(`^${escape(value.startsWith("/") ? value : `/${value}`)}`)}`);
  if (r.match === "pathRegex") out.push(`    path_regex: ${quote(value)}`);
  if (r.match === "ua") out.push(`    user_agent_regex: ${quote(escape(value))}`);
  if (r.match === "uaRegex") out.push(`    user_agent_regex: ${quote(value)}`);
  if (r.match === "ip") list("remote_addresses");
  if (r.match === "ipUrl") list("remote_addresses_url");
  if (r.action === "ALLOW") out.push(...limitLines({ requests: r.limit }, "    "));
  out.push(`    action: ${r.action}`);
  return out;
};

const yamlLines = computed(() => {
  const out = ["bots:"];
  const imp = (name) => out.push(`  - import: (cap)/${name}.yaml`);
  const inline = (text) => out.push(...text.split("\n").map((l) => `  ${l}`));
  const emitFile = (f) => {
    const picked = f.items.filter((i) => s.picked[f.id][i.name]);
    if (!picked.length) return;
    const action = s.actions[f.id];
    const limit = action === "ALLOW" ? (s.limits[f.id] ?? {}) : {};
    if (picked.length === f.items.length) {
      imp(f.file);
      if (action !== f.fileAction) out.push(`    action: ${action}`);
      out.push(...limitLines(limit, "    "));
    } else for (const i of picked) inline(withExtras(i.text, action, limit));
  };

  s.rules.forEach((r, i) => out.push(...ruleLines(r, i)));
  emitFile(FILES.bad);

  const tokens = [...AI_TOKENS.filter((t) => s.picked.ai[t]), ...s.aiExtra.map(escape)];
  if (tokens.length) {
    const limit = s.actions.ai === "ALLOW" ? s.limits.ai : {};
    if (tokens.length === AI_TOKENS.length && !s.aiExtra.length) {
      imp("ai-crawlers");
      if (s.actions.ai !== "CHALLENGE") out.push(`    action: ${s.actions.ai}`);
      out.push(...limitLines(limit, "    "));
    } else
      out.push(
        "  - name: ai-training-crawlers",
        `    user_agent_regex: ${quote(tokens.join("|"))}`,
        ...limitLines(limit, "    "),
        `    action: ${s.actions.ai}`,
      );
  }

  const l = s.limits.signed;
  const stockLimit = +l.requests === SIGNED_LIMIT.requests && +l.total === SIGNED_LIMIT.total;
  const signedImport = (ids, action) => {
    if (!ids.length) return;
    const rest = SIGNED_CATS.filter((c) => !ids.includes(c.id));
    imp("signed-bots");
    const names = (list) => list.map((c) => `signed-${c.id ?? c}`);
    if (rest.length) {
      const [key, list] = rest.length < ids.length ? ["except", names(rest)] : ["only", names(ids)];
      if (list.length === 1) out.push(`    ${key}: ${list[0]}`);
      else out.push(`    ${key}:`, ...list.map((n) => `      - ${n}`));
    }
    if (action !== "ALLOW") out.push(`    action: ${action}`);
    else if (!stockLimit) out.push(...limitLines(l, "    "));
  };
  for (const action of ["ALLOW", "DENY", ...(s.rest === "CHALLENGE" && s.scope === "all" ? [] : ["CHALLENGE"])])
    signedImport(
      SIGNED_CATS.filter((c) => s.signed[c.id] === action).map((c) => c.id),
      action,
    );
  if (s.extraSigners.length) {
    out.push("  - name: signed-extra", "    web_bot_auth:");
    for (const x of s.extraSigners) out.push(`      - ${x}`);
    out.push(...limitLines(l, "    "), "    action: ALLOW");
  }

  emitFile(FILES.search);
  emitFile(FILES.fake);
  emitFile(FILES.previews);
  emitFile(FILES.wellKnown);

  if (s.rest !== "ALLOW") {
    if (s.scope === "all") out.push("  - name: everyone", "    path_regex: .*");
    else out.push("  - name: browsers", "    user_agent_regex: Mozilla|Opera");
    out.push(`    action: ${s.rest}`);
    if (s.rest === "CHALLENGE" && s.difficulty) out.push("    challenge:", `      difficulty: ${s.difficulty}`);
  }

  if (+s.challengeCode !== 200 || +s.denyCode !== 403)
    out.push("", "status_codes:", `  CHALLENGE: ${s.challengeCode}`, `  DENY: ${s.denyCode}`);
  return out;
});

const shown = computed(() => {
  const seen = new Map();
  return yamlLines.value.map((text) => {
    const n = (seen.get(text) ?? 0) + 1;
    seen.set(text, n);
    const m = /^(\s*(?:- )?)([\w.]+)(:.*)$/.exec(text);
    return { key: `${text}#${n}`, parts: m ? [m[1], m[2], m[3]] : [text, "", ""] };
  });
});

const copy = () => {
  navigator.clipboard?.writeText(`${yamlLines.value.join("\n")}\n`).catch(() => {});
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => {
    copied.value = false;
  }, 1600);
};

onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="pb">
    <div class="pb-rows">
      <div v-for="row in rows" :key="row.id" class="pb-group" :data-open="(open[row.id] && row.id !== 'fake') || undefined">
        <div class="pb-row">
          <button
            v-if="row.id !== 'fake'"
            type="button"
            class="pb-disclose"
            :aria-expanded="!!open[row.id]"
            @click="toggleOpen(row.id)"
          >
            <svg class="pb-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            <span class="pb-label" :data-empty="row.empty || undefined">{{ row.label }}</span>
            <Transition name="pb-swap" mode="out-in">
              <span :key="row.meta" class="pb-meta">{{ row.meta }}</span>
            </Transition>
          </button>
          <span v-else class="pb-disclose pb-static">
            <span class="pb-chev-space" aria-hidden="true" />
            <span class="pb-label">{{ row.label }}</span>
          </span>
          <PolicySeg v-if="row.id === 'signed'" v-model="signedAll" :options="ACTION_OPTIONS" :label="row.label" />
          <PolicySeg v-else v-model="s.actions[row.id]" :options="ACTION_OPTIONS" :label="row.label" :disabled="row.empty" />
        </div>

        <div v-if="row.id !== 'fake'" class="pb-panel">
          <div class="pb-panel-inner">
            <div v-if="row.items" class="pb-sub">
              <label v-for="item in row.items" :key="item.key" class="pb-check">
                <input v-model="s.picked[row.id][item.key]" type="checkbox" />
                <span class="pb-box" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" /></svg></span>
                <span class="pb-label">{{ item.label }}</span>
              </label>
            </div>

            <template v-else-if="row.id === 'ai'">
              <div class="pb-chips">
                <button
                  v-for="t in AI_TOKENS"
                  :key="t"
                  type="button"
                  class="pb-token"
                  :aria-pressed="!!s.picked.ai[t]"
                  @click="s.picked.ai[t] = !s.picked.ai[t]"
                >
                  {{ t }}
                </button>
                <TransitionGroup name="pb-item">
                  <span v-for="t in s.aiExtra" :key="t" class="pb-chip">
                    {{ t }}
                    <button type="button" :aria-label="`Remove ${t}`" @click="s.aiExtra = s.aiExtra.filter((x) => x !== t)">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
                    </button>
                  </span>
                </TransitionGroup>
              </div>
              <form class="pb-add" @submit.prevent="addAi">
                <input v-model="drafts.ai" class="pb-input" type="text" spellcheck="false" autocomplete="off" placeholder="SomeAIBot" aria-label="User agent token" />
                <button type="submit" class="pb-btn">Add agent</button>
              </form>
            </template>

            <template v-else-if="row.id === 'signed'">
              <div class="pb-cats">
                <div v-for="cat in SIGNED_CATS" :key="cat.id" class="pb-cat-row">
                  <div class="pb-cat-text">
                    <span class="pb-label">{{ cat.label }}</span>
                    <span class="pb-hint">{{ cat.count }} operators, like {{ cat.examples.join(", ") }}</span>
                  </div>
                  <PolicySeg v-model="s.signed[cat.id]" :options="ACTION_OPTIONS" :label="cat.label" />
                </div>
              </div>
              <div class="pb-advanced">
                <TransitionGroup name="pb-item" tag="div" class="pb-chips">
                  <span v-for="x in s.extraSigners" :key="x" class="pb-chip">
                    {{ x.replace("https://", "") }}
                    <button type="button" :aria-label="`Remove ${x}`" @click="s.extraSigners = s.extraSigners.filter((y) => y !== x)">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
                    </button>
                  </span>
                </TransitionGroup>
                <form class="pb-add" @submit.prevent="addSigner">
                  <input v-model="drafts.signer" class="pb-input" type="text" spellcheck="false" autocomplete="off" placeholder="Another operator, like https://crawler.example" aria-label="Signature-Agent origin" />
                  <button type="submit" class="pb-btn">Add</button>
                </form>
              </div>
            </template>

            <div v-if="s.limits[row.id]" class="pb-reveal" :data-on="s.actions[row.id] === 'ALLOW' || undefined">
              <div class="pb-limit">
                <span class="pb-limit-title">Rate limit</span>
                <label>
                  <input v-model="s.limits[row.id].requests" class="pb-input pb-num" type="number" min="0" inputmode="numeric" placeholder="None" />
                  <span>a minute per address</span>
                </label>
                <label>
                  <input v-model="s.limits[row.id].total" class="pb-input pb-num" type="number" min="0" inputmode="numeric" placeholder="None" :disabled="!(+s.limits[row.id].requests > 0)" />
                  <span>in total</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="pb-custom">
        <div class="pb-row">
          <span class="pb-disclose pb-static">
            <span class="pb-chev-space" aria-hidden="true" />
            <span class="pb-label">Your rules</span>
            <span class="pb-meta">Checked first</span>
          </span>
          <button type="button" class="pb-btn" @click="addRule">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12" /></svg>
            Add rule
          </button>
        </div>
        <TransitionGroup name="pb-item" tag="div" class="pb-rule-list">
          <div v-for="(r, i) in s.rules" :key="r.id" class="pb-rule">
            <select v-model="r.match" class="pb-input pb-select" aria-label="Match on">
              <option v-for="(label, key) in MATCHES" :key="key" :value="key">{{ label }}</option>
            </select>
            <input v-model="r.value" class="pb-input pb-value" type="text" spellcheck="false" autocomplete="off" :placeholder="PLACEHOLDERS[r.match]" aria-label="Value" />
            <select v-model="r.action" class="pb-input pb-select" aria-label="Action" :data-tone="r.action">
              <option v-for="o in ACTION_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
            <label class="pb-rule-limit" :data-off="r.action !== 'ALLOW' || undefined" title="Requests a minute per address before the rule stops matching">
              <input v-model="r.limit" class="pb-input pb-num" type="number" min="0" inputmode="numeric" placeholder="∞" :disabled="r.action !== 'ALLOW'" aria-label="Requests a minute per address" />
              <span>/min</span>
            </label>
            <button type="button" class="pb-icon" aria-label="Move rule up" :disabled="i === 0" @click="raiseRule(i)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 18V6M7 11l5-5 5 5" /></svg>
            </button>
            <button type="button" class="pb-icon" aria-label="Remove rule" @click="removeRule(r.id)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
            </button>
          </div>
        </TransitionGroup>
      </div>

      <div class="pb-group" :data-open="s.rest !== 'ALLOW' || undefined">
        <div class="pb-row">
          <span class="pb-disclose pb-static">
            <span class="pb-chev-space" aria-hidden="true" />
            <span class="pb-label">Everything else</span>
          </span>
          <PolicySeg v-model="s.rest" :options="ACTION_OPTIONS" label="Everything else" />
        </div>
        <div class="pb-panel">
          <div class="pb-panel-inner pb-settings">
            <div class="pb-setting">
              <span>Applies to</span>
              <PolicySeg v-model="s.scope" :options="SCOPE_OPTIONS" label="Which clients" />
            </div>
            <div class="pb-setting" :data-off="s.rest !== 'CHALLENGE' || undefined">
              <span>Proof of work</span>
              <PolicySeg v-model="s.difficulty" :options="DIFFICULTY_OPTIONS" label="Proof of work" :disabled="s.rest !== 'CHALLENGE'" />
            </div>
          </div>
        </div>
      </div>

      <div class="pb-row pb-codes">
        <span class="pb-disclose pb-static">
          <span class="pb-chev-space" aria-hidden="true" />
          <span class="pb-label">Status codes</span>
        </span>
        <label class="pb-code-pick">
          <span>Challenge</span>
          <select v-model.number="s.challengeCode" class="pb-input pb-select">
            <option v-for="c in CHALLENGE_CODES" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
        <label class="pb-code-pick">
          <span>Block</span>
          <select v-model.number="s.denyCode" class="pb-input pb-select">
            <option v-for="c in DENY_CODES" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
      </div>
    </div>

    <div class="pb-out">
      <div class="pb-head">
        <span>policy.yaml</span>
        <span class="pb-head-actions">
          <Transition name="pb-swap">
            <button v-if="changed" type="button" class="pb-reset" @click="reset">Reset</button>
          </Transition>
          <button type="button" class="pb-icon" :aria-label="copied ? 'Copied' : 'Copy policy'" @click="copy">
            <CopyCheck :copied="copied" />
          </button>
        </span>
      </div>
      <pre class="pb-code"><TransitionGroup name="pb-line" tag="code"><span v-for="l in shown" :key="l.key" class="pb-line"><span>{{ l.parts[0] }}</span><span class="pb-key">{{ l.parts[1] }}</span><span class="pb-val">{{ l.parts[2] }}</span></span></TransitionGroup></pre>
    </div>
  </div>
</template>

<style scoped>
.pb {
  --ease: cubic-bezier(0.23, 1, 0.32, 1);
  margin: 20px 0 28px;
  border: 1px solid var(--edge);
  border-radius: 14px;
  corner-shape: squircle;
  background: var(--panel);
  overflow: hidden;
}

.pb-rows {
  padding: 4px 0;
}

.pb-rows > * + * {
  border-top: 1px solid var(--edge);
}

.pb-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding: 0 12px 0 8px;
}

.pb-disclose {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 6px 8px 6px 4px;
  border-radius: 8px;
  text-align: left;
  transition: background-color 150ms ease;
}

.pb-static {
  cursor: default;
}

.pb-chev,
.pb-chev-space {
  flex: none;
  width: 16px;
  height: 16px;
}

.pb-chev {
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: rotate 200ms var(--ease);
}

.pb-group[data-open] .pb-chev {
  rotate: 90deg;
}

.pb-label {
  font-size: 14px;
  line-height: 1.4;
  color: var(--text);
  transition: color 200ms ease;
}

.pb-label[data-empty] {
  color: var(--text-faint);
}

.pb-meta {
  flex: none;
  margin-left: auto;
  padding-left: 8px;
  font-size: 12.5px;
  color: var(--text-faint);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.pb-swap-enter-active {
  transition:
    opacity 180ms var(--ease),
    filter 180ms var(--ease),
    translate 180ms var(--ease);
}

.pb-swap-leave-active {
  transition:
    opacity 100ms ease-in,
    filter 100ms ease-in;
}

.pb-swap-enter-from {
  opacity: 0;
  filter: blur(3px);
  translate: 0 3px;
}

.pb-swap-leave-to {
  opacity: 0;
  filter: blur(3px);
}

.pb-panel {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 200ms var(--ease);
}

.pb-group[data-open] .pb-panel {
  grid-template-rows: 1fr;
}

.pb-panel-inner {
  min-height: 0;
  overflow: hidden;
  padding: 0 16px 0 36px;
  opacity: 0;
  filter: blur(4px);
  translate: 0 -4px;
  visibility: hidden;
  transition:
    opacity 180ms ease,
    filter 180ms ease,
    translate 200ms var(--ease),
    padding 200ms var(--ease),
    visibility 0ms 200ms;
}

.pb-group[data-open] .pb-panel-inner {
  padding-bottom: 14px;
  opacity: 1;
  filter: none;
  translate: 0;
  visibility: visible;
  transition:
    opacity 200ms ease 60ms,
    filter 200ms ease 60ms,
    translate 200ms var(--ease),
    padding 200ms var(--ease),
    visibility 0ms;
}

.pb-sub {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  column-gap: 12px;
}

.pb-check {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  cursor: pointer;
}

.pb-check input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.pb-check .pb-label {
  font-size: 13.5px;
  color: var(--text-secondary);
}

.pb-box {
  flex: none;
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border: 1px solid var(--edge-strong);
  border-radius: 5px;
  corner-shape: squircle;
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    scale 160ms ease-out;
}

.pb-check:active .pb-box {
  scale: 0.9;
}

.pb-box svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: var(--ground);
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.pb-box path {
  stroke-dasharray: 20;
  stroke-dashoffset: 20;
  transition: stroke-dashoffset 200ms var(--ease);
}

.pb-check input:checked + .pb-box {
  background: var(--accent);
  border-color: var(--accent);
}

.pb-check input:checked + .pb-box path {
  stroke-dashoffset: 0;
}




.pb-cats {
  display: grid;
}

.pb-cat-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 0;
}

.pb-cat-row + .pb-cat-row {
  border-top: 1px solid var(--edge);
}

.pb-cat-row:first-child {
  padding-top: 0;
}

.pb-cat-text {
  display: grid;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.pb-cat-text .pb-label {
  color: var(--text);
}

.pb-hint {
  font-size: 12.5px;
  color: var(--text-faint);
  overflow-wrap: anywhere;
}




.pb-advanced {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--edge);
}

.pb-advanced .pb-chips:empty {
  display: none;
}

.pb-advanced .pb-add {
  margin-top: 0;
}

.pb-advanced .pb-chips:not(:empty) + .pb-add {
  margin-top: 10px;
}

.pb-check input:focus-visible + .pb-box,
.pb-disclose:focus-visible,
.pb-icon:focus-visible,
.pb-btn:focus-visible,
.pb-reset:focus-visible,
.pb-token:focus-visible,
.pb-chip button:focus-visible,
.pb-input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.pb-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pb-token,
.pb-chip {
  display: inline-flex;
  align-items: center;
  height: 28px;
  border: 1px solid var(--edge);
  border-radius: 7px;
  corner-shape: squircle;
  font: 12.5px/1 var(--vp-font-family-mono);
}

.pb-token {
  padding: 0 9px;
  color: var(--text-faint);
  text-decoration: line-through;
  text-decoration-color: transparent;
  transition:
    color 160ms ease,
    background-color 160ms ease,
    border-color 160ms ease,
    text-decoration-color 160ms ease,
    scale 200ms ease-out;
}

.pb-token[aria-pressed="false"] {
  text-decoration-color: currentColor;
}

.pb-token[aria-pressed="true"] {
  color: var(--text);
  border-color: var(--edge-strong);
  background: #ffffff08;
}

.pb-token:active {
  scale: 0.96;
}

.pb-chip {
  gap: 2px;
  padding: 0 3px 0 9px;
  color: var(--text);
  border-color: var(--edge-strong);
  background: #ffffff08;
}

.pb-chip button,
.pb-icon {
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: var(--text-faint);
  transition:
    color 150ms ease,
    background-color 150ms ease,
    opacity 150ms ease,
    scale 200ms ease-out;
}

.pb-chip button {
  width: 22px;
  height: 22px;
}

.pb-icon {
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 8px;
}

.pb-icon:disabled {
  opacity: 0.3;
  cursor: default;
}

.pb-chip button:active,
.pb-icon:not(:disabled):active,
.pb-btn:active,
.pb-reset:active {
  scale: 0.96;
}

.pb-chip svg,
.pb-icon > svg,
.pb-btn svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.pb-add {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.pb-add .pb-input {
  flex: 1;
}

.pb-reveal {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 200ms var(--ease),
    opacity 200ms ease;
}

.pb-reveal[data-on] {
  grid-template-rows: 1fr;
  opacity: 1;
}

.pb-reveal > * {
  min-height: 0;
  overflow: hidden;
}

.pb-limit-title {
  color: var(--text);
}

.pb-rule-limit {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: var(--text-faint);
  transition: opacity 200ms ease;
}

.pb-rule-limit[data-off] {
  opacity: 0.35;
}

.pb-rule-limit .pb-num {
  width: 58px;
}

.pb-num:disabled {
  opacity: 0.5;
}

.pb-limit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding-top: 12px;
  font-size: 13px;
  color: var(--text-secondary);
}

.pb-limit label {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pb-input {
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--edge-strong);
  border-radius: 8px;
  corner-shape: squircle;
  background: var(--ground);
  color: var(--text);
  font: 13px/1 var(--vp-font-family-mono);
  transition:
    border-color 150ms ease,
    color 150ms ease;
}

.pb-num {
  width: 68px;
  padding-right: 4px;
  font-variant-numeric: tabular-nums;
}

.pb-input::placeholder {
  color: var(--text-faint);
}

.pb-select {
  padding-right: 6px;
  font-family: inherit;
  cursor: pointer;
}

.pb-select[data-tone="ALLOW"] {
  color: var(--vp-c-success-1);
}

.pb-select[data-tone="CHALLENGE"] {
  color: var(--vp-c-warning-1);
}

.pb-select[data-tone="DENY"] {
  color: var(--vp-c-danger-1);
}

.pb-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border: 1px solid var(--edge-strong);
  border-radius: 8px;
  corner-shape: squircle;
  font-size: 13px;
  color: var(--text);
  white-space: nowrap;
  transition:
    background-color 150ms ease,
    scale 200ms ease-out;
}

.pb-btn:has(svg) {
  padding-left: 8px;
}

.pb-rule-list {
  position: relative;
  padding: 0 12px 0 36px;
}

.pb-rule {
  display: flex;
  gap: 6px;
  padding-bottom: 10px;
}

.pb-value {
  flex: 1;
}

.pb-item-move,
.pb-item-enter-active {
  transition:
    opacity 200ms var(--ease),
    translate 200ms var(--ease),
    transform 200ms var(--ease),
    filter 200ms var(--ease);
}

.pb-item-leave-active {
  position: absolute;
  transition:
    opacity 150ms ease-in,
    filter 150ms ease-in;
}

.pb-item-enter-from {
  opacity: 0;
  translate: 0 -6px;
  filter: blur(4px);
}

.pb-item-leave-to {
  opacity: 0;
  filter: blur(4px);
}

.pb-settings {
  display: grid;
  gap: 8px;
}

.pb-setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13.5px;
  color: var(--text-secondary);
  transition: opacity 200ms ease;
}

.pb-setting[data-off] {
  opacity: 0.5;
}

.pb-codes {
  flex-wrap: wrap;
  row-gap: 0;
}

.pb-code-pick {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-faint);
}

.pb-out {
  border-top: 1px solid var(--edge);
  background: var(--vp-code-block-bg);
}

.pb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 6px 0 16px;
  font-size: 12.5px;
  color: var(--text-faint);
}

.pb-head-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.pb-reset {
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--text-faint);
  transition:
    color 150ms ease,
    background-color 150ms ease,
    scale 200ms ease-out;
}

@media (hover: hover) {
  .pb-disclose:not(.pb-static):hover {
    background: #ffffff08;
  }

  .pb-icon:not(:disabled):hover,
  .pb-chip button:hover,
  .pb-reset:hover {
    color: var(--text);
    background: #ffffff0d;
  }

  .pb-btn:hover {
    background: #ffffff0a;
  }

  .pb-token:hover {
    border-color: var(--edge-strong);
  }

  .pb-input:hover {
    border-color: #ffffff2e;
  }
}

.pb-code {
  margin: 0;
  padding: 6px 0 16px;
  overflow-x: auto;
  scrollbar-width: none;
  font: 13.5px/1.7 var(--vp-font-family-mono);
  color: var(--text-secondary);
}

.pb-code code {
  display: block;
  min-width: max-content;
  white-space: pre !important;
}

.pb-line {
  display: block;
  height: 1.7em;
  padding: 0 16px;
}

.pb-line-enter-active {
  animation: pb-fresh 1.4s ease-out;
  transition:
    height 200ms var(--ease),
    opacity 200ms var(--ease),
    translate 200ms var(--ease);
}

.pb-line-leave-active {
  transition:
    height 200ms var(--ease),
    opacity 120ms ease-in;
}

.pb-line-enter-from {
  height: 0;
  opacity: 0;
  translate: -4px 0;
}

.pb-line-leave-to {
  height: 0;
  opacity: 0;
}

@keyframes pb-fresh {
  from {
    background: color-mix(in oklab, var(--accent) 16%, transparent);
  }
  to {
    background: transparent;
  }
}

.pb-key {
  color: var(--accent);
}

.pb-val {
  color: var(--text);
}

@media (prefers-reduced-motion: reduce) {
  .pb * {
    transition-duration: 0ms !important;
    animation-duration: 0ms !important;
  }
}

@media (max-width: 640px) {
  .pb-cat-row {
    flex-wrap: wrap;
    gap: 8px;
  }

  .pb-row {
    flex-wrap: wrap;
    padding-bottom: 8px;
  }

  .pb-row > .pb-disclose {
    flex-basis: 100%;
  }

  .pb-row > :is(:deep(.seg), .pb-btn, .pb-disclose + .pb-code-pick) {
    margin-left: 28px;
  }

  .pb-panel-inner:not(.pb-settings),
  .pb-rule-list {
    padding-left: 16px;
  }

  .pb-rule {
    flex-wrap: wrap;
  }

  .pb-value {
    flex-basis: 100%;
    order: -1;
  }

  .pb-rule .pb-select {
    flex: 1;
  }

  .pb-setting {
    flex-wrap: wrap;
  }
}
</style>
