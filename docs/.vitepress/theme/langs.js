import { useData } from "vitepress";
import { computed } from "vue";

export function useLangs({ correspondingLink = false } = {}) {
  const { site, localeIndex, page, hash } = useData();
  const homeOf = (key) => (key === "root" ? "/" : `/${key}/`);
  const currentLang = computed(() => ({
    label: site.value.locales[localeIndex.value]?.label,
    link: homeOf(localeIndex.value),
  }));
  const linkTo = (key) => {
    if (!correspondingLink || page.value.isNotFound) return homeOf(key);
    const fallback = page.value.elsewhere?.[key];
    if (fallback) return fallback;
    const path = page.value.relativePath
      .slice(currentLang.value.link.length - 1)
      .replace(/(^|\/)index\.md$/, "$1")
      .replace(/\.md$/, site.value.cleanUrls ? "" : ".html");
    return `${homeOf(key)}${path}${hash.value}`;
  };
  const localeLinks = computed(() =>
    Object.entries(site.value.locales)
      .filter(([key]) => key !== localeIndex.value)
      .map(([key, { label }]) => ({ text: label, link: linkTo(key) })),
  );
  return { localeLinks, currentLang };
}
