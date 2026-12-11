<script setup>
defineProps({
  src: { type: String, required: true },
  alt: { type: String, required: true },
  tilt: { type: Boolean, default: false },
  float: { type: Boolean, default: false },
  bg: { type: String, default: "aurora" },
});
</script>

<template>
  <figure class="docshot" :class="{ tilt, float }"
    :style="{ '--bg': `url(/shots/bg/${bg === 'farallon' ? 'aurora-farallon' : 'aurora'}.webp)` }">
    <div class="docshot-stage">
      <img class="docshot-img light" :src="`${src}-light.webp`" :alt="alt" loading="lazy" decoding="async" />
      <img class="docshot-img dark" :src="`${src}-dark.webp`" :alt="alt" loading="lazy" decoding="async" />
    </div>
  </figure>
</template>

<style scoped>
.docshot {
  margin: 28px 0 32px;
  border-radius: 16px;
  overflow: hidden;
  aspect-ratio: 16 / 9.4;
  position: relative;
  background: #11111b var(--bg) center / cover no-repeat;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
}

.docshot-stage {
  position: absolute;
  inset: 9% -6% -14% 7%;
}

.tilt .docshot-stage {
  inset: 12% -10% -20% 10%;
  transform: perspective(1800px) rotateX(14deg) rotateY(-12deg) rotateZ(3deg);
  transform-origin: 30% 20%;
}

.float .docshot-stage {
  inset: 50% auto auto 50%;
  width: 78%;
  translate: -50% -50%;
}

.docshot-img {
  display: block;
  width: 100%;
  border-radius: 10px;
  outline: 1px solid rgba(0, 0, 0, 0.08);
  outline-offset: -1px;
  box-shadow:
    0 1px 2px rgba(17, 17, 27, 0.08),
    0 8px 24px rgba(17, 17, 27, 0.14),
    0 30px 60px rgba(17, 17, 27, 0.18);
}

@media (max-width: 640px) {
  .docshot {
    margin-inline: -24px;
    border-radius: 0;
  }
}
</style>

<style>
html.dark .float .docshot-stage {
  inset: 50% auto auto 50%;
  width: 78%;
  translate: -50% -50%;
}

.docshot-img {
  outline-color: rgba(255, 255, 255, 0.08);
}

.docshot-img.dark,
html.dark .docshot-img.light {
  display: none;
}

html.dark .docshot-img.dark {
  display: block;
}
</style>
