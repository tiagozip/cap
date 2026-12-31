import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import llmstxt from "vitepress-plugin-llms";
import { articleMarkdown } from "./theme/articleMarkdown.js";
import { searchOptions, splitSections } from "./theme/search.js";

const stringsUrl = new URL("./theme/components/homeV2.strings.js", import.meta.url).href;
const { homeV2Strings } = await import(stringsUrl);

const LOCALE_INFO = {
  root: { lang: "en-US", label: "English", hreflang: "en", prefix: "" },
  zh: { lang: "zh-CN", label: "简体中文", hreflang: "zh-CN", prefix: "/zh" },
  de: { lang: "de-DE", label: "Deutsch", hreflang: "de", prefix: "/de" },
  fr: { lang: "fr-FR", label: "Français", hreflang: "fr", prefix: "/fr" },
  th: { lang: "th-TH", label: "ไทย", hreflang: "th", prefix: "/th" },
};

const LOCALES = Object.keys(LOCALE_INFO).filter((k) => k !== "root");

const GITHUB_STARS = await (async () => {
  try {
    const res = await fetch("https://api.github.com/repos/tiagozip/cap", {
      headers: {
        Accept: "application/vnd.github+json",
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
      signal: AbortSignal.timeout(5000),
    });
    const n = res.ok ? (await res.json()).stargazers_count : null;
    return typeof n === "number" ? n : 8275;
  } catch {
    return 8275;
  }
})();
const GITHUB_STARS_LABEL = GITHUB_STARS >= 1000 ? `${(GITHUB_STARS / 1000).toFixed(1)}k` : `${GITHUB_STARS}`;

const DOCS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

const WIDGET_VERSION = await (async () => {
  try {
    const res = await fetch("https://registry.npmjs.org/cap-widget/latest", {
      signal: AbortSignal.timeout(5000),
    });
    const { version } = res.ok ? await res.json() : {};
    if (typeof version === "string") return version;
  } catch {}
  return JSON.parse(readFileSync(join(DOCS_DIR, "../widget/src/package.json"), "utf8")).version;
})();
const gitDatesCache = new Map();
const gitDates = (relativePath) => {
  if (gitDatesCache.has(relativePath)) return gitDatesCache.get(relativePath);
  let dates = null;
  try {
    const out = execSync(
      `git log --follow --format=%aI -- "${relativePath}"`,
      { cwd: DOCS_DIR, encoding: "utf8" },
    ).trim();
    if (out) {
      const lines = out.split("\n");
      dates = { published: lines.at(-1), modified: lines[0] };
    }
  } catch {}
  gitDatesCache.set(relativePath, dates);
  return dates;
};

const jsonLd = (obj) => [
  "script",
  { type: "application/ld+json" },
  JSON.stringify(obj).replace(/</g, "\\u003c"),
];

const RELOAD_ON_MISSING_FILES = `(function(){
  var pending = false;
  function reload(){
    if (pending) return;
    try {
      var now = Date.now();
      var recent = JSON.parse(sessionStorage.getItem('cap-reloads') || '[]').filter(function(at){ return now - at < 180000; });
      if (recent.length >= 6) return;
      sessionStorage.setItem('cap-reloads', JSON.stringify(recent.concat(now)));
      pending = true;
      setTimeout(function(){ location.reload(); }, recent.length ? 5000 * recent.length : 500);
    } catch (e) {}
  }
  addEventListener('error', function(e){
    var el = e.target;
    if (el && el.tagName === 'SCRIPT' && el.src.indexOf(location.origin + '/assets/') === 0) reload();
  }, true);
  addEventListener('vite:preloadError', reload);
})();`;

const SOFTWARE_APPLICATION = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "@id": "https://trycap.dev/#software",
  name: "Cap",
  alternateName: ["Cap CAPTCHA", "Cap.js"],
  applicationCategory: "SecurityApplication",
  operatingSystem: "Cross-platform",
  url: "https://trycap.dev",
  image: "https://trycap.dev/logo.png",
  description:
    "Cap is a free, open-source CAPTCHA alternative. Self-hosted, privacy-first, no Google. Proof-of-work and instrumentation, no visual puzzles. Apache 2.0.",
  license: "https://www.apache.org/licenses/LICENSE-2.0",
  author: { "@type": "Person", name: "tiago", url: "https://tiago.zip" },
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  interactionStatistic: {
    "@type": "InteractionCounter",
    interactionType: "https://schema.org/LikeAction",
    userInteractionCount: GITHUB_STARS,
  },
};

const ORGANIZATION = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": "https://trycap.dev/#organization",
  name: "Cap",
  url: "https://trycap.dev",
  logo: "https://trycap.dev/logo.png",
  foundingDate: "2025-01-11",
  founder: { "@type": "Person", name: "tiago", url: "https://tiago.zip" },
  sameAs: ["https://github.com/tiagozip/cap", "https://x.com/tiagozip_"],
  subjectOf: { "@id": "https://trycap.dev/about" },
};

// FAQ JSON-LD is derived from the strings actually rendered by HomeV2 so the
// schema can never drift from the visible content (a Google requirement for
// FAQ rich results). Composite answers are concatenated exactly as the
// template renders them, including link texts.
const faqItemsFromStrings = (s) => [
  [s.faqHowQ, s.faqHowA.trim()],
  [s.faqAgentsQ, s.faqAgentsA.trim()],
  [s.faqGdprQ, s.faqGdprA.trim()],
  [s.faqMigrateQ, s.faqMigrateA.trim()],
  [s.faqCostQ, s.faqCostA.trim()],
  [s.faqOpenQ, `${s.faqOpenA1}${s.faqOpenLink}${s.faqOpenA2}`.trim()],
  [
    s.faqAltQ,
    `${s.faqAltA1}reCAPTCHA${s.faqAltSep1}hCaptcha${s.faqAltSep2}Turnstile${s.faqAltA2}`.trim(),
  ],
];

const faqPage = (loc) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  ...(loc !== "root" && { inLanguage: LOCALE_INFO[loc].lang }),
  mainEntity: faqItemsFromStrings(
    homeV2Strings[loc === "root" ? "en" : loc],
  ).map(([name, text]) => ({
    "@type": "Question",
    name,
    acceptedAnswer: { "@type": "Answer", text },
  })),
});

const LOCALIZED_APP_DESCRIPTION = {
  zh: "Cap 是一个免费、开源的 CAPTCHA 替代方案。可自托管、隐私优先、无 Google。基于工作量证明与 instrumentation，无视觉谜题。Apache 2.0 许可。",
  de: "Cap ist eine kostenlose, quelloffene CAPTCHA-Alternative. Selbst gehostet, datenschutzfreundlich, ohne Google. Proof-of-Work und Instrumentation statt Bilderrätsel. Apache 2.0.",
  fr: "Cap est une alternative aux CAPTCHA, gratuite et open source. Auto-hébergée, respectueuse de la vie privée, sans Google. Preuve de travail et instrumentation, sans puzzles visuels. Apache 2.0.",
  th: "Cap คือทางเลือกแทน CAPTCHA ที่ฟรีและโอเพนซอร์ส โฮสต์เองได้ ให้ความสำคัญกับความเป็นส่วนตัว ไม่มี Google ใช้ proof-of-work และ instrumentation แทนปริศนาภาพ ภายใต้สัญญาอนุญาต Apache 2.0",
};

const softwareApplication = (loc) =>
  loc === "root"
    ? SOFTWARE_APPLICATION
    : {
        ...SOFTWARE_APPLICATION,
        inLanguage: LOCALE_INFO[loc].lang,
        description: LOCALIZED_APP_DESCRIPTION[loc],
      };

const UI = {
  root: {
    home: "Home",
    docs: "Docs",
    compareCap: "Compare Cap",
    backToDocs: "← Back to docs",
    featureComparison: "Feature comparison",
    migrateRecaptcha: "Migrate from reCAPTCHA",
    guides: "Guides",
    bestAlternatives: "Best CAPTCHA alternatives",
    conversionRate: "CAPTCHA & conversion rate",
    openSourceCaptcha: "Open-source CAPTCHA",
    antiBotTools: "Tools to block AI scrapers",
    privacyFirst: "Privacy-first bot protection",
    mobileBotProtection: "Mobile form bot protection",
    quickstart: "Quickstart",
    options: "Configuration",
    users: "Users and sign-in",
    widget: "Widget",
    usage: "Usage",
    invisible: "Invisible",
    floating: "Floating mode",
    core: "Core library",
    community: "Community libraries",
    instrumentation: "Instrumentation",
    errorCodes: "Error codes",
    hashwx: "HashWX",
    benchmark: "Benchmark",
    compliance: "Compliance",
    demo: "Demo",
    server: "Server",
    howItWorks: "Internals",
    overview: "Overview",
    more: "More",
    editLink: "Edit this page on GitHub",
    outline: "On this page",
    prev: "Previous page",
    next: "Next page",
    lastUpdated: "Last updated",
    returnToTop: "Return to top",
    accounts: "Accounts",
    install: "Install",
    sidebarMenu: "Menu",
    darkMode: "Appearance",
    langMenu: "Change language",
    footerMessage: "Licensed under Apache 2.0",
    segNames: { capd: "capd" },
  },
  zh: {
    home: "首页",
    docs: "文档",
    compareCap: "对比 Cap",
    backToDocs: "← 返回文档",
    featureComparison: "功能对比",
    migrateRecaptcha: "从 reCAPTCHA 迁移",
    guides: "指南",
    bestAlternatives: "最佳 CAPTCHA 替代方案",
    conversionRate: "CAPTCHA 与转化率",
    openSourceCaptcha: "开源 CAPTCHA",
    antiBotTools: "拦截 AI 爬虫的工具",
    privacyFirst: "隐私优先的机器人防护",
    mobileBotProtection: "移动端表单机器人防护",
    quickstart: "快速开始",
    options: "配置选项",
    users: "用户与登录",
    widget: "验证组件",
    usage: "使用方法",
    invisible: "隐形模式",
    floating: "浮动模式",
    core: "核心库",
    community: "社区库",
    instrumentation: "Instrumentation",
    errorCodes: "错误码",
    hashwx: "HashWX 工作量证明",
    benchmark: "性能基准",
    compliance: "合规",
    demo: "演示",
    server: "服务端",
    howItWorks: "内部原理",
    overview: "概览",
    more: "更多",
    editLink: "在 GitHub 上编辑此页",
    outline: "本页目录",
    prev: "上一页",
    next: "下一页",
    lastUpdated: "最后更新于",
    returnToTop: "返回顶部",
    accounts: "账户",
    install: "安装",
    sidebarMenu: "菜单",
    darkMode: "外观",
    langMenu: "切换语言",
    footerMessage: "基于 Apache 2.0 许可发布",
    segNames: {
      alternatives: "对比",
      capd: "capd",
      troubleshooting: "故障排查",
    },
  },
  de: {
    home: "Startseite",
    docs: "Doku",
    compareCap: "Cap im Vergleich",
    backToDocs: "← Zurück zur Doku",
    featureComparison: "Funktionsvergleich",
    migrateRecaptcha: "Von reCAPTCHA migrieren",
    guides: "Guides",
    bestAlternatives: "Beste CAPTCHA-Alternativen",
    conversionRate: "CAPTCHA & Conversion-Rate",
    openSourceCaptcha: "Open-Source-CAPTCHA",
    antiBotTools: "Tools gegen KI-Scraper",
    privacyFirst: "Datenschutzfreundlicher Bot-Schutz",
    mobileBotProtection: "Bot-Schutz für mobile Formulare",
    quickstart: "Schnellstart",
    options: "Optionen",
    users: "Benutzer und Anmeldung",
    widget: "Widget",
    usage: "Verwendung",
    invisible: "Unsichtbarer Modus",
    floating: "Floating-Modus",
    core: "Core-Bibliothek",
    community: "Community-Bibliotheken",
    instrumentation: "Instrumentation",
    errorCodes: "Fehlercodes",
    hashwx: "HashWX-Proof-of-Work",
    benchmark: "Benchmark",
    compliance: "Compliance",
    demo: "Demo",
    server: "Server",
    howItWorks: "Interna",
    overview: "Überblick",
    more: "Mehr",
    editLink: "Diese Seite auf GitHub bearbeiten",
    outline: "Auf dieser Seite",
    prev: "Vorherige Seite",
    next: "Nächste Seite",
    lastUpdated: "Zuletzt aktualisiert",
    returnToTop: "Nach oben",
    accounts: "Konten",
    install: "Installation",
    sidebarMenu: "Menü",
    darkMode: "Erscheinungsbild",
    langMenu: "Sprache wechseln",
    footerMessage: "Lizenziert unter Apache 2.0",
    segNames: {
      alternatives: "Vergleich",
      capd: "capd",
      troubleshooting: "Fehlerbehebung",
    },
  },
  fr: {
    home: "Accueil",
    docs: "Docs",
    compareCap: "Comparer Cap",
    backToDocs: "← Retour à la doc",
    featureComparison: "Comparatif des fonctionnalités",
    migrateRecaptcha: "Migrer depuis reCAPTCHA",
    guides: "Guides",
    bestAlternatives: "Meilleures alternatives aux CAPTCHA",
    conversionRate: "CAPTCHA et taux de conversion",
    openSourceCaptcha: "CAPTCHA open source",
    antiBotTools: "Outils contre les scrapers IA",
    privacyFirst: "Protection anti-bot respectueuse de la vie privée",
    mobileBotProtection: "Protection anti-bot des formulaires mobiles",
    quickstart: "Démarrage rapide",
    options: "Configuration",
    users: "Utilisateurs et connexion",
    widget: "Widget",
    usage: "Utilisation",
    invisible: "Mode invisible",
    floating: "Mode flottant",
    core: "Bibliothèque core",
    community: "Bibliothèques communautaires",
    instrumentation: "Instrumentation",
    errorCodes: "Codes d'erreur",
    hashwx: "Preuve de travail HashWX",
    benchmark: "Benchmark",
    compliance: "Conformité",
    demo: "Démo",
    server: "Serveur",
    howItWorks: "Fonctionnement interne",
    overview: "Vue d'ensemble",
    more: "Plus",
    editLink: "Modifier cette page sur GitHub",
    outline: "Sur cette page",
    prev: "Page précédente",
    next: "Page suivante",
    lastUpdated: "Dernière mise à jour",
    returnToTop: "Retour en haut",
    accounts: "Comptes",
    install: "Installation",
    sidebarMenu: "Menu",
    darkMode: "Apparence",
    langMenu: "Changer de langue",
    footerMessage: "Sous licence Apache 2.0",
    segNames: {
      alternatives: "Comparatifs",
      capd: "capd",
      troubleshooting: "Dépannage",
    },
  },
  th: {
    home: "หน้าแรก",
    docs: "เอกสาร",
    compareCap: "เปรียบเทียบ Cap",
    backToDocs: "← กลับไปที่เอกสาร",
    featureComparison: "เปรียบเทียบฟีเจอร์",
    migrateRecaptcha: "ย้ายจาก reCAPTCHA",
    guides: "คู่มือ",
    bestAlternatives: "ทางเลือกแทน CAPTCHA ที่ดีที่สุด",
    conversionRate: "CAPTCHA กับอัตราการเปลี่ยนเป็นลูกค้า",
    openSourceCaptcha: "CAPTCHA โอเพนซอร์ส",
    antiBotTools: "เครื่องมือบล็อกสเครเปอร์ AI",
    privacyFirst: "ป้องกันบอทแบบเน้นความเป็นส่วนตัว",
    mobileBotProtection: "ป้องกันบอทในฟอร์มบนมือถือ",
    quickstart: "เริ่มต้นใช้งาน",
    options: "ตัวเลือกการตั้งค่า",
    users: "ผู้ใช้และการลงชื่อเข้าใช้",
    widget: "วิดเจ็ต",
    usage: "วิธีใช้งาน",
    invisible: "โหมดล่องหน",
    floating: "โหมดลอย",
    core: "ไลบรารีหลัก",
    community: "ไลบรารีจากชุมชน",
    instrumentation: "Instrumentation",
    errorCodes: "รหัสข้อผิดพลาด",
    hashwx: "พิสูจน์การทำงาน HashWX",
    benchmark: "การวัดประสิทธิภาพ",
    compliance: "การปฏิบัติตามข้อกำหนด",
    demo: "เดโม",
    server: "เซิร์ฟเวอร์",
    howItWorks: "กลไกภายใน",
    overview: "ภาพรวม",
    more: "เพิ่มเติม",
    editLink: "แก้ไขหน้านี้บน GitHub",
    outline: "หัวข้อในหน้านี้",
    prev: "หน้าก่อนหน้า",
    next: "หน้าถัดไป",
    lastUpdated: "อัปเดตล่าสุด",
    returnToTop: "กลับขึ้นด้านบน",
    accounts: "บัญชี",
    install: "การติดตั้ง",
    sidebarMenu: "เมนู",
    darkMode: "ธีม",
    langMenu: "เปลี่ยนภาษา",
    footerMessage: "เผยแพร่ภายใต้สัญญาอนุญาต Apache 2.0",
    segNames: {
      alternatives: "เปรียบเทียบ",
      capd: "capd",
      troubleshooting: "แก้ปัญหา",
    },
  },
};

const PAGE_ACTIONS = {
  root: {
    copy: "Copy as Markdown",
    copied: "Copied",
    failed: "Copy failed",
    pager: "Previous and next page",
    project: "Project links",
    changelog: "Changelog",
    yes: "Yes",
    partly: "Partly",
    no: "No",
  },
  zh: {
    copy: "复制为 Markdown",
    copied: "已复制",
    failed: "复制失败",
    pager: "上一页和下一页",
    project: "项目链接",
    changelog: "更新日志",
    yes: "是",
    partly: "部分",
    no: "否",
  },
  de: {
    copy: "Als Markdown kopieren",
    copied: "Kopiert",
    failed: "Kopieren fehlgeschlagen",
    pager: "Vorherige und nächste Seite",
    project: "Projektlinks",
    changelog: "Änderungsprotokoll",
    yes: "Ja",
    partly: "Teilweise",
    no: "Nein",
  },
  fr: {
    copy: "Copier en Markdown",
    copied: "Copié",
    failed: "Échec de la copie",
    pager: "Page précédente et suivante",
    project: "Liens du projet",
    changelog: "Journal des modifications",
    yes: "Oui",
    partly: "En partie",
    no: "Non",
  },
  th: {
    copy: "คัดลอกเป็น Markdown",
    copied: "คัดลอกแล้ว",
    failed: "คัดลอกไม่สำเร็จ",
    pager: "หน้าก่อนหน้าและหน้าถัดไป",
    project: "ลิงก์โปรเจกต์",
    changelog: "บันทึกการเปลี่ยนแปลง",
    yes: "ใช่",
    partly: "บางส่วน",
    no: "ไม่",
  },
};

const NO_MARKDOWN = [
  "guide/effectiveness.md",
  "guide/solver.md",
  "guide/server.md",
  "guide/demo.md",
  "guide/benchmark.md",
];

const markdownPath = (relativePath) => {
  const page = stripLocale(relativePath);
  if (page === "index.md" || page.startsWith("guide/troubleshooting/") || NO_MARKDOWN.includes(page)) return null;
  return `/${relativePath.replace(/\/index\.md$/, ".md")}`;
};

const GITHUB_URL = "https://github.com/tiagozip/cap";

const ABOUT_TITLE = {
  root: "About Cap",
  zh: "关于 Cap",
  de: "Über Cap",
  fr: "À propos de Cap",
  th: "เกี่ยวกับ Cap",
};

const compareSidebar = (loc) => {
  const t = UI[loc];
  const p = LOCALE_INFO[loc].prefix;
  return [
    {
      text: t.compareCap,
      items: [
        { text: t.backToDocs, link: `${p}/guide/` },
        { text: t.featureComparison, link: `${p}/guide/alternatives.md` },
        { text: t.migrateRecaptcha, link: `${p}/guide/alternatives/migrate-from-recaptcha.md` },
      ],
    },
    {
      text: "vs",
      items: [
        ["reCAPTCHA", "recaptcha"],
        ["Turnstile", "turnstile"],
        ["hCaptcha", "hcaptcha"],
        ["Altcha", "altcha"],
        ["FriendlyCaptcha", "friendlycaptcha"],
        ["SilentShield", "silentshield"],
        ["mCaptcha", "mcaptcha"],
        ["Anubis", "anubis"],
      ].map(([text, slug]) => ({ text, link: `${p}/guide/alternatives/${slug}.md` })),
    },
    {
      text: t.guides,
      items: [
        { text: t.bestAlternatives, link: `${p}/guide/best-captcha-alternatives.md` },
        { text: t.conversionRate, link: `${p}/guide/captcha-conversion-rate.md` },
        { text: t.openSourceCaptcha, link: `${p}/guide/open-source-captcha.md` },
        { text: t.antiBotTools, link: `${p}/guide/open-source-anti-bot-tools.md` },
        { text: t.privacyFirst, link: `${p}/guide/privacy-first-bot-protection.md` },
        { text: t.mobileBotProtection, link: `${p}/guide/mobile-form-bot-protection.md` },
      ],
    },
  ];
};

const DOCS_ROOT = fileURLToPath(new URL("..", import.meta.url));

const mainSidebar = (loc) => {
  const t = UI[loc];
  const p = LOCALE_INFO[loc].prefix;
  const items = [
    { text: t.quickstart, link: `${p}/guide/index.md` },
    {
      text: t.widget,
      collapsed: true,
      items: [
        { text: t.usage, link: `${p}/guide/widget.md` },
        { text: t.invisible, link: `${p}/guide/invisible.md` },
        { text: t.floating, link: `${p}/guide/floating.md` },
      ],
    },
    {
      text: t.server,
      collapsed: true,
      items: [
        { text: t.overview, link: `${p}/guide/capd/index.md` },
        { text: t.options, link: `${p}/guide/capd/options.md` },
        { text: t.users, link: `${p}/guide/capd/users.md` },
        { text: "Cloudflare Workers", link: `${p}/guide/capd/workers.md` },
        { text: "Webhooks", link: `${p}/guide/capd/webhooks.md` },
        { text: t.core, link: `${p}/guide/capjs-core.md` },
      ],
    },
    {
      text: t.accounts,
      collapsed: true,
      items: [
        { text: t.overview, link: `${p}/guide/capd/accounts.md` },
        { text: "Recipes", link: `${p}/guide/capd/account-recipes.md` },
        { text: "Step-up", link: `${p}/guide/capd/account-stepup.md` },
        { text: "Syncing", link: `${p}/guide/capd/feeds-and-syncing.md` },
        { text: "Dashboard", link: `${p}/guide/capd/account-dashboard.md` },
        { text: "Panels", link: `${p}/guide/capd/account-panels.md` },
        { text: "Siteverify fields", link: `${p}/guide/capd/account-siteverify.md` },
        { text: "Reports", link: `${p}/guide/capd/account-events.md` },
        { text: "Signals", link: `${p}/guide/capd/account-signals.md` },
        { text: "Rules", link: `${p}/guide/capd/account-rules.md` },
        { text: "Account protection settings", link: `${p}/guide/capd/account-settings.md` },
        { text: "API", link: `${p}/guide/capd/account-api.md` },
      ],
    },
    {
      text: "Gate",
      collapsed: true,
      items: [
        { text: t.overview, link: `${p}/guide/gate/index.md` },
        {
          text: t.install,
          collapsed: true,
          items: [
            { text: "Standalone", link: `${p}/guide/gate/reverse-proxy.md` },
            { text: "Web servers", link: `${p}/guide/gate/web-servers.md` },
            { text: "Cloudflare Workers", link: `${p}/guide/gate/cloudflare-workers.md` },
            { text: "JavaScript frameworks", link: `${p}/guide/gate/javascript.md` },
            { text: "Other languages", link: `${p}/guide/gate/other-languages.md` },
          ],
        },
        { text: t.options, link: `${p}/guide/gate/options.md` },
        { text: "Policies", link: `${p}/guide/gate/policies.md` },
        { text: "Maze", link: `${p}/guide/gate/maze.md` },
      ],
    },
    { text: t.errorCodes, link: `${p}/guide/error-codes.md` },
    {
      text: t.howItWorks,
      collapsed: true,
      items: [
        { text: t.overview, link: `${p}/guide/workings.md` },
        { text: t.hashwx, link: `${p}/guide/hashwx.md` },
        { text: t.instrumentation, link: `${p}/guide/instrumentation.md` },
      ],
    },
    {
      text: t.more,
      collapsed: true,
      items: [
        { text: t.community, link: `${p}/guide/community.md` },
        { text: t.migrateRecaptcha, link: `${p}/guide/alternatives/migrate-from-recaptcha.md` },
        { text: t.featureComparison, link: `${p}/guide/alternatives.md` },
        { text: t.compliance, link: `${p}/guide/compliance.md` },
        { text: t.benchmark, link: `${p}/guide/benchmark.md` },
        { text: t.demo, link: `${p}/guide/demo.md` },
      ],
    },
  ];
  return items;
};

const PAGE_GROUPS = new Map(
  ["root", ...LOCALES].flatMap((loc) =>
    mainSidebar(loc).flatMap(({ text, items = [] }) =>
      items
        .slice(1)
        .flatMap((item) => [item, ...(item.items ?? [])])
        .filter(({ link }) => link && !link.includes("/alternatives/"))
        .map(({ link }) => [link.slice(1), text]),
    ),
  ),
);

const sidebarFor = (loc) => {
  const p = LOCALE_INFO[loc].prefix;
  const localize = (item) => ({
    ...item,
    ...(p &&
      item.link?.startsWith(`${p}/`) &&
      !existsSync(join(DOCS_ROOT, item.link.replace(/\.html$/, ".md"))) && { link: item.link.slice(p.length) }),
    ...(item.items && { items: item.items.map(localize) }),
  });
  const compare = compareSidebar(loc).map(localize);
  const icons = ["rocket", "square-rounded-check", "server", "user-shield", "shield-lock", "alert-circle", "bulb", "dots"];
  const main = mainSidebar(loc).map((item, i) => ({
    ...localize(item),
    text: `${readFileSync(new URL(`../node_modules/@tabler/icons/icons/outline/${icons[i]}.svg`, import.meta.url), "utf8")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<svg[^>]*>/, '<svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">')
      .replace(/\s*\n\s*/g, "")}<span>${item.text}</span>`,
  }));
  return {
    [`${p}/guide/best-captcha-alternatives`]: compare,
    [`${p}/guide/captcha-conversion-rate`]: compare,
    [`${p}/guide/open-source-captcha`]: compare,
    [`${p}/guide/open-source-anti-bot-tools`]: compare,
    [`${p}/guide/privacy-first-bot-protection`]: compare,
    [`${p}/guide/mobile-form-bot-protection`]: compare,
    [`${p}/guide/alternatives/`]: compare,
    [`${p}/`]: main,
  };
};

const humanize = (s) => s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const localeOf = (relativePath) =>
  LOCALES.find((l) => relativePath.startsWith(`${l}/`)) ?? "root";

const stripLocale = (relativePath) => {
  const loc = localeOf(relativePath);
  return loc === "root" ? relativePath : relativePath.slice(loc.length + 1);
};

const pageUrl = (rel) => `https://trycap.dev/${rel}`.replace(/index\.md$/, "").replace(/\.md$/, "");

function breadcrumbList(pageData) {
  const loc = localeOf(pageData.relativePath);
  const t = UI[loc];
  const rel = stripLocale(pageData.relativePath);
  const segs = rel
    .replace(/index\.md$/, "")
    .replace(/\.md$/, "")
    .split("/")
    .filter(Boolean);
  if (segs[0] !== "guide") return null;
  const prefix = LOCALE_INFO[loc].prefix;
  const items = [
    {
      "@type": "ListItem",
      position: 1,
      name: t.home,
      item: `https://trycap.dev${prefix}/`,
    },
  ];
  let acc = `https://trycap.dev${prefix}`;
  segs.forEach((seg, i) => {
    acc += `/${seg}`;
    const isLast = i === segs.length - 1;
    const name =
      seg === "guide"
        ? t.docs
        : isLast
          ? pageData.title
          : (t.segNames[seg] ?? humanize(seg));
    const item = isLast
      ? pageUrl(rel)
      : seg === "guide"
        ? `${acc}/`
        : existsSync(join(DOCS_ROOT, new URL(acc).pathname, "index.md"))
          ? `${acc}/`
          : acc;
    items.push({ "@type": "ListItem", position: i + 2, name, item });
  });
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items };
}

const SEARCH_TEXT = {
  zh: {
    button: "搜索",
    details: "显示详细列表",
    reset: "清除查询",
    back: "关闭搜索",
    noResults: "没有找到相关结果",
    select: "选择",
    navigate: "切换",
    close: "关闭",
  },
  de: {
    button: "Suchen",
    details: "Detailansicht",
    reset: "Suche zurücksetzen",
    back: "Suche schließen",
    noResults: "Keine Ergebnisse für",
    select: "auswählen",
    navigate: "navigieren",
    close: "schließen",
  },
  fr: {
    button: "Rechercher",
    details: "Afficher les détails",
    reset: "Effacer la recherche",
    back: "Fermer la recherche",
    noResults: "Aucun résultat pour",
    select: "sélectionner",
    navigate: "naviguer",
    close: "fermer",
  },
  th: {
    button: "ค้นหา",
    details: "แสดงรายละเอียด",
    reset: "ล้างคำค้นหา",
    back: "ปิดการค้นหา",
    noResults: "ไม่พบผลลัพธ์สำหรับ",
    select: "เลือก",
    navigate: "เลื่อน",
    close: "ปิด",
  },
};

const SEARCH_LOCALES = Object.fromEntries(
  LOCALES.map((loc) => {
    const s = SEARCH_TEXT[loc];
    return [
      loc,
      {
        translations: {
          button: { buttonText: s.button, buttonAriaLabel: s.button },
          modal: {
            displayDetails: s.details,
            resetButtonTitle: s.reset,
            backButtonTitle: s.back,
            noResultsText: s.noResults,
            footer: { selectText: s.select, navigateText: s.navigate, closeText: s.close },
          },
        },
      },
    ];
  }),
);

const SITE_META = {
  zh: {
    title: "Cap | 开源、可自托管的 reCAPTCHA 替代方案",
    titleTemplate: ":title | Cap 人机验证",
    description:
      "Cap 是一个轻量、现代的开源 CAPTCHA 替代方案，基于工作量证明、时间锁与 instrumentation 质询",
  },
  de: {
    title: "Cap | Quelloffene, selbst gehostete Alternative zu reCAPTCHA",
    titleTemplate: ":title | Cap CAPTCHA",
    description:
      "Cap ist eine leichtgewichtige, moderne und quelloffene CAPTCHA-Alternative mit Proof-of-Work-, Time-Lock- und Instrumentation-Challenges",
  },
  fr: {
    title: "Cap | Alternative open source et auto-hébergée à reCAPTCHA",
    titleTemplate: ":title | Cap CAPTCHA",
    description:
      "Cap est une alternative aux CAPTCHA, légère, moderne et open source, fondée sur la preuve de travail, les verrous temporels et l'instrumentation",
  },
  th: {
    title: "Cap | ทางเลือกแทน reCAPTCHA แบบโอเพนซอร์สที่โฮสต์เองได้",
    titleTemplate: ":title | Cap CAPTCHA",
    description:
      "Cap คือทางเลือกแทน CAPTCHA ที่เบา ทันสมัย และโอเพนซอร์ส ใช้ challenge แบบ proof-of-work, time-lock และ instrumentation",
  },
};

const navFor = (loc) => {
  const h = { ...homeV2Strings.en, ...homeV2Strings[loc === "root" ? "en" : loc] };
  const p = LOCALE_INFO[loc].prefix;
  return [
    { text: h.navDocs, link: `${p}/guide/`, activeMatch: `^${p}/guide/` },
  ];
};

const PAGE_COMPONENTS = {
  LiveBenchmark: "Benchmark",
  Compliance: "Compliance",
  CspFixer: "CspFixer",
  PolicyBuilder: "PolicyBuilder",
  InstrumentationFlow: "InstrumentationFlow",
  LiveDemo: "Demo",
  TroubleshootCheck: "TroubleshootCheck",
};

const localeConfig = (loc) => {
  const t = UI[loc];
  const p = LOCALE_INFO[loc].prefix;
  return {
    label: LOCALE_INFO[loc].label,
    lang: LOCALE_INFO[loc].lang,
    ...SITE_META[loc],
    themeConfig: {
      nav: navFor(loc),
      sidebar: sidebarFor(loc),
      editLink: {
        pattern: `${GITHUB_URL}/edit/main/docs/:path`,
        text: t.editLink,
      },
      outline: { label: t.outline },
      docFooter: { prev: t.prev, next: t.next },
      lastUpdated: { text: t.lastUpdated },
      pageActions: PAGE_ACTIONS[loc],
      returnToTopLabel: t.returnToTop,
      sidebarMenuLabel: t.sidebarMenu,
      darkModeSwitchLabel: t.darkMode,
      langMenuLabel: t.langMenu,
      footer: {
        message: t.footerMessage,
        copyright: "<a href='https://tiago.zip' target='_blank'>made by tiago.zip</a>",
      },
    },
  };
};

// https://vitepress.dev/reference/site-config
const isTranslated = (loc, rel) => existsSync(join(DOCS_ROOT, loc, rel));

const nearestTranslations = (rel) =>
  Object.fromEntries(
    LOCALES.filter((loc) => !isTranslated(loc, rel)).map((loc) => {
      const parts = rel.split("/").slice(0, -1);
      while (parts.length && !isTranslated(loc, `${parts.join("/")}/index.md`)) parts.pop();
      return [loc, `/${[loc, ...parts].join("/")}/`];
    }),
  );

export default {
  lang: "en-US",
  title: "Cap | Open-source, self-hosted CAPTCHA alternative to reCAPTCHA",
  titleTemplate: ':title | Cap CAPTCHA',
  description:
    "Cap is a lightweight, modern open-source CAPTCHA alternative using proof-of-work, time-lock and instrumentation challenges",
  lastUpdated: true,
  metaChunk: true,
  appearance: "force-dark",
  locales: {
    root: { label: "English", lang: "en-US" },
    ...Object.fromEntries(LOCALES.map((loc) => [loc, localeConfig(loc)])),
  },
  vue: { template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("cap-") } } },
  vite: {
    define: { __CAP_STARS__: JSON.stringify(GITHUB_STARS_LABEL) },
    plugins: [
      {
        name: "cap-core-in-browser",
        enforce: "pre",
        resolveId(id, importer, opts) {
          if (!importer?.includes("/core/src/")) return;
          if (opts?.ssr) return ["javascript-obfuscator", "esbuild"].includes(id) ? { id, external: true } : undefined;
          if (!["node:crypto", "node:zlib", "javascript-obfuscator", "esbuild"].includes(id)) return;
          return fileURLToPath(new URL("./theme/nodeShim.js", import.meta.url));
        },
      },
      llmstxt({
        customLLMsTxtTemplate: readFileSync(new URL("./llms.md", import.meta.url), "utf8"),
        ignoreFiles: [
          ...LOCALES.map((l) => `${l}/**`),
          ...NO_MARKDOWN,
          "guide/troubleshooting/**",
          "internal/**",
          "tabs-test.md",
        ],
        sidebar: [
          {
            text: "Cap",
            items: [
              "guide/index",
              "guide/workings",
              "guide/widget",
              "guide/invisible",
              "guide/floating",
              "guide/capd/index",
              "guide/capd/options",
              "guide/capd/users",
              "guide/capd/workers",
              "guide/capd/webhooks",
              "guide/capd/migrate-v3-v4",
              "guide/capd/accounts",
              "guide/capd/account-recipes",
              "guide/capd/account-stepup",
              "guide/capd/feeds-and-syncing",
              "guide/capd/account-dashboard",
              "guide/capd/account-panels",
              "guide/capd/account-siteverify",
              "guide/capd/account-events",
              "guide/capd/account-signals",
              "guide/capd/account-rules",
              "guide/capd/account-settings",
              "guide/capd/account-api",
              "guide/gate/index",
              "guide/gate/reverse-proxy",
              "guide/gate/web-servers",
              "guide/gate/cloudflare-workers",
              "guide/gate/javascript",
              "guide/gate/other-languages",
              "guide/gate/options",
              "guide/gate/policies",
              "guide/gate/maze",
              "guide/capjs-core",
              "guide/instrumentation",
              "guide/hashwx",
              "guide/error-codes",
              "guide/compliance",
              "guide/community",
              "guide/alternatives/migrate-from-recaptcha",
              "guide/alternatives",
              "guide/alternatives/recaptcha",
              "guide/alternatives/hcaptcha",
              "guide/alternatives/turnstile",
              "guide/alternatives/altcha",
              "guide/alternatives/friendlycaptcha",
              "guide/alternatives/silentshield",
              "guide/alternatives/mcaptcha",
              "guide/alternatives/anubis",
              "about",
            ].map((page) => ({ text: page, link: `/${page}.md` })),
          },
        ],
      }),
    ],
    resolve: {
      alias: [
        {
          find: /^vitepress\/theme$/,
          replacement: fileURLToPath(
            new URL("../node_modules/vitepress/dist/client/theme-default/without-fonts.js", import.meta.url),
          ),
        },
        {
          find: "@docsearch/css",
          replacement: fileURLToPath(new URL("../node_modules/@docsearch/css/dist/button.css", import.meta.url)),
        },
        {
          find: /^.*\/VPLocalNavOutlineDropdown\.vue$/,
          replacement: fileURLToPath(new URL("./theme/components/OutlineDropdown.vue", import.meta.url)),
        },
        {
          find: /^.*\/VPSidebarItem\.vue$/,
          replacement: fileURLToPath(new URL("./theme/components/SidebarItem.vue", import.meta.url)),
        },
        {
          find: /^.*\/VPDocFooter\.vue$/,
          replacement: fileURLToPath(new URL("./theme/components/DocFooter.vue", import.meta.url)),
        },
        {
          find: /^.*\/composables\/langs$/,
          replacement: fileURLToPath(new URL("./theme/langs.js", import.meta.url)),
        },
      ],
    },
  },
  srcExclude: ["public/**", "internal/**", "tabs-test.md"],
  buildEnd({ outDir, pages }) {
    for (const page of pages) {
      const path = localeOf(page) !== "root" && markdownPath(page);
      if (!path) continue;
      const file = join(outDir, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, readFileSync(join(DOCS_DIR, page), "utf8"));
    }
    const walk = (dir) =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : /\.(md|txt)$/.test(e.name) ? [join(dir, e.name)] : [],
      );
    for (const file of walk(outDir)) {
      const text = readFileSync(file, "utf8");
      if (text.includes("cap-widget@<version>"))
        writeFileSync(file, text.replaceAll("cap-widget@<version>", `cap-widget@${WIDGET_VERSION}`));
    }
  },
  transformPageData(pageData) {
    pageData.markdown = markdownPath(pageData.relativePath);
    pageData.elsewhere = nearestTranslations(stripLocale(pageData.relativePath));
    if (!pageData.description || !pageData.description.trim()) {
      const t = pageData.title || pageData.frontmatter.title || "Cap";
      pageData.description = `${t} | Cap, the open-source self-hosted CAPTCHA. Apache 2.0, no Google, no telemetry.`;
    }
    pageData.frontmatter.head ??= [];
    pageData.frontmatter.head.push([
      "link",
      {
        rel: "canonical",
        href: pageUrl(pageData.relativePath),
      },
    ]);
  },
  transformHead({ title, description, pageData }) {
    const canonical = pageUrl(pageData.relativePath);
    const baseRel = stripLocale(pageData.relativePath);
    const markdownHref = canonical.endsWith("/")
      ? "https://trycap.dev/llms.txt"
      : `${canonical}.md`;
    const head = [
      ...(pageData.markdown || baseRel === "index.md"
        ? [["link", { rel: "alternate", type: "text/markdown", href: markdownHref }]]
        : []),
      ["link", { rel: "alternate", type: "text/plain", title: "llms.txt", href: "https://trycap.dev/llms.txt" }],
      ["meta", { property: "og:title", content: title }],
      ["meta", { property: "og:description", content: description }],
      ["meta", { property: "og:url", content: canonical }],
      ["meta", { name: "twitter:title", content: title }],
      ["meta", { name: "twitter:description", content: description }],
    ];
    head.push(
      ["link", { rel: "alternate", hreflang: "en", href: pageUrl(baseRel) }],
      ...LOCALES.filter((loc) => isTranslated(loc, baseRel)).map((loc) => [
        "link",
        { rel: "alternate", hreflang: LOCALE_INFO[loc].hreflang, href: pageUrl(`${loc}/${baseRel}`) },
      ]),
      ["link", { rel: "alternate", hreflang: "x-default", href: pageUrl(baseRel) }],
    );
    const dates = gitDates(pageData.relativePath);
    const published = pageData.frontmatter.datePublished || dates?.published;
    const modified = dates?.modified;
    if (published) {
      head.push(["meta", { property: "article:published_time", content: published }]);
    }
    if (modified) {
      head.push(["meta", { property: "article:modified_time", content: modified }]);
    }
    const loc = localeOf(pageData.relativePath);
    if (baseRel === "index.md") {
      head.push(jsonLd(softwareApplication(loc)), jsonLd(ORGANIZATION), jsonLd(faqPage(loc)));
    } else if (baseRel === "about.md") {
      const aboutUrl = `https://trycap.dev${LOCALE_INFO[loc].prefix}/about`;
      head.push(
        jsonLd(ORGANIZATION),
        jsonLd({
          "@context": "https://schema.org",
          "@type": "AboutPage",
          "@id": aboutUrl,
          name: ABOUT_TITLE[loc],
          url: aboutUrl,
          description,
          ...(loc !== "root" && { inLanguage: LOCALE_INFO[loc].lang }),
          mainEntity: { "@id": "https://trycap.dev/#organization" },
          ...(modified && { dateModified: modified }),
        }),
      );
    } else {
      const bc = breadcrumbList(pageData);
      if (bc) head.push(jsonLd(bc));
      const faq = pageData.frontmatter.faq;
      if (Array.isArray(faq) && faq.length) {
        head.push(
          jsonLd({
            "@context": "https://schema.org",
            "@type": "TechArticle",
            headline: title,
            description,
            url: canonical,
            about: { "@id": "https://trycap.dev/#software" },
            author: { "@type": "Person", name: "tiago", url: "https://tiago.zip" },
            publisher: { "@id": "https://trycap.dev/#organization" },
            ...(published && { datePublished: published }),
            ...(modified && { dateModified: modified }),
          }),
          jsonLd({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faq.map(({ q, a }) => ({
              "@type": "Question",
              name: q,
              acceptedAnswer: { "@type": "Answer", text: a },
            })),
          }),
        );
      }
      if (pageData.relativePath === "guide/best-captcha-alternatives.md") {
        head.push(
          jsonLd({
            "@context": "https://schema.org",
            "@type": "ItemList",
            itemListOrder: "https://schema.org/ItemListOrderAscending",
            numberOfItems: 7,
            itemListElement: [
              ["Cap", "https://trycap.dev/"],
              ["Cloudflare Turnstile", "https://trycap.dev/guide/alternatives/turnstile"],
              ["ALTCHA", "https://trycap.dev/guide/alternatives/altcha"],
              ["FriendlyCaptcha", "https://trycap.dev/guide/alternatives/friendlycaptcha"],
              ["SilentShield", "https://trycap.dev/guide/alternatives/silentshield"],
              ["hCaptcha", "https://trycap.dev/guide/alternatives/hcaptcha"],
              ["reCAPTCHA", "https://trycap.dev/guide/alternatives/recaptcha"],
            ].map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, url })),
          }),
        );
      }
    }
    return head;
  },
  transformHtml: (html) => html.replace("<head>", () => `<head>\n    <script>${RELOAD_ON_MISSING_FILES}</script>`),
  head: [
    ["link", { rel: "icon", href: "/logo.png" }],
    ["link", { rel: "preload", href: "/assets/fonts/inter-variable.woff2", as: "font", type: "font/woff2", crossorigin: "" }],
    ["link", { rel: "preload", href: "/assets/fonts/recife-text-light.woff2", as: "font", type: "font/woff2", crossorigin: "" }],
    ["link", { rel: "preconnect", href: "https://cdn.jsdelivr.net" }],
    ["link", { rel: "preconnect", href: "https://fullres-script-proxy.tiag.workers.dev" }],
    [
      "meta",
      {
        name: "keywords",
        content:
          "proof-of-work, computational challenge, cryptographic puzzle, challenge-response protocol, human verification, anti-bot, anti-abuse, automated attacks, bot detection, bot mitigation, api protection, account security, form security, spam prevention, ddos protection, malicious traffic, web application security, security library, challenge generator, captcha, hcaptcha, turnstile",
      },
    ],
    ["meta", { name: "author", content: "tiagozip" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:site_name", content: "Cap" }],
    ["meta", { property: "og:image", content: "https://trycap.dev/og-image.png" }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
    [
      "meta",
      {
        property: "theme-color",
        content: "#007aff",
      },
    ],
    ["meta", { name: "twitter:image", content: "https://trycap.dev/og-image.png" }],
    [
      "meta",
      {
        name: "google-site-verification",
        content: "_qNXNJhgoxAeT8hv5PctRvPqfwRKOGo-TtjAhFewmYw",
      },
    ],
    [
      "script",
      {},
      `(function(){try{
        var L=${JSON.stringify(LOCALES)};
        var p=location.pathname;
        if(L.indexOf(p.split('/')[1])!==-1)return;
        if(localStorage.getItem('cap-locale'))return;
        var langs=(navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||'']);
        for(var i=0;i<langs.length;i++){
          var base=String(langs[i]).toLowerCase().split('-')[0];
          if(base==='en')return;
          if(L.indexOf(base)!==-1){
            localStorage.setItem('cap-locale',base);
            location.replace('/'+base+p+location.search+location.hash);
            return;
          }
        }
      }catch(e){}})();`,
    ],
    [
      "script",
      {},
      `(function(){try{var h=['/'].concat(${JSON.stringify(LOCALES)}.map(function(l){return '/'+l+'/'}));var p=location.pathname.replace(/index\\.html$/,'');if(h.indexOf(p)!==-1){document.documentElement.classList.add('home-v2-active');}}catch(e){}})();`
    ],
    [
      "script",
      {},
      `window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};plausible.init();
      if (location.hostname === 'capjs.js.org') {
        const pa = new URLSearchParams({
          utm_source: 'capjs.js.org',
          utm_medium: 'redirect',
          utm_campaign: 'legacy-domain',
        });
        if (document.referrer) {pa.set('ref', document.referrer);}
        location.replace(\`https://trycap.dev\${location.pathname}\${location.search ? location.search + '&' : '?'}\${pa}\${location.hash}\`);
      }`
    ],
    [
      "script",
      {
        defer: true,
        src: "https://palantir.estrogen.delivery/Pn7xQk2.js",
        "data-domain": "trycap.dev",
      }
    ],
    [
      "script",
      {
        defer: true,
        "no-twidget": "true",
        src: "https://tiago.zip/cdn/widget.js",
      },
    ],
    [
      "script",
      {
        async: true,
      },
      `
        (function(){
          var fullres = document.createElement('script');
          fullres.async = true;
          fullres.src = 'https://fullres-script-proxy.tiag.workers.dev/wqwhjp/capjsjs.js?'+(new Date()-new Date()%43200000);
          fullres.attributes.siteKeyOverride = 'capjsjs';
          document.head.appendChild(fullres);
        })();`,
    ],
    [
      "script",
      {
        defer: true,
        src: "https://static.cloudflareinsights.com/beacon.min.js",
        "data-cf-beacon": '{"token": "830eeece2e7b4e098ada3bc222add836"}',
      },
    ],
    [
      "script",
      {
        src: `https://cdn.jsdelivr.net/npm/cap-widget@${WIDGET_VERSION}`,
        async: true,
      },
    ],
  ],
  themeConfig: {
    search: {
      provider: "local",
      options: {
        detailedView: true,
        locales: SEARCH_LOCALES,
        miniSearch: {
          ...searchOptions,
          _splitIntoSections: (file, html) => splitSections(html, PAGE_GROUPS.get(relative(DOCS_ROOT, file))),
        },
        _render(src, env, md) {
          const html = md.render(src, Object.assign(env, { search: true }));
          if (env.frontmatter?.search === false) return "";
          const path = env.relativePath.replace(/^(zh|de|fr|th)\//, "");
          if (/^guide\/(best-captcha-alternatives|captcha-conversion-rate|open-source-captcha|mobile-form-bot-protection)\.md$/.test(path)) return "";
          if (/^guide\/alternatives\/(?!migrate-from-recaptcha)/.test(path)) return "";
          return html;
        },
      },
    },
    logo: "/logo.png",
    siteTitle: "Cap",

    editLink: {
      pattern: `${GITHUB_URL}/edit/main/docs/:path`,
      text: UI.root.editLink,
    },
    pageActions: PAGE_ACTIONS.root,
    docFooter: { prev: UI.root.prev, next: UI.root.next },
    lastUpdated: { text: UI.root.lastUpdated },

    nav: navFor("root"),

    sidebar: sidebarFor("root"),

    socialLinks: [
      { icon: "github", link: "https://github.com/tiagozip/cap" },
      { icon: "twitter", link: "https://x.com/tiagozip_" },
    ],

    footer: {
      message: "Licensed under Apache 2.0",
      copyright: "<a href='https://tiago.zip' target='_blank'>made by tiago.zip</a>",
    },
  },
  markdown: {
    theme: "catppuccin-mocha",
    config(md) {
      for (const kind of ["tip", "info", "warning", "danger"]) {
        const open = md.renderer.rules[`container_${kind}_open`];
        if (!open) continue;
        md.renderer.rules[`container_${kind}_open`] = (...args) =>
          open(...args).replace(`<p class="custom-block-title">${kind.toUpperCase()}</p>`, "");
      }
      const icons = new Map();
      const iconSvg = (name) => {
        if (!icons.has(name))
          icons.set(
            name,
            readFileSync(new URL(`../node_modules/@tabler/icons/icons/outline/${name}.svg`, import.meta.url), "utf8")
              .replace(/<!--[\s\S]*?-->/g, "")
              .replace(
                /<svg[^>]*>/,
                '<svg class="heading-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
              )
              .replace(/\s*\n\s*/g, ""),
          );
        return icons.get(name);
      };
      const headingOpen = md.renderer.rules.heading_open ?? ((tokens, i, options, env, self) => self.renderToken(tokens, i, options));
      md.renderer.rules.heading_open = (tokens, i, options, env, self) => {
        const token = tokens[i];
        const icon = token.attrGet("icon");
        if (icon) token.attrs = token.attrs.filter(([key]) => key !== "icon");
        const html = headingOpen(tokens, i, options, env, self);
        if (env.search) return html;
        if (icon) return `${html}${iconSvg(icon)}`;
        if (token.tag !== "h1") return html;
        const group = PAGE_GROUPS.get(env.relativePath);
        if (group && tokens[i + 1].content.toLowerCase().startsWith(group.toLowerCase())) return html;
        return group ? `${html}<span class="h1-crumb">${md.utils.escapeHtml(group)}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg></span>` : html;
      };
      const takeClass = (token, name) => {
        const classes = (token.attrGet("class") ?? "").split(" ").filter(Boolean);
        if (!classes.includes(name)) return false;
        const rest = classes.filter((c) => c !== name).join(" ");
        if (rest) token.attrSet("class", rest);
        else token.attrs = token.attrs.filter(([key]) => key !== "class");
        return true;
      };
      const html = (state, content) => Object.assign(new state.Token("html_block", "", 0), { content });
      md.core.ruler.push("ref_entries", (state) => {
        const { tokens } = state;
        const inserts = [];
        tokens.forEach((open, i) => {
          if (open.type !== "heading_open" || !takeClass(open, "ref")) return;
          const depth = Number(open.tag.slice(1));
          let end = i + 3;
          while (end < tokens.length && !(tokens[end].type === "heading_open" && Number(tokens[end].tag.slice(1)) <= depth)) end++;
          inserts.push([i, 0, '<details class="ref"><summary>'], [i + 3, 1, '</summary><div class="ref-body">\n'], [end, 2, "</div></details>\n"]);
        });
        inserts.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
        for (const [at, , content] of inserts) tokens.splice(at, 0, html(state, content));
      });
      const chevron = '<svg class="platform-go" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
      md.core.ruler.push("platform_cards", (state) => {
        const { tokens } = state;
        for (let i = tokens.length - 1; i >= 0; i--) {
          const open = tokens[i];
          if (open.type !== "bullet_list_open" || !takeClass(open, "platforms")) continue;
          let end = i + 1;
          while (!(tokens[end].type === "bullet_list_close" && tokens[end].level === open.level)) end++;
          const cards = tokens
            .slice(i, end)
            .filter((token) => token.type === "inline")
            .map(({ children }) => {
              const start = children.findIndex((child) => child.type === "link_open");
              const close = children.findIndex((child) => child.type === "link_close");
              const link = children[start];
              const icon = link.attrGet("icon");
              link.attrs = link.attrs.filter(([key]) => key !== "icon");
              const anchor = md.renderer.renderInline([link], state.md.options, state.env).replace(/^<a /, '<a class="platform" ');
              const title = md.renderer.renderInline(children.slice(start + 1, close), state.md.options, state.env);
              const note = md.renderer.renderInline(children.slice(close + 1), state.md.options, state.env).trim();
              const glyph = icon ? iconSvg(icon).replace('class="heading-icon"', 'class="platform-icon"') : "";
              return `${anchor}${glyph}<span class="platform-text"><span class="platform-title">${title}</span><span class="platform-note">${note}</span></span>${chevron}</a>`;
            });
          tokens.splice(i, end - i + 1, html(state, `<div class="platforms">${cards.join("")}</div>\n`));
        }
      });
      md.core.ruler.before("normalize", "widget_version", (state) => {
        state.src = state.src.replaceAll("cap-widget@<version>", `cap-widget@${WIDGET_VERSION}`);
      });
      articleMarkdown(md, { labelsFor: (path) => PAGE_ACTIONS[localeOf(path)] });
      const render = md.render;
      md.render = (src, env = {}) => {
        const html = render(src, env);
        const imports = Object.entries(PAGE_COMPONENTS)
          .filter(([tag]) => new RegExp(`<${tag}\\b`).test(html))
          .map(([tag, file]) => `import ${tag} from "/.vitepress/theme/components/${file}.vue";`)
          .join("\n");
        if (!imports || !env.sfcBlocks) return html;
        const { scriptSetup, scripts } = env.sfcBlocks;
        if (scriptSetup) scriptSetup.content = scriptSetup.content.replace(">", `>\n${imports}`);
        else scripts.push({ content: `<script setup>\n${imports}\n</script>` });
        return html;
      };
    },
    image: {
      lazyLoading: true,
    },
  },
  sitemap: {
    hostname: "https://trycap.dev",
    transformItems(items) {
      const excluded = [
        "guide/standalone.html",
        "guide/server.html",
        "guide/capd/usage.html",
        "guide/capd/installation.html",
        "guide/capd/migrate-v3-v4.html",
      ];
      const clean = (url) => url.replace(/\.html$/, "");
      return items
        .filter(
          (item) =>
            !item.url.includes("/public/") &&
            !excluded.some((path) => item.url.endsWith(path)),
        )
        .map((item) => ({
          ...item,
          url: clean(item.url),
          ...(item.links && { links: item.links.map((link) => ({ ...link, url: clean(link.url) })) }),
        }));
    },
  },
};
