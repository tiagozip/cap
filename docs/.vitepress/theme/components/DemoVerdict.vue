<script setup>
import { defineAsyncComponent, ref, watch } from "vue";
import { demoVerdict } from "../demoCheck.js";

const DemoVerdictCard = defineAsyncComponent(() => import("./DemoVerdictCard.vue"));
const wanted = ref(Boolean(demoVerdict.value));

watch(
  demoVerdict,
  () => {
    wanted.value = true;
  },
  { once: true },
);
</script>

<template>
  <DemoVerdictCard v-if="wanted" />
</template>
