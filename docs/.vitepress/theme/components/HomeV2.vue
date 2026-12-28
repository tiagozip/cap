<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useData } from "vitepress";
import VPNavBarSearch from "vitepress/dist/client/theme-default/components/VPNavBarSearch.vue";
import VPNavBarTranslations from "vitepress/dist/client/theme-default/components/VPNavBarTranslations.vue";
import CopyCheck from "./CopyCheck.vue";
import DashboardDemo from "./DashboardDemo.vue";
import HomeAgents from "./HomeAgents.vue";
import HomeBots from "./HomeBots.vue";
import HomeAccounts from "./HomeAccounts.vue";
import HomeGate from "./HomeGate.vue";
import HomeDemo from "./HomeDemo.vue";
import HomeOdometer from "./HomeOdometer.vue";
import HomeToolbox from "./HomeToolbox.vue";
import { demoInstrumentation, judgeDemo, onDemoError } from "../demoCheck.js";
import { homeV2Strings } from "./homeV2.strings.js";

const { localeIndex, lang } = useData();
const t = computed(() => ({ ...homeV2Strings.en, ...homeV2Strings[localeIndex.value] }));
const heroLines = computed(() => {
  let i = 0;
  return [t.value.heroTitle, t.value.heroTitleDim].map((line) => line.split(" ").map((w) => ({ w, i: i++ })));
});
const trustParts = computed(() => t.value.trustLine.split("{n}"));
const numLang = computed(() => (localeIndex.value === "root" ? "en" : localeIndex.value));
const lp = computed(() => (localeIndex.value === "root" ? "" : `/${localeIndex.value}`));

const starsFallback = __CAP_STARS__;
const gateIcons = [
  ["M12 3.5 5 6.5v5c0 4.2 2.9 7.7 7 9 4.1-1.3 7-4.8 7-9v-5Z", "m9 12 2 2 4-4.5"],
  ["M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z", "m16 16 4 4"],
  ["M4.5 4.5h15v15h-15Z", "M9 4.5v6h6M4.5 15h6v4.5M15 10.5v4.5h4.5"],
  ["M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.9 1.8-1.9 0-1.4-1-2 0-3.1.8-.9 2-.7 3.2-.7 2 0 3.5-1.3 3.5-3.5A8.3 8.3 0 0 0 12 3.5Z", "M7.5 12.5h.01M9.5 8h.01M14.5 8h.01"],
];
const accountIcons = [
  ["M3 12h3.5l2.5-7 4 14 2.5-7H21"],
  ["M3.5 6.5h17v11h-17Z", "m3.5 7.5 8.5 6 8.5-6"],
  ["M6 10.5h12v9H6Z", "M8.5 10.5V7.5a3.5 3.5 0 0 1 6.8-1.2"],
  ["M15 19.5a6 6 0 0 0-12 0", "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z", "M18.5 8v6M15.5 11h6"],
];
const botIcons = [
  ["m4.5 7 5 5-5 5", "M12 17h7.5"],
  ["M3 3l18 18", "M10.5 5.2A9.6 9.6 0 0 1 12 5c5 0 8.5 4.4 9.5 7a12 12 0 0 1-2.6 3.7", "M6.4 6.6C4.3 8 3 10.2 2.5 12c1 2.6 4.5 7 9.5 7a9.4 9.4 0 0 0 5.2-1.6", "M9.9 9.9a3 3 0 0 0 4.2 4.2"],
  ["M12 3.5 13.7 8.3 18.5 10l-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7Z", "M18 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z"],
  ["M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z", "m8.5 12.3 2.5 2.5 4.5-5"],
];
const feats = computed(() => {
  const s = t.value;
  return [
    { id: "gate", title: s.gateTitle, facts: s.gateFeatures, icons: gateIcons, href: "/guide/gate/" },
    { id: "accounts", title: s.accountsTitle, facts: s.accountsFacts, icons: accountIcons, href: "/guide/capd/accounts" },
    { id: "bots", title: `${s.botsTitle} ${s.botsTitleDim}`, facts: s.botsFacts, icons: botIcons, href: `${lp.value}/guide/instrumentation` },
  ];
});
const faq = computed(() => {
  const s = t.value;
  const p = lp.value;
  return [
    { q: s.faqHowQ, a: s.faqHowA },
    { q: s.faqAgentsQ, a: s.faqAgentsA },
    { q: s.faqGdprQ, a: s.faqGdprA },
    { q: s.faqMigrateQ, a: s.faqMigrateA },
    { q: s.faqCostQ, a: s.faqCostA },
    {
      q: s.faqOpenQ,
      html: `${s.faqOpenA1}<a href="${p}/guide/capd/">${s.faqOpenLink}</a>${s.faqOpenA2}`,
    },
    {
      q: s.faqAltQ,
      html: `${s.faqAltA1}<a href="${p}/guide/alternatives/recaptcha.html">reCAPTCHA</a>${s.faqAltSep1}<a href="${p}/guide/alternatives/hcaptcha.html">hCaptcha</a>${s.faqAltSep2}<a href="${p}/guide/alternatives/turnstile.html">Turnstile</a>${s.faqAltA2}`,
    },
  ];
});

const ghPath = "M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.69-3.87-1.54-3.87-1.54-.52-1.32-1.27-1.67-1.27-1.67-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.75 2.68 1.24 3.34.95.1-.74.4-1.24.72-1.53-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .96-.31 3.15 1.18.91-.25 1.89-.38 2.86-.38.97 0 1.95.13 2.86.38 2.19-1.49 3.15-1.18 3.15-1.18.62 1.58.23 2.75.11 3.04.73.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.11 0 1.52-.01 2.75-.01 3.12 0 .31.21.67.8.56C20.71 21.38 24 17.08 24 12c0-6.27-5.23-11.5-11.5-11.5z";
const onKey = (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (e.target.closest?.("input, textarea, select, [contenteditable], .VPLocalSearchBox")) return;
  const key = e.key.toLowerCase();
  if (key === "s") location.href = `${lp.value}/guide/`;
};
onMounted(() => addEventListener("keydown", onKey));
onBeforeUnmount(() => removeEventListener("keydown", onKey));
const festive = ref(false);
onMounted(() => {
  const now = new Date();
  festive.value = now.getMonth() === 11 && now.getDate() >= 24 && now.getDate() <= 26;
});
const fromWidget = ref(false);
const fromWidgetHost = ref("");

const quoteText = computed(() => {
  const s = t.value;
  return `${s.quoteLead}${s.quoteHl1}${s.quoteMid1}${s.quoteHl2}${s.quoteMid2}${s.quoteHl3}${s.quoteEnd}`.trim();
});


const cleanups = [];

const track = (name, props) => {
  try {
    window.plausible?.(name, props ? { props } : undefined);
  } catch {}
};

const trackCta = ({ target }) => {
  const el = target.closest("[data-cta]");
  if (el) track("cta_click", { cta: el.dataset.cta, location: el.dataset.ctaLocation });
};

const agents = [
  {
    name: "Claude Code",
    fg: "#d97757",
    d: "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z",
  },
  {
    name: "Codex",
    fg: "var(--text)",
    d: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
  },
  {
    name: "Cursor",
    fg: "var(--text)",
    d: "M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23",
  },
];
const promptCopied = ref(false);
let promptTimer = 0;
const aiOpen = ref(false);
const aiMenu = ref(null);
const setupPrompt = "Read https://trycap.dev/prompt.md and follow it to add Cap to this project.";
const chatPrompt = encodeURIComponent("Read https://trycap.dev/prompt.md and help me add Cap to my website.");
const aiLinks = [
  { name: "Claude", cta: "open_claude", icon: agents[0], href: `https://claude.ai/new?q=${chatPrompt}` },
  { name: "ChatGPT", cta: "open_chatgpt", icon: agents[1], href: `https://chatgpt.com/?q=${chatPrompt}` },
  {
    name: "Cursor",
    cta: "open_cursor",
    icon: agents[2],
    href: `https://cursor.com/link/prompt?text=${encodeURIComponent(setupPrompt)}`,
  },
];
const hopping = ref(false);
const hop = () => {
  hopping.value = false;
  requestAnimationFrame(() => {
    hopping.value = true;
  });
};
const toggleAi = () => {
  aiOpen.value = !aiOpen.value;
  hop();
};
const closeAi = () => {
  aiOpen.value = false;
  aiMenu.value?.querySelector(".prompt-btn").focus();
};
const onAiOutside = (e) => {
  if (!aiMenu.value?.contains(e.target)) aiOpen.value = false;
};
onMounted(() => document.addEventListener("pointerdown", onAiOutside));
cleanups.push(() => document.removeEventListener("pointerdown", onAiOutside));
const copyPrompt = async () => {
  closeAi();
  try {
    await navigator.clipboard.writeText(setupPrompt);
  } catch {
    window.open("/prompt.md", "_blank", "noopener");
    return;
  }
  track("cta_click", { cta: "copy_prompt", location: "hero" });
  hop();
  promptCopied.value = false;
  requestAnimationFrame(() => {
    promptCopied.value = true;
  });
  clearTimeout(promptTimer);
  promptTimer = setTimeout(() => {
    promptCopied.value = false;
  }, 2200);
};
cleanups.push(() => clearTimeout(promptTimer));


const dismissWidgetBanner = () => {
  fromWidget.value = false;
  try {
    sessionStorage.setItem("cap-widget-banner-dismissed", "1");
  } catch {}
  track("widget_banner_dismiss");
};

onMounted(() => {
  document.documentElement.classList.add("home-v2-active");

  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("utm_source") === "cap_widget" && sessionStorage.getItem("cap-widget-banner-dismissed") !== "1") {
      const host = (params.get("utm_content") || "").trim();
      if (host && /^[a-z0-9.\-]+$/i.test(host) && host.length <= 80) fromWidgetHost.value = host;
      fromWidget.value = true;
      track("widget_banner_shown", { host: fromWidgetHost.value || "(unknown)" });
    }
  } catch {}

  document.addEventListener("error", onDemoError);
  cleanups.push(() => document.removeEventListener("error", onDemoError));

  const prevFetch = window.CAP_CUSTOM_FETCH;
  window.CAP_CUSTOM_FETCH = async (url, options) => {
    if (url === "/api/challenge") {
      const hex = (n) =>
        Array.from(window.crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
      track("demo");
      return new Response(
        JSON.stringify({
          challenge: Array.from({ length: 50 }, () => [hex(16), hex(2)]),
          token: "",
          expires: Date.now() + 600000,
          ...(await demoInstrumentation()),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url === "/api/redeem") {
      judgeDemo(options);
      track("demo-solved");
      return new Response(JSON.stringify({ success: true, token: "", expires: Date.now() + 3600000 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return prevFetch ? prevFetch(url, options) : window.fetch(url, options);
  };

  const feats = document.querySelectorAll("#homev2 .feat");
  if (feats.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -15% 0px" },
    );
    for (const el of feats) {
      el.classList.add("will-in");
      io.observe(el);
    }
    cleanups.push(() => io.disconnect());
  }

  const trust = document.querySelector("#homev2 .trust");
  if (trust && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        track("trust_view");
      },
      { threshold: 0.6 },
    );
    io.observe(trust);
    cleanups.push(() => io.disconnect());
  }

  (async () => {
    const els = document.querySelectorAll(".homev2-gh-stars");
    const write = (v) => els.forEach((el) => (el.textContent = v));
    try {
      const cached = sessionStorage.getItem("cap-gh-stars");
      if (cached) return write(cached);
      const res = await fetch("https://api.github.com/repos/tiagozip/cap", {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) return;
      const n = (await res.json()).stargazers_count;
      if (typeof n !== "number") return;
      const formatted = n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
      write(formatted);
      sessionStorage.setItem("cap-gh-stars", formatted);
    } catch {}
  })();

  track("hero_view");
});

onBeforeUnmount(() => {
  document.documentElement.classList.remove("home-v2-active");
  while (cleanups.length) {
    try {
      cleanups.pop()();
    } catch {}
  }
});
</script>

<template>
  <div id="homev2" @click="trackCta">
    <Transition name="widget-banner">
      <aside v-if="fromWidget" class="widget-banner" role="region" :aria-label="t.bannerRegionLabel">
        <div class="wrap widget-banner-wrap">
          <span class="widget-banner-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12.5l4.2 4.2L19 7" />
            </svg>
          </span>
          <p class="widget-banner-text">
            <strong
              >{{ t.bannerVerified }}<template v-if="fromWidgetHost">{{ t.bannerHostPrefix }}{{ fromWidgetHost }}</template
              >{{ t.bannerVerifiedEnd }}</strong
            >
            <span class="widget-banner-sub">{{ t.bannerSub }}</span>
          </p>
          <button class="widget-banner-close" type="button" :aria-label="t.bannerDismiss" @click="dismissWidgetBanner">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </aside>
    </Transition>

    <header class="top">
      <div class="wrap">
        <div class="frame top-inner">
          <div class="top-left">
            <a class="brand" :href="`${lp}/`" :aria-label="t.navBrandLabel">
              <img alt="" src="/logo.png" width="22" height="22" />
              <span>Cap</span>
            </a>
            <nav class="top-links">
              <a class="nav-link" :href="`${lp}/guide/`" data-cta="docs" data-cta-location="nav">{{ t.navDocs }}</a>
            </nav>
          </div>
          <VPNavBarSearch class="homev2-search" />
          <div class="top-right">
            <VPNavBarTranslations class="homev2-translations" />
            <a class="gh-link nav-link" href="https://github.com/tiagozip/cap" data-cta="github" data-cta-location="nav">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path :d="ghPath" /></svg>
              <span class="sr-only">GitHub, </span>
              <span><span class="homev2-gh-stars">{{ starsFallback }}</span><span class="gh-stars-label">{{ ` ${t.navGithubStars}` }}</span></span>
            </a>
          </div>
        </div>
      </div>
    </header>

    <main>
      <section class="band hero">
        <div class="wrap">
          <div class="frame">
            <HomeDemo :t="t">
              <div class="hero-copy">
                <h1>
                  <span v-for="(line, n) in heroLines" :key="n"
                    ><template v-for="{ w, i } in line" :key="i"><span class="w" :style="`--i: ${i}`">{{ w }}</span>{{ " " }}</template></span
                  >
                </h1>
                <p class="lead"><span>{{ t.heroLead }}</span> <span>{{ t.heroLeadEnd }}</span></p>
                <div class="actions">
                  <div ref="aiMenu" class="ai-menu" @keydown.esc="aiOpen && closeAi()" @focusout="$event.relatedTarget && onAiOutside({ target: $event.relatedTarget })">
                    <button type="button" class="btn btn-ghost prompt-btn" :class="{ 'is-copied': promptCopied, 'is-hopping': hopping }" :aria-expanded="aiOpen" aria-controls="ai-menu" @click="toggleAi">
                      <span class="pb-stack" aria-hidden="true">
                        <span v-for="(a, n) in agents" :key="a.name" class="pb-agent" :style="{ '--n': n, '--fg': a.fg }"
                          ><span class="pb-disc"><svg viewBox="0 0 24 24"><path :d="a.d" /></svg></span
                        ></span>
                      </span>
                      <span class="prompt-label">
                        <span class="pl-idle">{{ t.heroAi }}</span>
                        <span class="pl-done">{{ t.heroCtaCopied }}</span>
                      </span>
                      <svg class="pb-icon ai-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>
                      <span class="sr-only" role="status">{{ promptCopied ? t.heroCtaCopied : "" }}</span>
                    </button>
                    <Transition name="ai">
                      <ul v-if="aiOpen" id="ai-menu" class="ai-panel">
                        <li>
                          <button type="button" class="ai-item" @click="copyPrompt">
                            <svg class="ai-line" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" /></svg>
                            {{ t.heroAiCopy }}
                          </button>
                        </li>
                        <li v-for="a in aiLinks" :key="a.name">
                          <a class="ai-item" :href="a.href" target="_blank" rel="noopener" :data-cta="a.cta" data-cta-location="hero" @click="aiOpen = false">
                            <svg viewBox="0 0 24 24" :style="{ color: a.icon.fg }" aria-hidden="true"><path :d="a.icon.d" /></svg>
                            {{ t.heroAiOpen.replace("{name}", a.name) }}
                          </a>
                        </li>
                        <li>
                          <a class="ai-item" href="/llms.txt" target="_blank" data-cta="llms_txt" data-cta-location="hero" @click="aiOpen = false">
                            <svg class="ai-line" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3.5H7.5A2.5 2.5 0 0 0 5 6v12a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18V8.5Zm0 0v5h5M9 13h6M9 16.5h4" /></svg>
                            {{ t.heroAiLlms }}
                          </a>
                        </li>
                      </ul>
                    </Transition>
                  </div>
                  <a class="btn btn-primary" :href="`${lp}/guide/`" data-cta="start" data-cta-location="hero" aria-keyshortcuts="s">{{ t.heroCtaStart }}<kbd class="key" aria-hidden="true">S</kbd></a>
                </div>
              </div>
            </HomeDemo>
          </div>
        </div>
      </section>

      <section class="band trust">
        <div class="wrap">
          <div class="frame trust-inner">
            <p>{{ trustParts[0] }}<HomeOdometer :lang="numLang" />{{ trustParts[1] }}</p>
            <div class="logos">
              <span><img src="/logos/bunny-duo.svg" alt="bunny.net" width="112" height="43" loading="lazy" /></span>
              <span><img src="/logos/adguard-duo.svg" alt="AdGuard" width="104" height="24" loading="lazy" /></span>
              <span><img src="/logos/noyb-duo.svg" alt="noyb" width="48" height="48" loading="lazy" /></span>
            </div>
          </div>
        </div>
      </section>

      <section id="dashboard" class="band">
        <div class="wrap">
          <div class="frame section">
            <div class="head">
              <h2>{{ t.dashTitle }}</h2>
              <div class="head-side">
                <p>{{ t.dashBody }}</p>
              </div>
            </div>
            <DashboardDemo class="shot" theme="dark" :title="t.dashAlt" :activating="t.dashActivating" />
            <dl class="facts">
              <div v-for="[title, body] in t.dashFacts" :key="title">
                <dt>{{ title }}</dt>
                <dd>{{ body }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <HomeAgents :t="t" :lp="lp" />

      <section id="protect" class="band">
        <div class="wrap">
          <div class="frame section">
            <div class="feats">
              <article v-for="(f, n) in feats" :id="f.id" :key="f.id" class="feat" :class="{ flip: n % 2 }">
                <div class="feat-copy">
                  <h3>{{ f.title }}</h3>
                  <ul class="feat-facts">
                    <li v-for="(fact, k) in f.facts" :key="k">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in f.icons[k]" :key="d" :d="d" /></svg>
                      <h4>{{ Array.isArray(fact) ? fact[0] : fact }}</h4>
                      <p v-if="Array.isArray(fact)">{{ fact[1] }}</p>
                    </li>
                  </ul>
                  <a class="btn btn-ghost feat-more" :href="f.href" :data-cta="f.id" data-cta-location="home">{{ t.learnMore }}</a>
                </div>
                <div class="feat-pic">
                  <HomeGate v-if="f.id === 'gate'" :t="t" />
                  <HomeAccounts v-else-if="f.id === 'accounts'" :t="t" />
                  <HomeBots v-else :t="t" />
                </div>
              </article>
            </div>
          </div>
        </div>
      </section>

      <section id="toolbox" class="band">
        <div class="wrap">
          <div class="frame section">
            <div class="head">
              <h2>{{ t.gridTitle }}</h2>
              <div class="head-side">
                <p>{{ t.gridBody }}</p>
              </div>
            </div>

            <HomeToolbox :t="t" :lp="lp" />
          </div>
        </div>
      </section>

      <section class="band notched tab-right">
        <div class="wrap">
          <div class="frame section quote-wrap">
            <figure class="quote">
              <blockquote>
                <p>{{ quoteText }}</p>
              </blockquote>
              <figcaption>
                <img src="/logos/adguard-duo.svg" alt="AdGuard" width="104" height="24" loading="lazy" />
                <span>{{ t.quoteRole }}</span>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section id="faq" class="band">
        <div class="wrap">
          <div class="frame section faq-wrap">
            <div class="faq-head">
              <h2>{{ t.faqTitle }}</h2>
              <a class="text-link" :href="`${lp}/guide/`">{{ t.faqMore }}</a>
            </div>
            <div class="faq">
              <details v-for="item in faq" :key="item.q">
                <summary>
                  <span>{{ item.q }}</span>
                  <svg class="faq-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg>
                </summary>
                <div v-if="item.html" class="faq-a" v-html="item.html"></div>
                <div v-else class="faq-a">{{ item.a }}</div>
              </details>
            </div>
          </div>
        </div>
      </section>

      <section class="band notched start-band">
        <div class="wrap">
          <div class="frame start">
            <div class="start-copy">
              <h2>{{ t.startTitle }}</h2>
              <div class="actions">
                <a class="btn btn-primary" :href="`${lp}/guide/`" data-cta="docs" data-cta-location="cta_block">{{ t.startCta }}</a>
                <a class="btn btn-ghost" href="https://github.com/tiagozip/cap" data-cta="github" data-cta-location="cta_block">{{ t.startGithub }}</a>
              </div>
            </div>
            <ol class="start-steps">
              <li v-for="([title, detail], n) in t.startSteps" :key="title">
                <span class="start-n">{{ n + 1 }}</span>
                <div>
                  <h3>{{ title }}</h3>
                  <p>{{ detail }}</p>
                </div>
              </li>
            </ol>
          </div>
        </div>
      </section>
    </main>

    <footer class="band foot">
      <div class="wrap">
        <div class="frame foot-inner">
          <div class="foot-brand">
            <a class="brand" :href="`${lp}/`" :aria-label="t.navBrandLabel">
              <img alt="" src="/logo.png" width="22" height="22" />
              <span>Cap</span>
            </a>
            <p>{{ t.ftTagline1.trim() }}<br />{{ t.ftTagline2.trim() }}</p>
          </div>
          <nav class="foot-cols">
            <div>
              <h3>{{ t.ftProductLabel }}</h3>
              <a :href="`${lp}/guide/`" data-cta="docs" data-cta-location="footer">{{ t.ftQuickstart }}</a>
              <a :href="`${lp}/guide/capd/`">capd</a>
              <a :href="`${lp}/guide/widget.html`">{{ t.ftWidget }}</a>
              <a :href="`${lp}/guide/demo.html`" data-cta="demo" data-cta-location="footer">{{ t.ftDemo }}</a>
            </div>
            <div>
              <h3>{{ t.ftCompareLabel }}</h3>
              <a :href="`${lp}/guide/alternatives/recaptcha.html`">{{ t.ftVsRecaptcha }}</a>
              <a :href="`${lp}/guide/alternatives/hcaptcha.html`">{{ t.ftVsHcaptcha }}</a>
              <a :href="`${lp}/guide/alternatives/turnstile.html`">{{ t.ftVsTurnstile }}</a>
              <a :href="`${lp}/guide/alternatives.html`">{{ t.ftAllComparisons }}</a>
            </div>
            <div>
              <h3>{{ t.ftLearnLabel }}</h3>
              <a :href="`${lp}/guide/workings.html`">{{ t.ftHowItWorks }}</a>
              <a :href="`${lp}/guide/effectiveness.html`">{{ t.ftEffectiveness }}</a>
              <a :href="`${lp}/guide/compliance.html`">{{ t.ftCompliance }}</a>
              <a :href="`${lp}/guide/community.html`">{{ t.ftCommunity }}</a>
            </div>
          </nav>
        </div>
      </div>
      <div class="wrap foot-mark-wrap">
        <div class="frame foot-mark">
          <img :src="festive ? '/assets/wordmark-lights.webp' : '/assets/wordmark-plain.webp'" alt="" width="1680" height="560" loading="lazy" />
        </div>
      </div>
    </footer>
  </div>
</template>

<style>
@font-face {
  font-family: "Recife Text";
  src: url("/assets/fonts/recife-text-light.woff2") format("woff2");
  font-weight: 300;
  font-display: swap;
}
@font-face {
  font-family: "Departure Mono";
  src: url("/assets/fonts/departure-mono.woff2") format("woff2");
  font-display: block;
}
html.home-v2-active {
  --ground: #11111b;
  --panel: #181825;
  --raised: #1e1e2e;
  --edge: #ffffff10;
  --edge-strong: #ffffff1f;
  --edge-solid: #202029;
  --text: #cdd6f4;
  --text-secondary: #b0b7d2;
  --text-faint: #7f849c;
  --accent: #89b4fa;
  --accent-ink: #11111b;
  --danger: #f38ba8;
  --success: #a6e3a1;
  --caution: #f9e2af;
  --font-serif: "Recife Text", "Iowan Old Style", Georgia, serif;
  --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-code: "OpenMono", ui-monospace, "SF Mono", Menlo, monospace;
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --radius: 10px;
  --frame-pad: 48px;
  --wrap-pad: 24px;
  --tick: #585b70;

  background: var(--ground);
  color: var(--text);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  scrollbar-color: #ffffff24 var(--ground);
  scrollbar-gutter: stable;
}
html.home-v2-active body {
  background: var(--ground);
  color: var(--text);
}
html.home-v2-active .VPNav,
html.home-v2-active .VPLocalNav,
html.home-v2-active .VPSidebar,
html.home-v2-active .VPDocFooter,
html.home-v2-active .VPFooter {
  display: none !important;
}
html.home-v2-active .VPContent,
html.home-v2-active .VPContent.is-home,
html.home-v2-active main.main {
  padding: 0 !important;
  margin: 0 !important;
}
#homev2 {
  background: var(--ground);
  color: var(--text);
  font-family: var(--font-sans);
  font-weight: 400;
  font-size: 1rem;
  font-feature-settings: "ss03";
  line-height: 1.5;
  overflow-x: clip;
}
#homev2 *,
#homev2 *::before,
#homev2 *::after {
  box-sizing: border-box;
}
#homev2 :is(h1, h2, h3, p, figure, blockquote, dl, dd, ul, pre) {
  margin: 0;
  padding: 0;
}
#homev2 :is(h1, h2, h3) {
  font-family: var(--font-serif);
  font-weight: 300;
}
#homev2 h3 {
  font-family: var(--font-sans);
  font-weight: 500;
  letter-spacing: -0.01em;
}
#homev2 :is(h1, h2, h3) {
  color: var(--text);
  border: 0;
  text-wrap: balance;
}
#homev2 p {
  text-wrap: pretty;
}
#homev2 a {
  color: inherit;
  text-decoration: none;
}
#homev2 li {
  margin: 0;
}
#homev2 :focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 6px;
}
#homev2 code {
  font-family: var(--font-code);
  background: none;
  padding: 0;
  color: inherit;
  font-size: inherit;
}
#homev2 pre code {
  white-space: inherit !important;
}
#homev2 .sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
#homev2 .wrap {
  width: 100%;
  max-width: 1168px;
  margin-inline: auto;
  margin-left: max(0px, round(down, (100% - 1168px) / 2, 1px));
  padding-inline: var(--wrap-pad);
}
#homev2 .frame {
  padding-inline: var(--frame-pad);
  box-shadow:
    inset 1px 0 var(--edge),
    inset -1px 0 var(--edge);
}
#homev2 .band + .band,
#homev2 main + .foot {
  border-top: 1px solid var(--edge);
}
#homev2 .top {
  box-shadow: inset 0 -1px var(--edge);
}
#homev2 .band + .band > .wrap,
#homev2 main + .foot > .wrap:first-child,
#homev2 .top > .wrap {
  position: relative;
}
#homev2 .band + .band > .wrap::before,
#homev2 .band + .band > .wrap::after,
#homev2 main + .foot > .wrap:first-child::before,
#homev2 main + .foot > .wrap:first-child::after,
#homev2 .top > .wrap::before,
#homev2 .top > .wrap::after {
  content: "";
  position: absolute;
  top: -7px;
  z-index: 2;
  width: 13px;
  height: 13px;
  background: var(--edge-solid);
  mask: var(--spark) center / 100% 100% no-repeat;
  pointer-events: none;
}
#homev2 .top > .wrap::before,
#homev2 .top > .wrap::after {
  top: auto;
  bottom: -6px;
}
#homev2 .band + .band > .wrap::before,
#homev2 main + .foot > .wrap:first-child::before,
#homev2 .top > .wrap::before {
  left: calc(var(--wrap-pad) - 6px);
}
#homev2 .band + .band > .wrap::after,
#homev2 main + .foot > .wrap:first-child::after,
#homev2 .top > .wrap::after {
  right: calc(var(--wrap-pad) - 6px);
}
#homev2 .section {
  padding-block: 96px;
}
#homev2 .band.notched {
  --tab-h: 36px;
  --tab-w: 200px;
  --slope: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='37'%3E%3Cpath d='M0 0H2C5.6 0 8.2 1.4 10.6 3.8L36.2 32.2C38.6 34.6 41 36 44 36V37H0Z'/%3E%3C/svg%3E");
  --notch-mask:
    linear-gradient(#000 0 0) left top / calc(var(--tab-w) - 1px) calc(var(--tab-h) + 1px) no-repeat,
    var(--slope) calc(var(--tab-w) - 1px) top / 44px calc(var(--tab-h) + 1px) no-repeat,
    linear-gradient(#000 0 0) left calc(var(--tab-h) + 1px) / 100% calc(100% - var(--tab-h) - 1px) no-repeat;
  --notch-line: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='244' height='37'%3E%3Cpath d='M1 0.5H202C205.6 0.5 208.2 1.9 210.6 4.3L236.2 32.7C238.6 35.1 241 36.5 244 36.5' fill='none' stroke='%23202029'/%3E%3C/svg%3E") left top / 244px 37px no-repeat;
  position: relative;
  z-index: 1;
  margin-top: calc(-1 * var(--tab-h));
  padding-top: var(--tab-h);
  border-top: 0 !important;
}
#homev2 .band.notched.tab-right {
  --slope: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='37'%3E%3Cpath d='M44 0H42C38.4 0 35.8 1.4 33.4 3.8L7.8 32.2C5.4 34.6 3 36 0 36V37H44Z'/%3E%3C/svg%3E");
  --notch-mask:
    linear-gradient(#000 0 0) right top / calc(var(--tab-w) - 1px) calc(var(--tab-h) + 1px) no-repeat,
    var(--slope) right calc(var(--tab-w) - 1px) top / 44px calc(var(--tab-h) + 1px) no-repeat,
    linear-gradient(#000 0 0) left calc(var(--tab-h) + 1px) / 100% calc(100% - var(--tab-h) - 1px) no-repeat;
  --notch-line: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='244' height='37'%3E%3Cpath d='M243 0.5H42C38.4 0.5 35.8 1.9 33.4 4.3L7.8 32.7C5.4 35.1 3 36.5 0 36.5' fill='none' stroke='%23202029'/%3E%3C/svg%3E") right top / 244px 37px no-repeat;
}
#homev2 .band.notched::before {
  --side: calc(max(0px, round(down, (100% - 1168px) / 2, 1px)) + var(--wrap-pad));
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: calc(var(--tab-h) + 1px);
  background:
    linear-gradient(var(--edge) 0 0) left top / var(--side) 1px no-repeat,
    linear-gradient(var(--edge) 0 0) right bottom / calc(100% - var(--side)) 1px no-repeat;
  pointer-events: none;
}
#homev2 .band.notched.tab-right::before {
  background:
    linear-gradient(var(--edge) 0 0) right top / var(--side) 1px no-repeat,
    linear-gradient(var(--edge) 0 0) left bottom / calc(100% - var(--side)) 1px no-repeat;
}
#homev2 .band.notched > .wrap::before,
#homev2 .band.notched > .wrap::after {
  top: -6px;
}
#homev2 .band.notched:not(.tab-right) > .wrap::before,
#homev2 .band.notched.tab-right > .wrap::after {
  top: calc(-6px - var(--tab-h));
}
#homev2 .notched .frame {
  position: relative;
  isolation: isolate;
}
#homev2 .notched {
  --edge: var(--edge-solid);
}
#homev2 .notched .frame::before,
#homev2 .notched .frame::after {
  content: "";
  position: absolute;
  pointer-events: none;
}
#homev2 .notched .frame::before {
  z-index: -1;
  top: calc(-1 * var(--tab-h));
  left: 0;
  right: 0;
  height: calc(var(--tab-h) + 1px);
  background: var(--notch-line);
}
#homev2 .notched .frame::after {
  z-index: -2;
  inset: calc(-1 * var(--tab-h)) 1px 0;
  mask: var(--notch-mask);
  background:
    repeating-linear-gradient(135deg, #0000 0 30px, #ffffff05 30px 60px),
    var(--panel);
}
#homev2 #agents .frame::after {
  background:
    linear-gradient(#11111b00 120px, var(--ground) 480px),
    repeating-linear-gradient(135deg, #0000 0 30px, #ffffff05 30px 60px),
    var(--panel);
}
#homev2 .key {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  margin-right: -4px;
  padding: 0 4px 1px;
  border-radius: 4px;
  font: 500 0.75rem/1 var(--font-code);
  background: #11111b0d;
  box-shadow:
    inset 0 0 0 1px #11111b1f,
    inset 0 -1px 0 #11111b1f;
  color: #11111b99;
  transition: translate 120ms ease-out, box-shadow 120ms ease-out;
}
#homev2 .btn:active .key {
  translate: 0 1px;
  box-shadow: inset 0 0 0 1px #11111b1f;
}
@media (hover: none) {
  #homev2 .key {
    display: none;
  }
}
#homev2 .foot-mark-wrap {
  overflow: hidden;
}
#homev2 .foot-mark {
  aspect-ratio: 1680 / 430;
  overflow: hidden;
  padding: 24px 0 0;
  border-top: 1px solid var(--edge);
}
#homev2 .foot-mark img {
  display: block;
  width: 100%;
  height: auto;
}
#homev2 .btn {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 40px;
  padding-inline: 16px;
  border: 0;
  border-radius: var(--radius);
  background: none;
  font: 400 1rem/1 var(--font-sans);
  white-space: nowrap;
  cursor: pointer;
  transition: scale 160ms var(--ease-out);
}
#homev2 .btn::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--btn-fill);
  box-shadow: var(--btn-shadow);
  transition:
    filter 200ms var(--ease-out),
    box-shadow 200ms var(--ease-out);
}
#homev2 .btn:active {
  scale: 0.97;
}
#homev2 .btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
#homev2 .btn-primary {
  color: #fff;
  text-shadow: 0 1px 1px #0a2a6b73;
  --btn-fill: linear-gradient(#6ea3fb, #4880f3 20%, #2f68ea 44%, #2355d8 78%, #2c60e4);
  --btn-shadow:
    inset 0 0 0 1px #1746bd,
    inset 0 2px 0 #ffffff3d,
    0 1px 1px #00000059;
}
#homev2 .btn-primary .key {
  color: #fff;
  text-shadow: none;
  background: #ffffff26;
  box-shadow: inset 0 0 0 1px #ffffff40;
}
#homev2 .btn-ghost {
  color: var(--text);
  --btn-fill: #ffffff0a;
  --btn-shadow: inset 0 0 0 1px var(--edge-strong);
}
@media (hover: hover) {
  #homev2 .btn-primary:hover::before {
    filter: brightness(1.06);
  }
  #homev2 .btn-ghost:hover::before {
    filter: brightness(1.6);
  }
}
@media (prefers-reduced-motion: reduce) {
  #homev2 .btn,
  #homev2 .btn::before {
    transition: none;
  }
}
@property --pb-spread {
  syntax: "<length>";
  inherits: true;
  initial-value: 0px;
}
#homev2 .prompt-btn {
  --pb-step: 15px;
  padding-inline: 12px 14px;
  gap: 10px;
  transition:
    scale 160ms var(--ease-out),
    --pb-spread 320ms var(--ease-out);
}
#homev2 .prompt-btn::before {
  background: linear-gradient(var(--btn-fill), var(--btn-fill)), var(--ground);
  box-shadow: inset 0 0 0 1px var(--edge-strong) !important;
}
#homev2 .prompt-btn .pb-stack {
  display: flex;
}
#homev2 .prompt-btn .pb-agent {
  position: relative;
  z-index: calc(3 - var(--n));
  margin-left: calc(var(--pb-step) - 16px);
  translate: calc(var(--n) * var(--pb-spread)) 0;
  padding-block: 8px;
  margin-block: -8px;
  mask: radial-gradient(circle at calc(50% - var(--pb-step) - var(--pb-spread)) 50%, transparent 10.5px, #000 11px);
}
#homev2 .prompt-btn .pb-agent:first-child {
  margin-left: 0;
  mask: none;
}
#homev2 .prompt-btn .pb-disc {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  color: var(--fg);
}
#homev2 .prompt-btn .pb-disc svg {
  width: 15px;
  height: 15px;
  fill: currentColor;
}
#homev2 .prompt-label {
  display: grid;
  justify-items: start;
}
#homev2 .prompt-label > span {
  grid-area: 1 / 1;
  transition:
    opacity 200ms var(--ease-out),
    scale 200ms var(--ease-out),
    filter 200ms var(--ease-out);
}
#homev2 .prompt-label .pl-done,
#homev2 .prompt-btn.is-copied .pl-idle {
  opacity: 0;
  scale: 0.9;
  filter: blur(4px);
}
#homev2 .prompt-btn.is-copied .pl-done {
  opacity: 1;
  scale: 1;
  filter: blur(0);
}
#homev2 .pb-icon {
  margin-left: -2px;
  color: var(--text-secondary);
  transition: color 160ms var(--ease-out);
}
#homev2 .ai-menu {
  position: relative;
  z-index: 5;
  display: flex;
}
#homev2 .ai-chevron {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.07;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .ai-panel {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  width: max-content;
  min-width: 100%;
  margin: 0;
  padding: 5px;
  list-style: none;
  border-radius: 13px;
  background: var(--ground);
  box-shadow:
    inset 0 0 0 1px var(--edge-strong),
    0 4px 8px -4px #0006,
    0 16px 32px -12px #0009;
  transform-origin: 24px 0;
}
#homev2 .ai-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 40px;
  padding: 0 14px 0 10px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: 0.9375rem;
  text-align: start;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
#homev2 .ai-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
#homev2 .ai-item svg {
  flex: none;
  width: 16px;
  height: 16px;
  fill: currentColor;
}
#homev2 .ai-item .ai-line {
  color: var(--text-secondary);
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
@media (hover: hover) {
  #homev2 .ai-item:hover {
    background: #ffffff0f;
  }
}
@media (prefers-reduced-motion: no-preference) {
  #homev2 .ai-enter-active,
  #homev2 .ai-leave-active {
    transition:
      opacity 140ms var(--ease-out),
      scale 140ms var(--ease-out);
  }
  #homev2 .ai-enter-from {
    opacity: 0;
    scale: 0.96;
  }
  #homev2 .ai-leave-to {
    opacity: 0;
    scale: 0.985;
  }
}
#homev2 .prompt-btn.is-hopping .pb-disc {
  animation: agent-hop 520ms var(--ease-out) calc(var(--n) * 70ms);
}
@keyframes agent-hop {
  35% {
    translate: 0 -4px;
  }
  70% {
    translate: 0 1px;
  }
}
@media (hover: hover) {
  #homev2 .prompt-btn:hover {
    --btn-fill: #ffffff10;
  }
  #homev2 .prompt-btn:hover::before {
    filter: none;
  }
  #homev2 .prompt-btn:hover {
    --pb-spread: 1.5px;
  }
  #homev2 .prompt-btn:hover .pb-icon {
    color: var(--text);
  }
}
@media (prefers-reduced-motion: reduce) {
  #homev2 .prompt-btn .pb-agent,
  #homev2 .prompt-btn .pb-disc,
  #homev2 .prompt-label > span {
    transition: none;
    animation: none;
  }
}
#homev2 .actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
#homev2 .text-link {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  color: var(--text);
  text-decoration: underline;
  text-decoration-color: #cdd6f466;
  text-underline-offset: 4px;
  text-decoration-thickness: 1px;
  text-decoration-skip-ink: auto;
  transition: text-decoration-color 140ms;
}
#homev2 .text-link.small {
  font-size: 0.9375rem;
  min-height: 28px;
}
@media (hover: hover) {
  #homev2 .text-link:hover {
    text-decoration-color: currentColor;
  }
}
#homev2 .top {
  position: relative;
  z-index: 50;
}
#homev2 .top-inner {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 24px;
  height: 68px;
}
#homev2 .top-left,
#homev2 .top-right {
  display: flex;
  align-items: center;
}
#homev2 .top-left {
  gap: 20px;
}
#homev2 .top-right {
  justify-self: end;
  gap: 16px;
}
#homev2 .top-links {
  display: flex;
  align-items: center;
  font-size: 0.9375rem;
}
#homev2 .top-links .nav-link {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding-inline: 7px;
  border-radius: 8px;
  white-space: nowrap;
  transition:
    color 120ms,
    background-color 120ms;
}
@media (hover: hover) {
  #homev2 .top-links .nav-link:hover {
    background: #ffffff0a;
  }
}
@media (max-width: 1000px) {
  #homev2 .top-links {
    display: none;
  }
}
@media (max-width: 600px) {
  #homev2 .gh-link {
    display: none;
  }
}
#homev2 .brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-weight: 400;
  font-size: 1.125rem;
}
#homev2 .nav-link {
  color: var(--text-secondary);
  transition: color 120ms;
}
@media (hover: hover) {
  #homev2 .nav-link:hover {
    color: var(--text);
  }
}
#homev2 .gh-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.9375rem;
  white-space: nowrap;
}
#homev2 .homev2-search {
  display: inline-flex;
  align-items: center;
  flex-grow: 0;
  padding-left: 0 !important;
}
@media (max-width: 767px) {
  #homev2 .top-inner {
    grid-template-columns: minmax(0, 1fr) auto auto;
    column-gap: 8px;
  }
  #homev2 .homev2-search .DocSearch-Button {
    width: 38px;
    padding: 0;
    justify-content: center;
  }
}
#homev2 .homev2-translations {
  display: flex !important;
  align-items: center;
}
#homev2 .homev2-translations .button {
  display: flex;
  align-items: center;
  height: auto;
  padding: 0;
  color: var(--text-secondary);
}
#homev2 .homev2-translations .menu {
  top: calc(100% - 2px);
  padding-top: 10px;
  z-index: 60;
}
#homev2 .hero .frame {
  overflow: clip;
}
#homev2 .top,
#homev2 .hero {
  -webkit-user-select: none;
  user-select: none;
}
#homev2 .hero-copy {
  max-width: 880px;
  margin-inline: auto;
  text-align: center;
  display: grid;
  justify-items: center;
}
#homev2 h1 {
  font-size: clamp(1.875rem, 1.3rem + 1.6vw, 2.75rem);
  line-height: 1.1;
  letter-spacing: -0.03em;
}
#homev2 h1 > span {
  display: block;
  width: fit-content;
  margin-inline: auto;
}
#homev2 .lead {
  -webkit-user-select: text;
  user-select: text;
  margin-top: 18px;
  max-width: 38em;
  font-size: clamp(1.0625rem, 1rem + 0.3vw, 1.1875rem);
  color: #a6adc8;
  text-wrap: balance;
}
@media (min-width: 768px) {
  #homev2 .lead > span {
    display: block;
  }
}
#homev2 .hero-copy .actions {
  justify-content: center;
  margin-top: 28px;
}
#homev2 h1 .w {
  display: inline-block;
  transform-origin: 0 100%;
}
@media (prefers-reduced-motion: no-preference) {
  #homev2 .hero .w {
    animation: hero-word 1100ms var(--ease-out) calc(80ms + var(--i) * 42ms) both;
  }
  #homev2 .hero .lead {
    animation: hero-rise 1000ms var(--ease-out) 520ms both;
  }
  #homev2 .hero .actions > * {
    animation: hero-rise 900ms var(--ease-out) 640ms both;
  }
  #homev2 .hero .actions > * + * {
    animation-delay: 710ms;
  }
  #homev2 .hero .pb-agent {
    animation: agent-land 700ms var(--ease-out) calc(860ms + (2 - var(--n)) * 110ms) both;
  }
}
@media (prefers-reduced-motion: reduce) {
  #homev2 .hero .lead,
  #homev2 .hero .actions {
    animation: hero-fade 500ms ease both;
  }
}
@keyframes hero-word {
  from {
    opacity: 0;
    transform: translateY(0.45em) rotate(2deg);
    filter: blur(10px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}
@keyframes hero-rise {
  from {
    opacity: 0;
    transform: translateY(14px);
    filter: blur(6px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}
@keyframes agent-land {
  from {
    opacity: 0;
    transform: translateX(-10px) scale(0.6);
    filter: blur(4px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}
@keyframes hero-fade {
  from {
    opacity: 0;
  }
}
#homev2 .trust-inner {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  padding-right: 0;
}
#homev2 .trust p {
  align-self: center;
  max-width: 25em;
  padding-block: 36px;
  padding-right: 32px;
  text-wrap: balance;
  word-break: keep-all;
  font-size: 0.9375rem;
  color: var(--text-secondary);
}
#homev2 .logos {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
#homev2 .logos > span {
  display: grid;
  place-items: center;
  min-height: 112px;
  padding: 24px 20px;
  box-shadow: inset 1px 0 var(--edge);
}
#homev2 .logos img,
#homev2 .quote figcaption img {
  height: 24px;
  width: auto;
  max-width: 100%;
}
#homev2 .logos img[alt="bunny.net"] {
  height: 28px;
}
#homev2 .logos img[alt="noyb"] {
  height: 48px;
}
#homev2 .head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 24px 64px;
  align-items: start;
}
#homev2 .head h2,
#homev2 .faq-head h2 {
  font-size: clamp(1.75rem, 1.2rem + 1.4vw, 2.375rem);
  line-height: 1.1;
  letter-spacing: -0.03em;
  white-space: pre-line;
}
#homev2 .head-side {
  display: grid;
  gap: 12px;
  justify-items: start;
  padding-top: 6px;
}
#homev2 .head-side p {
  font-size: 1.0625rem;
  color: var(--text-secondary);
}
#homev2 .shot {
  margin-top: 56px;
}
#homev2 .feats {
  display: grid;
  gap: 112px;
}
#homev2 .feat {
  display: grid;
  grid-template-columns: minmax(0, 9fr) minmax(0, 11fr);
  align-items: center;
  gap: 72px;
  scroll-margin-top: 96px;
}
#homev2 .feat.flip {
  grid-template-columns: minmax(0, 11fr) minmax(0, 9fr);
}
#homev2 .feat.flip .feat-copy {
  order: 2;
}
#homev2 .feat-copy {
  display: grid;
  justify-items: start;
}
#homev2 .feat-copy h3 {
  display: grid;
  font-size: clamp(1.375rem, 1.1rem + 0.8vw, 1.75rem);
  line-height: 1.2;
  letter-spacing: -0.02em;
  text-wrap: pretty;
}
#homev2 .feat-facts {
  display: grid;
  width: 100%;
  gap: 28px;
  margin: 40px 0 0;
  padding: 0;
  list-style: none;
}
#homev2 .feat-facts li {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: baseline;
  column-gap: 12px;
  row-gap: 2px;
}
#homev2 .feat-facts svg {
  grid-row: span 2;
  align-self: start;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .feat-facts:not(:has(p)) {
  gap: 18px;
}
#homev2 .feat-facts li:not(:has(p)) svg {
  grid-row: auto;
}
#homev2 .feat-more {
  margin-top: 36px;
}
#homev2 .feat-facts h4 {
  color: var(--text);
  font-size: 1rem;
  font-weight: 500;
  line-height: 1.35;
}
#homev2 .feat-facts p {
  color: var(--text-secondary);
  font-size: 0.9375rem;
  line-height: 1.45;
}
#homev2 .feat.will-in :is(.feat-copy h3, .feat-facts li, .feat-more, .feat-pic) {
  opacity: 0;
  translate: 0 20px;
}
#homev2 .feat.is-in :is(.feat-copy h3, .feat-facts li, .feat-more, .feat-pic) {
  opacity: 1;
  translate: 0 0;
  transition:
    opacity 700ms cubic-bezier(0.23, 1, 0.32, 1),
    translate 700ms cubic-bezier(0.23, 1, 0.32, 1);
}
#homev2 .feat.is-in .feat-facts li:nth-child(1) {
  transition-delay: 70ms;
}
#homev2 .feat.is-in .feat-facts li:nth-child(2) {
  transition-delay: 140ms;
}
#homev2 .feat.is-in .feat-facts li:nth-child(3) {
  transition-delay: 210ms;
}
#homev2 .feat.is-in .feat-facts li:nth-child(4) {
  transition-delay: 280ms;
}
#homev2 .feat.is-in .feat-more {
  transition-delay: 350ms;
}
#homev2 .feat.is-in .feat-pic {
  transition-delay: 120ms;
}
#homev2 .feat-pic {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  min-height: 460px;
  border-radius: 28px;
  background:
    repeating-linear-gradient(135deg, #0000 0 22px, #ffffff04 22px 44px),
    var(--panel);
  overflow: hidden;
}
#homev2 .feat-pic .gt {
  --w: 80%;
  --gap: 12px;
  margin-inline: 0;
  width: 100%;
  min-width: 0;
}
#homev2 .feat-pic .gt-edge {
  display: none;
}
#homev2 .feat-pic .gt-slide {
  height: 340px;
  scale: 1;
  opacity: 1;
}
#homev2 .feat-pic .gt-slide.pic {
  background: var(--g-bg);
}
#homev2 #gate {
  grid-template-columns: minmax(0, 7fr) minmax(0, 13fr);
}
#homev2 #gate .feat-pic {
  min-height: 0;
  padding-block: 12px;
}
@media (max-width: 900px) {
  #homev2 .feats {
    gap: 80px;
  }
  #homev2 .feat,
  #homev2 .feat.flip,
  #homev2 #gate {
    grid-template-columns: minmax(0, 1fr);
    gap: 36px;
  }
  #homev2 .feat.flip .feat-copy {
    order: 0;
  }
  #homev2 .feat-pic {
    min-height: 380px;
  }
}
#homev2 .facts {
  margin-top: 40px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px 32px;
}
#homev2 .facts > div {
  padding-left: 16px;
  box-shadow: inset 1px 0 var(--edge-strong);
}
#homev2 .facts dt {
  font-weight: 400;
  color: var(--text);
}
#homev2 .facts dd {
  margin-top: 4px;
  font-size: 0.9375rem;
  color: var(--text-secondary);
}
#homev2 .mcp {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
  gap: 56px;
  align-items: center;
}
#homev2 .mcp-copy {
  display: grid;
  gap: 20px;
  justify-items: start;
}
#homev2 .tb-c-mcp .mcp-copy h3 {
  font-size: clamp(1.375rem, 1.1rem + 0.8vw, 1.75rem);
  line-height: 1.1;
  letter-spacing: -0.03em;
}
#homev2 .tb-c-mcp .mcp-copy > p {
  font-size: 1.0625rem;
  color: var(--text-secondary);
  text-wrap: pretty;
}
#homev2 .quote-wrap {
  display: grid;
  justify-items: center;
}
#homev2 .quote {
  max-width: 700px;
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 24px;
}
#homev2 .quote blockquote {
  margin: 0;
  padding: 0;
  border: 0;
}
#homev2 .quote blockquote p {
  font-family: var(--font-serif);
  font-weight: 300;
  font-size: clamp(1.25rem, 1.1rem + 0.4vw, 1.5rem);
  line-height: 1.35;
  letter-spacing: -0.02em;
  color: var(--text);
}
#homev2 .quote figcaption {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 0.9375rem;
  color: var(--text-secondary);
}
#homev2 .quote figcaption img {
  height: 22px;
}
#homev2 .faq-wrap {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: 32px 64px;
  align-items: start;
}
#homev2 .faq-head {
  position: sticky;
  top: 32px;
  display: grid;
  gap: 12px;
  justify-items: start;
}
#homev2 .faq details {
  box-shadow: inset 0 -1px 0 var(--edge);
}
#homev2 .faq summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding-block: 20px;
  list-style: none;
  color: var(--text);
  cursor: pointer;
}
#homev2 .faq details:first-child summary {
  padding-top: 0;
}
#homev2 .faq summary::-webkit-details-marker {
  display: none;
}
#homev2 .faq-icon {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.5;
  stroke-linecap: round;
  transition:
    rotate 300ms cubic-bezier(0.16, 1, 0.3, 1),
    stroke 300ms cubic-bezier(0.16, 1, 0.3, 1);
}
#homev2 .faq details[open] .faq-icon {
  rotate: 45deg;
  stroke: var(--text);
}
@media (hover: hover) {
  #homev2 .faq summary:hover .faq-icon {
    stroke: var(--text);
  }
}
#homev2 .faq-a {
  max-width: 62ch;
  padding-bottom: 22px;
  color: var(--text-secondary);
}
@media (prefers-reduced-motion: no-preference) {
  #homev2 .faq {
    interpolate-size: allow-keywords;
  }
  #homev2 .faq details::details-content {
    height: 0;
    overflow: clip;
    opacity: 0;
    transition:
      height 280ms var(--ease-out),
      opacity 200ms ease-out,
      content-visibility 280ms allow-discrete;
  }
  #homev2 .faq details[open]::details-content {
    height: auto;
    opacity: 1;
  }
}
#homev2 .faq-a a {
  color: var(--text);
  text-decoration: underline;
  text-decoration-color: #cdd6f466;
  text-underline-offset: 3px;
}
#homev2 .start {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  padding-right: 0;
}
#homev2 .start-copy {
  display: grid;
  align-content: center;
  justify-items: start;
  gap: 14px;
  padding-block: 96px;
  padding-right: 48px;
}
#homev2 .start-copy h2 {
  font-size: clamp(1.75rem, 1.2rem + 1.4vw, 2.375rem);
  line-height: 1.1;
  letter-spacing: -0.03em;
  text-wrap: balance;
}
#homev2 .start-copy .actions {
  margin-top: 14px;
}
#homev2 .start-steps {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
  box-shadow: inset 1px 0 var(--edge);
}
#homev2 .start-steps li {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  align-items: center;
  gap: 16px;
  padding: 28px var(--frame-pad) 28px 32px;
}
#homev2 .start-steps li + li {
  box-shadow: inset 0 1px var(--edge);
}
#homev2 .start-n {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  font: 400 0.75rem/1 var(--font-code);
  color: var(--text-secondary);
  background: #ffffff0f;
}
#homev2 .start-steps h3 {
  font-family: var(--font-sans);
  font-size: 1rem;
  font-weight: 400;
  color: var(--text);
}
#homev2 .start-steps p {
  margin-top: 2px;
  font-size: 0.875rem;
  color: var(--text-faint);
}
#homev2 .foot-inner {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  padding-right: 0;
}
#homev2 .foot-brand {
  display: grid;
  gap: 14px;
  align-content: start;
  justify-items: start;
  padding-block: 56px;
}
#homev2 .foot-brand p {
  font-size: 0.9375rem;
  color: var(--text-faint);
}
#homev2 .foot-cols {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
#homev2 .foot-cols div {
  display: grid;
  gap: 10px;
  align-content: start;
  justify-items: start;
  padding: 56px 32px;
  box-shadow: inset 1px 0 var(--edge);
}
#homev2 .foot-cols h3 {
  margin-bottom: 4px;
  font-family: var(--font-sans);
  font-weight: 400;
  font-size: 0.9375rem;
  color: var(--text);
}
#homev2 .foot-cols a,
#homev2 .foot-cols a {
  font-size: 0.9375rem;
}
@media (hover: hover) {
  #homev2 .foot-cols a:hover {
    color: var(--text);
  }
}
.widget-banner {
  background: color-mix(in oklab, var(--accent) 11%, var(--ground));
  color: var(--text);
}
#homev2 .widget-banner-wrap {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-block: 11px;
}
.widget-banner-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  border-radius: 999px;
  background: color-mix(in oklab, var(--accent) 22%, transparent);
  color: var(--accent);
}
.widget-banner-text {
  flex: 1;
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.45;
  color: var(--text-secondary);
  min-width: 0;
}
.widget-banner-text strong {
  color: var(--text);
  font-weight: 400;
}
.widget-banner-sub {
  margin-left: 6px;
}
.widget-banner-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--text-faint);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 120ms,
    color 120ms;
}
@media (hover: hover) {
  .widget-banner-close:hover {
    background: #ffffff0f;
    color: var(--text);
  }
}
.widget-banner-leave-active {
  transition:
    opacity 180ms ease,
    filter 180ms ease;
}
.widget-banner-leave-to {
  opacity: 0;
  filter: blur(4px);
}
@media (max-width: 960px) {
  html.home-v2-active {
    --frame-pad: 28px;
  }
  #homev2 .trust-inner {
    grid-template-columns: minmax(0, 1fr);
    padding-inline: 0;
  }
  #homev2 .trust p {
    padding: 32px var(--frame-pad) 28px;
  }
  #homev2 .logos {
    box-shadow: inset 0 1px var(--edge);
  }
  #homev2 .logos > span {
    min-height: 88px;
    padding: 20px 12px;
  }
  #homev2 .logos > span:first-child {
    box-shadow: none;
  }
}
@media (max-width: 760px) {
  #homev2 .gh-stars-label {
    display: none;
  }
  #homev2 .head,
  #homev2 .faq-wrap,
  #homev2 .start,
  #homev2 .foot-inner {
    grid-template-columns: minmax(0, 1fr);
  }
  #homev2 .faq-head {
    position: static;
  }
  #homev2 .start,
  #homev2 .foot-inner {
    padding-right: var(--frame-pad);
  }
  #homev2 .start-copy {
    padding-block: 72px 40px;
    padding-right: 0;
  }
  #homev2 .start-steps,
  #homev2 .foot-cols div {
    box-shadow: inset 0 1px var(--edge);
  }
  #homev2 .start-steps li {
    padding-inline: 0;
  }
  #homev2 .foot-brand {
    padding-block: 48px 32px;
  }
  #homev2 .foot-cols div {
    padding: 32px 0;
  }
  #homev2 .facts {
    grid-template-columns: minmax(0, 1fr);
  }
  #homev2 .mcp {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
  }
  #homev2 .section {
    padding-block: 72px;
  }
  #homev2 .grid,
  #homev2 .shot {
    margin-top: 36px;
  }
}
@media (max-width: 600px) {
  html.home-v2-active {
    --frame-pad: 16px;
  }
  html.home-v2-active {
    --wrap-pad: 12px;
  }
  #homev2 .top nav {
    gap: 14px;
  }
  #homev2 .homev2-search .DocSearch-Button-Placeholder,
  #homev2 .homev2-search .DocSearch-Button-Keys {
    display: none;
  }
  #homev2 .homev2-search .DocSearch-Button {
    width: 36px;
    padding: 0;
    justify-content: center;
  }
  #homev2 .foot-cols {
    grid-template-columns: 1fr 1fr;
    column-gap: 16px;
    box-shadow: inset 0 1px var(--edge);
  }
  #homev2 .foot-cols div {
    box-shadow: none;
  }
  #homev2 .foot-cols div + div + div {
    padding-top: 0;
  }
  .widget-banner-sub {
    display: block;
    margin-left: 0;
    margin-top: 2px;
  }
}
@media (prefers-reduced-motion: reduce) {
  #homev2 * {
    transition-duration: 0s !important;
  }
}
</style>
