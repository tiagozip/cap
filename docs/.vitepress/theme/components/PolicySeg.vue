<script setup>
import { computed, useId } from "vue";

const props = defineProps({
  options: { type: Array, required: true },
  label: { type: String, required: true },
  disabled: { type: Boolean, default: false },
});
const model = defineModel();
const name = useId();
const found = computed(() => props.options.findIndex((o) => o.value === model.value));
const index = computed(() => Math.max(0, found.value));
const tone = computed(() => props.options[index.value]?.tone ?? "neutral");
</script>

<template>
  <div
    class="seg"
    role="radiogroup"
    :aria-label="label"
    :aria-disabled="disabled || undefined"
    :data-tone="tone"
    :data-mixed="found < 0 || undefined"
    :style="{ '--n': options.length, '--i': index }"
  >
    <span class="seg-thumb" aria-hidden="true" />
    <label v-for="o in options" :key="o.value">
      <input v-model="model" type="radio" :name="name" :value="o.value" :disabled="disabled" />
      <span>{{ o.label }}</span>
    </label>
  </div>
</template>

<style scoped>
.seg {
  --ease: cubic-bezier(0.23, 1, 0.32, 1);
  --tint: #ffffff12;
  --ink: var(--text);
  position: relative;
  flex: none;
  display: grid;
  grid-template-columns: repeat(var(--n), 1fr);
  padding: 2px;
  border: 1px solid var(--edge);
  border-radius: 9px;
  corner-shape: squircle;
  transition: opacity 200ms ease;
}

.seg[data-tone="allow"] {
  --tint: var(--vp-c-success-soft);
  --ink: var(--vp-c-success-1);
}

.seg[data-tone="challenge"] {
  --tint: var(--vp-c-warning-soft);
  --ink: var(--vp-c-warning-1);
}

.seg[data-tone="deny"] {
  --tint: var(--vp-c-danger-soft);
  --ink: var(--vp-c-danger-1);
}

.seg[aria-disabled] {
  opacity: 0.4;
}

.seg-thumb {
  position: absolute;
  inset: 2px auto 2px 2px;
  width: calc((100% - 4px) / var(--n));
  translate: calc(100% * var(--i)) 0;
  border-radius: 7px;
  corner-shape: squircle;
  background: var(--tint);
  transition:
    translate 320ms var(--ease),
    background-color 200ms ease;
}

label {
  position: relative;
}

input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

span:not(.seg-thumb) {
  display: block;
  padding: 4px 9px;
  font-size: 12.5px;
  text-align: center;
  white-space: nowrap;
  color: var(--text-faint);
  cursor: pointer;
  transition: color 180ms ease;
}

input:checked + span {
  color: var(--ink);
}

input:disabled + span {
  cursor: default;
}

input:focus-visible + span {
  border-radius: 7px;
  outline: 2px solid var(--accent);
  outline-offset: 0;
}

@media (hover: hover) {
  label:hover input:not(:checked, :disabled) + span {
    color: var(--text-secondary);
  }
}

@media (prefers-reduced-motion: reduce) {
  .seg-thumb,
  span {
    transition-duration: 0ms;
  }
}

.seg[data-mixed] .seg-thumb {
  opacity: 0;
}
</style>
