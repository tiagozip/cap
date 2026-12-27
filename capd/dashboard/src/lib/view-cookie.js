const KEPT = {
  r: "cap_overview_range",
  c: "cap_overview_compare",
  s: "cap_sidebar",
  a: "cap_sidebar_accounts",
  p: "cap_sidebar_width",
  v: "cap_events_view",
  n: "cap_events_dense",
  k: "cap_events_columns",
};

const write = () => {
  try {
    const view = new URLSearchParams({
      w: innerWidth,
      d: devicePixelRatio,
      z: Intl.DateTimeFormat().resolvedOptions().timeZone,
      l: navigator.languages.slice(0, 4).join(),
    });
    for (const [name, key] of Object.entries(KEPT)) {
      const value = localStorage.getItem(key);
      if (value) view.set(name, value);
    }
    if (localStorage.getItem("cap_flag")) view.set("f", 1);
    const root = new URL(document.baseURI).pathname;
    document.cookie = `cap_view=${encodeURIComponent(view)}; path=${root}; max-age=31536000; samesite=strict`;
  } catch {}
};

export const tellView = () => {
  write();
  addEventListener("pagehide", write);
};
