import { useData } from "vitepress";
import { computed, onBeforeUnmount, ref } from "vue";

const load = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  return (await res.text()).replace(/^---\n[\s\S]*?\n---\n+/, "");
};

export const usePageMarkdown = () => {
  const { page, theme } = useData();
  const status = ref("");
  const url = computed(() => (import.meta.env.DEV ? page.value.markdown && `/${page.value.relativePath}` : page.value.markdown));
  const label = computed(() => {
    const { copy, copied, failed } = theme.value.pageActions;
    return status.value === "ok" ? copied : status.value === "fail" ? failed : copy;
  });

  let timer = 0;
  const copy = async () => {
    clearTimeout(timer);
    try {
      const text = load(url.value);
      if (typeof ClipboardItem === "undefined") await navigator.clipboard.writeText(await text);
      else {
        const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
      }
      status.value = "ok";
    } catch {
      status.value = "fail";
    }
    timer = setTimeout(() => (status.value = ""), 1600);
  };
  onBeforeUnmount(() => clearTimeout(timer));

  return { url, status, label, copy };
};
