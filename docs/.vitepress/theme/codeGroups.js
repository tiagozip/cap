import { createApp, h, ref } from "vue";
import CopyCheck from "./components/CopyCheck.vue";
import { shine } from "./copyShine.js";
import { placeRowLinks } from "./rowLinks.js";
import { choose, restoreGroups } from "./tabMemory.js";

const place = (tabs) => {
  const label = tabs.querySelector("input:checked + label");
  if (!label) return;
  let indicator = tabs.querySelector(".cg-indicator");
  if (!indicator) {
    indicator = document.createElement("span");
    indicator.className = "cg-indicator";
    tabs.append(indicator);
  }
  indicator.style.width = `${label.offsetWidth - 16}px`;
  indicator.style.transform = `translateX(${label.offsetLeft + 8}px)`;
};

let icons = 0;

const morphCopy = (button) => {
  button.dataset.morph = "";
  const copied = ref(false);
  const host = document.createElement("span");
  host.className = "copy-morph";
  button.append(host);
  const icon = createApp({ render: () => h(CopyCheck, { copied: copied.value, size: 16, strokeWidth: 1.6 }) });
  icon.config.idPrefix = `copy-${icons++}`;
  icon.mount(host);
  new MutationObserver(() => {
    const now = button.classList.contains("copied");
    if (now && !copied.value) shine(button.parentElement);
    copied.value = now;
  }).observe(button, { attributes: true, attributeFilter: ["class"] });
};

const PROMPT = /^\$ /;

const commands = (block) => {
  const lines = [...block.querySelectorAll("pre code > .line")];
  if (!lines.some((line) => PROMPT.test(line.textContent))) return null;
  let continued = false;
  return lines.filter((line) => {
    const keep = continued || PROMPT.test(line.textContent);
    continued = keep && line.textContent.trimEnd().endsWith("\\");
    return keep;
  });
};

const markOutput = (block) => {
  block.dataset.prompt = "";
  const lines = commands(block);
  if (!lines) return;
  const keep = new Set(lines);
  for (const line of block.querySelectorAll("pre code > .line")) line.classList.toggle("output", !keep.has(line));
};

const copied = new WeakMap();

export const placeAll = () => {
  restoreGroups();
  for (const tabs of document.querySelectorAll(".vp-code-group .tabs")) place(tabs);
  for (const block of document.querySelectorAll(".vp-doc div[class*='language-']:not([data-prompt])")) markOutput(block);
  for (const button of document.querySelectorAll(".vp-doc [class*='language-'] > button.copy:not([data-morph])"))
    morphCopy(button);
  placeRowLinks();
};

export const watchCodeGroups = () => {
  document.addEventListener(
    "click",
    (event) => {
      const button = event.target.closest?.(".vp-doc [class*='language-'] > button.copy");
      const lines = button && commands(button.parentElement);
      if (!lines) return;
      event.stopImmediatePropagation();
      const text = lines.map((line) => line.textContent.replace(PROMPT, "")).join("\n").trim();
      navigator.clipboard.writeText(text).then(() => {
        button.classList.add("copied");
        clearTimeout(copied.get(button));
        copied.set(
          button,
          setTimeout(() => {
            button.classList.remove("copied");
            button.blur();
          }, 2000),
        );
      });
    },
    true,
  );
  document.addEventListener(
    "change",
    (event) => {
      const tabs = event.target.closest?.(".vp-code-group .tabs");
      if (!tabs) return;
      tabs.parentElement.classList.add("touched");
      const label = tabs.querySelector("input:checked + label")?.textContent;
      if (label) choose(label, tabs).then(placeAll);
      requestAnimationFrame(() => {
        place(tabs);
        tabs.querySelector("input:checked + label")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    },
    true,
  );
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      placeAll();
    });
  };
  const placed = "[class*='language-'], tr[id], code[id]";
  new MutationObserver((records) => {
    const added = records.flatMap(({ addedNodes }) => [...addedNodes]);
    if (added.some((node) => node.nodeType === 1 && (node.matches(placed) || node.querySelector(placed)))) schedule();
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", schedule);
  document.fonts?.ready.then(schedule);
  schedule();
};
