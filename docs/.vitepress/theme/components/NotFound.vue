<script setup>
import { defineAsyncComponent } from "vue";

const LostPage = defineAsyncComponent(() => import("./LostPage.vue"));
</script>

<template>
  <LostPage />
</template>
