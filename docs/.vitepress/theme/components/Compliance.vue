<script setup>
const groups = [
  {
    id: "privacy",
    title: "Privacy & data protection",
    items: [
      {
        code: "GDPR",
        region: "European Union",
        flag: "eu",
        name: "General Data Protection Regulation",
        note: "No cookies or tracking for end users, and no third-party calls once you host the widget files. You stay the sole controller.",
      },
      {
        code: "CCPA / CPRA",
        region: "California, USA",
        flag: "us",
        name: "California Consumer Privacy Act",
        note: "Cap never sells or shares personal information and builds no consumer profiles.",
      },
      {
        code: "HIPAA",
        region: "United States",
        flag: "us",
        name: "Health Insurance Portability and Accountability Act",
        note: "No PHI is ever touched and everything runs on your own infrastructure.",
      },
      {
        code: "PIPEDA / CPPA",
        region: "Canada",
        flag: "ca",
        name: "Personal Information Protection and Electronic Documents Act",
        note: "Nothing is disclosed or sold to third parties, and you choose what capd keeps.",
      },
      {
        code: "LGPD",
        region: "Brazil",
        flag: "br",
        name: "Lei Geral de Proteção de Dados",
        note: "Self-hosted with no profiling and no data sharing keeps processing minimal and fully under your control.",
      },
      {
        code: "DPDPA",
        region: "India",
        flag: "in",
        name: "Digital Personal Data Protection Act",
        note: "What capd stores stays on your servers, and you can shorten or drop IP addresses.",
      },
      {
        code: "PIPL",
        region: "China",
        flag: "cn",
        name: "Personal Information Protection Law",
        note: "Self-host in-region and no data ever leaves your infrastructure.",
      },
      {
        code: "152-FZ",
        region: "Personal data law",
        flag: "law",
        name: 'Federal Law No. 152-FZ "On Personal Data"',
        note: "Self-host on your own infrastructure, including in-region. No cookies, tracking, profiling, or third-party calls are required in the verification flow.",
      },
    ],
  },
  {
    id: "accessibility",
    title: "Accessibility",
    items: [
      {
        code: "WCAG 2.2 AA",
        region: "International",
        flag: "globe",
        name: "Web Content Accessibility Guidelines",
      },
      {
        code: "EAA / EN 301 549",
        region: "European Union",
        flag: "eu",
        name: "European Accessibility Act",
      },
      {
        code: "Section 508",
        region: "United States",
        flag: "us",
        name: "Rehabilitation Act, Section 508",
      },
      {
        code: "i18n",
        region: "Global",
        flag: "globe",
        name: "Localization & RTL support",
      },
    ],
  },
];
</script>

<template>
  <div class="cap-compliance">
    <section v-for="group in groups" :key="group.title" class="cc-group">
      <h2 :id="group.id">{{ group.title }}</h2>

      <ul class="cc-grid">
        <li v-for="item in group.items" :key="item.code" class="cc-card">
          <div class="cc-card-top">
            <span class="cc-flag" aria-hidden="true">
              <svg
                v-if="item.flag === 'globe'"
                viewBox="0 0 32 32"
                width="28"
                height="28"
              >
                <rect x="1" y="1" width="30" height="30" rx="6" fill="#1f6feb" />
                <g
                  fill="none"
                  stroke="#fff"
                  stroke-width="1.6"
                  stroke-linecap="round"
                >
                  <circle cx="16" cy="16" r="10" />
                  <ellipse cx="16" cy="16" rx="4.2" ry="10" />
                  <path d="M6.4 13h19.2M6.4 19h19.2M16 6v20" />
                </g>
              </svg>
              <svg
                v-else-if="item.flag === 'law'"
                viewBox="0 0 32 32"
                width="28"
                height="28"
              >
                <rect x="1" y="1" width="30" height="30" rx="6" fill="#45475a" />
                <g
                  fill="none"
                  stroke="#fff"
                  stroke-width="1.6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M11 7h7l5 5v13H11z" />
                  <path d="M18 7v5h5M14 17h6M14 21h6" />
                </g>
              </svg>
              <img
                v-else
                :src="`/assets/flags/${item.flag}.svg`"
                :alt="`${item.region} flag`"
                width="28"
                height="28"
                loading="lazy"
              />
            </span>
            <div class="cc-card-id">
              <span class="cc-code">{{ item.code }}</span>
              <span class="cc-region">{{ item.region }}</span>
            </div>
            <span class="cc-check" role="img" title="Compliant" aria-label="Compliant">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path
                  fill="none"
                  stroke="currentColor"
                  stroke-width="3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="m5 12 5 5L20 7"
                />
              </svg>
            </span>
          </div>
          <p class="cc-name">{{ item.name }}</p>
          <p v-if="item.note" class="cc-note">{{ item.note }}</p>
        </li>
      </ul>
    </section>
  </div>

  <small class="cc-disclaimer">This page describes how Cap is designed to support these regulations. It is not legal advice. Your overall compliance also depends on how you deploy Cap and the rest of your application.</small>
</template>

<style scoped>
.cap-compliance {
  margin: 0 0 8px;
}

.cc-grid {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 40px;
}

.cc-card {
  padding: 20px 0 22px;
  border-top: 1px solid var(--edge);
}

.cc-card:nth-child(-n + 2) {
  border-top-color: var(--edge-strong);
}

.cc-card-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.cc-flag {
  flex: none;
  width: 28px;
  height: 28px;
}

.cc-flag :is(img, svg) {
  display: block;
  width: 28px;
  height: 28px;
  border-radius: 7px;
}

.cc-card-id {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 10px;
  min-width: 0;
}

.cc-code {
  font-size: 1.0625rem;
  font-weight: 500;
  line-height: 1.4;
  letter-spacing: -0.01em;
  color: var(--text);
}

.cc-region {
  font-size: 0.875rem;
  line-height: 1.4;
  color: var(--text-faint);
}

.cc-check {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: var(--vp-c-success-1);
  background: #a6e3a11f;
}

.cc-check svg {
  width: 13px;
  height: 13px;
}

.cc-name {
  margin: 14px 0 0;
  font-size: 0.9375rem;
  line-height: 1.5;
  color: var(--text);
  text-wrap: pretty;
}

.cc-note {
  margin: 4px 0 0;
  font-size: 0.9375rem;
  line-height: 1.6;
  color: var(--prose);
  text-wrap: pretty;
}

.cc-disclaimer {
  display: block;
  max-width: var(--measure);
  margin-top: 48px;
  font-size: 0.875rem;
  line-height: 1.6;
  color: var(--text-faint);
}

@media (max-width: 767px) {
  .cc-grid {
    grid-template-columns: 1fr;
  }

  .cc-card:nth-child(2) {
    border-top-color: var(--edge);
  }
}
</style>
