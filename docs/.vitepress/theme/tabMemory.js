import { nextTick, ref } from "vue";

const KEY = "cap-tabs";
const LIMIT = 16;

export const chosen = ref([]);

const normalize = (label) => label.trim().toLowerCase().replace(/\.js$/, "");

export const loadChosen = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(saved)) chosen.value = saved.filter((label) => typeof label === "string");
  } catch {}
};

export const preferred = (labels) => {
  const names = labels.map(normalize);
  const label = chosen.value.find((name) => names.includes(name));
  return label === undefined ? -1 : names.indexOf(label);
};

const showGroup = (tabs) => {
  const labels = [...tabs.querySelectorAll("label")];
  const index = preferred(labels.map(({ textContent }) => textContent));
  const input = tabs.querySelectorAll("input")[index];
  const blocks = tabs.parentElement.querySelector(".blocks");
  if (!input || !blocks || blocks.children[index]?.classList.contains("active")) return;
  input.checked = true;
  for (const [i, block] of [...blocks.children].entries()) block.classList.toggle("active", i === index);
};

export const restoreGroups = () => {
  for (const tabs of document.querySelectorAll(".vp-code-group .tabs:not([data-restored])")) {
    tabs.dataset.restored = "";
    showGroup(tabs);
  }
};

export const choose = async (label, bar) => {
  const { top } = bar.getBoundingClientRect();
  const name = normalize(label);
  chosen.value = [name, ...chosen.value.filter((other) => other !== name)].slice(0, LIMIT);
  try {
    localStorage.setItem(KEY, JSON.stringify(chosen.value));
  } catch {}
  for (const tabs of document.querySelectorAll(".vp-code-group .tabs")) if (tabs !== bar) showGroup(tabs);
  await nextTick();
  const moved = bar.getBoundingClientRect().top - top;
  if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: "instant" });
};
