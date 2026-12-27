<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId, useTemplateRef } from "vue";
import { fixCsp, PLACEHOLDER_SERVER } from "../cspFixer.js";
import CopyCheck from "./CopyCheck.vue";
import { usePageStrings } from "./pages.strings.js";

const { t } = usePageStrings("csp");
const id = useId();
const policy = ref("");
const policyBox = useTemplateRef("policyBox");
const server = ref("");
const files = ref("cdn");
const copied = ref(false);
let timer = 0;

const result = computed(() => fixCsp(policy.value, { server: server.value, files: files.value }));
const rich = (text, values = {}) =>
  text.split("`").map((part, i) => ({ code: i % 2 === 1, text: part.replace(/\{(\w+)\}/g, (_, key) => values[key]) }));

const error = computed(() => {
  const { status, name } = result.value;
  return status === "invalid" ? rich(t.value.invalid) : status === "unknown" ? rich(t.value.unknown, { name }) : null;
});

const notes = computed(() => {
  const { reasons = [], notes: found = [] } = result.value;
  const nonce = reasons.some(({ source }) => source.startsWith("'nonce-")) ? [rich(t.value.nonce)] : [];
  const seen = found.filter((note, i) => note.type !== "created" || found.findIndex(({ type, from }) => type === "created" && from === note.from) === i);
  return [...seen.map((note) => rich(t.value[note.type], note)), ...nonce];
});

const copy = async () => {
  try {
    await navigator.clipboard.writeText(result.value.header.trim());
  } catch {
    return;
  }
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => {
    copied.value = false;
  }, 1600);
};

onMounted(() => {
  policy.value = policyBox.value.value;
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="csp">
    <div class="csp-field">
      <label :for="`${id}-policy`">{{ t.input }}</label>
      <textarea
        :id="`${id}-policy`"
        ref="policyBox"
        v-model="policy"
        rows="3"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
        placeholder="Content-Security-Policy: default-src 'self'"
        :aria-invalid="!!error || undefined"
        :aria-describedby="error ? `${id}-error` : undefined"
      />
      <p v-if="error" :id="`${id}-error`" class="csp-error" role="status">
        <component :is="part.code ? 'code' : 'span'" v-for="(part, i) in error" :key="i">{{ part.text }}</component>
      </p>
    </div>
    <div v-if="result.status !== 'empty' && !error" class="csp-options">
      <div class="csp-field">
        <label :for="`${id}-server`">{{ t.server }}</label>
        <input
          :id="`${id}-server`"
          v-model="server"
          type="text"
          inputmode="url"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          :placeholder="PLACEHOLDER_SERVER"
          :aria-invalid="result.status === 'server' || undefined"
          :aria-describedby="result.status === 'server' ? `${id}-server-error` : undefined"
        />
        <p v-if="result.status === 'server'" :id="`${id}-server-error`" class="csp-error" role="status">{{ t.badServer }}</p>
      </div>
      <div class="csp-field">
        <label :for="`${id}-files`">{{ t.files }}</label>
        <span class="csp-select">
          <select :id="`${id}-files`" v-model="files">
            <option value="cdn">{{ t.cdn }}</option>
            <option value="server">{{ t.own }}</option>
            <option value="self">{{ t.self }}</option>
          </select>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
        </span>
      </div>
    </div>
    <div v-if="result.segments" class="csp-result">
      <p v-if="result.status === 'ok'" class="csp-ok" role="status">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4 6.6 11.4 12.5 5" /></svg>
        <span>{{ result.notes.length ? t.okNotes : t.ok }}</span>
      </p>
      <template v-else>
        <div class="csp-head">
          <span>{{ t.result }}</span>
          <button type="button" class="csp-copy" :aria-label="copied ? t.copied : t.copy" @click="copy">
            <CopyCheck :copied="copied" :size="16" :stroke-width="1.6" />
          </button>
        </div>
        <pre class="csp-out" tabindex="0" :aria-label="t.result"><component :is="part.added ? 'ins' : 'span'" v-for="(part, i) in result.segments" :key="i">{{ part.text }}</component></pre>
        <dl class="csp-reasons">
          <div v-for="entry in result.reasons" :key="`${entry.name} ${entry.source}`">
            <dt><span>{{ entry.name }}</span> {{ entry.source }}</dt>
            <dd>{{ t.reasons[entry.reason] }}</dd>
          </div>
        </dl>
      </template>
      <ul v-if="notes.length" class="csp-notes">
        <li v-for="(note, n) in notes" :key="n">
          <component :is="part.code ? 'code' : 'span'" v-for="(part, i) in note" :key="i">{{ part.text }}</component>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.csp {
  margin: 24px 0 32px;
  border-radius: 14px;
  corner-shape: squircle;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--edge);
}

.csp-field {
  display: grid;
  align-content: start;
  gap: 8px;
  min-width: 0;
}

.csp > .csp-field {
  padding: 16px 20px 20px;
}

.csp-field label,
.csp-head {
  font-size: 0.875rem;
  line-height: 20px;
  color: var(--text-secondary);
}

.csp :is(textarea, input, select) {
  width: 100%;
  border: 0;
  border-radius: 8px;
  background: var(--ground);
  box-shadow: inset 0 0 0 1px var(--edge-strong);
  font-size: 0.8125rem;
  color: var(--text);
  transition: box-shadow 120ms;
}

.csp :is(textarea, input) {
  font-family: var(--vp-font-family-mono);
}

.csp textarea {
  display: block;
  min-height: 88px;
  padding: 10px 12px;
  line-height: 1.7;
  field-sizing: content;
  max-height: 260px;
  resize: vertical;
}

.csp :is(input, select) {
  height: 40px;
  padding: 0 12px;
}

.csp select {
  appearance: none;
  padding-right: 34px;
  font-size: 0.875rem;
  cursor: pointer;
}

.csp-select {
  position: relative;
}

.csp-select svg {
  position: absolute;
  top: 12px;
  right: 11px;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}

.csp ::placeholder {
  color: var(--text-faint);
  opacity: 1;
}

.csp :is(textarea, input, select):focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -1px;
}

.csp [aria-invalid] {
  box-shadow: inset 0 0 0 1px var(--vp-c-danger-1);
}

.csp .csp-error {
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.5;
  color: var(--vp-c-danger-1);
}

.csp-options {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 16px;
  padding: 0 20px 20px;
}

.csp-result {
  border-top: 1px solid var(--edge);
}

.csp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 8px 0 20px;
}

.csp-copy {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  color: var(--text-faint);
  transition: color 120ms;
}

.csp .csp-out {
  margin: 0;
  padding: 4px 20px 20px;
  font: 0.8125rem/1.85 var(--vp-font-family-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--prose);
}

.csp-out:focus-visible {
  outline-offset: -4px;
}

.csp-out ins {
  padding: 0.15em 0.3em;
  margin-inline: -0.05em;
  border-radius: 5px;
  background: #a6e3a124;
  color: var(--vp-c-success-1);
  text-decoration: none;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

.csp-reasons {
  margin: 0 20px;
}

.csp-reasons > div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 4px 24px;
  padding: 11px 0;
  border-top: 1px solid var(--edge);
}

.csp-reasons dt {
  font: 0.8125rem/1.6 var(--vp-font-family-mono);
  overflow-wrap: anywhere;
  color: var(--text);
}

.csp-reasons dt span {
  color: var(--text-faint);
}

.csp-reasons dd {
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.5;
  color: var(--prose);
  text-wrap: pretty;
}

.csp .csp-notes {
  margin: 0 20px;
  padding: 14px 0 18px;
  border-top: 1px solid var(--edge);
  list-style: none;
}

.csp .csp-notes li {
  margin: 0;
  max-width: none;
  font-size: 0.875rem;
  line-height: 1.6;
  color: var(--text-secondary);
}

.csp .csp-notes li + li {
  margin-top: 6px;
}

.csp .csp-ok {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  padding: 16px 20px;
  font-size: 0.9375rem;
  line-height: 1.5;
  color: var(--text);
}

.csp-ok svg {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--vp-c-success-1);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) {
  .csp :is(textarea, input, select):hover:not([aria-invalid]) {
    box-shadow: inset 0 0 0 1px #ffffff33;
  }

  .csp-copy:hover {
    color: var(--text);
  }
}

@media (pointer: coarse) {
  .csp :is(textarea, input, select) {
    font-size: 1rem;
  }

  .csp-copy {
    width: 44px;
    height: 44px;
  }
}

@media (max-width: 639px) {
  .csp-options,
  .csp-reasons > div {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
