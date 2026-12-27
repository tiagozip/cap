<script setup>
const RANGES = ["0 to 65,535", "65,536 to 131,071", "131,072 to 196,607"];
const SAME = [70, 45, 85, 55, 65];
const ROWS = [
  { name: "SHA-256", note: "One function for every number", programs: RANGES.map(() => SAME) },
  {
    name: "HashWX",
    note: "A new function for each block of numbers",
    programs: [
      [80, 35, 60, 90, 40],
      [45, 75, 90, 30, 65],
      [60, 90, 40, 70, 85],
    ],
  },
];
</script>

<template>
  <figure class="hblocks" aria-label="SHA-256 uses one function for every number a solver tries. HashWX generates a new function for each block of 65,536 numbers.">
    <div v-for="{ name, note, programs } in ROWS" :key="name" class="hblocks-row" aria-hidden="true">
      <p><b>{{ name }}</b>{{ note }}</p>
      <div class="hblocks-set">
        <div v-for="(program, i) in programs" :key="i" :class="['hblocks-block', name === 'HashWX' && `tone-${i}`]">
          <span class="hblocks-code"><i v-for="(width, n) in program" :key="n" :style="{ width: `${width}%` }"></i></span>
          <span class="hblocks-range">{{ RANGES[i] }}</span>
        </div>
      </div>
    </div>
  </figure>
</template>

<style scoped>
.hblocks {
  display: grid;
  gap: 20px;
  margin: 24px 0;
  padding: 16px;
  border-radius: 16px;
  background: var(--vp-c-bg-soft);
}

.hblocks-row p {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  margin: 0 0 8px;
  color: var(--vp-c-text-2);
  font-size: 13px;
  line-height: 20px;
}

.hblocks-row b {
  color: var(--vp-c-text-1);
  font-weight: 600;
}

.hblocks-set {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.hblocks-block {
  --tone: var(--vp-c-text-3);
  display: grid;
  align-content: start;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  background: var(--vp-c-bg);
  box-shadow: 0 0 0 1px var(--vp-c-divider);
}

.tone-0 {
  --tone: #7287fd;
}

.tone-1 {
  --tone: #179299;
}

.tone-2 {
  --tone: #df8e1d;
}

.hblocks-code {
  display: grid;
  gap: 5px;
}

.hblocks-code i {
  height: 4px;
  border-radius: 2px;
  background: var(--tone);
}

.hblocks-range {
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 16px;
  text-wrap: balance;
}
</style>
