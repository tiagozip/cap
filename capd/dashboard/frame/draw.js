(() => {
  const PAGES = [
    "activity",
    "events",
    "bots",
    "accounts",
    "users",
    "devices",
    "ips",
    "signals",
  ];
  const HOLD_MS = 350;
  const root = document.documentElement;
  root.dataset.holding = "";
  const release = setTimeout(() => delete root.dataset.holding, 4000);
  try {
    const build = document.querySelector("script[type=module]")?.src;
    const styled = document.querySelector("link[rel=stylesheet]");
    const here = () =>
      location.hash.startsWith("#/")
        ? location.hash.slice(2)
        : `${location.pathname.slice(new URL(document.baseURI).pathname.length)}${location.search}`;
    const pageAt = (path) => {
      const [view, key, tab = "activity", ...more] = path
        .split("?")[0]
        .split("/");
      const siteKey = view ? key : localStorage.getItem("cap_last_key");
      if ((view && view !== "keys") || more.length) return null;
      if (path.includes("?") || !PAGES.includes(tab)) return null;
      return { siteKey, tab, name: `cap_frame_${tab}` };
    };
    const sign = (place, size) =>
      JSON.stringify([
        build,
        place,
        size,
        root.classList.contains("dark"),
        root.dataset.flag,
        ...[
          "cap_sidebar",
          "cap_sidebar_accounts",
          "cap_sidebar_width",
          "cap_overview_range",
          "cap_overview_compare",
          "cap_events_view",
          "cap_events_dense",
        ].map((name) => localStorage.getItem(name)),
      ]);
    const page = pageAt(here());
    const signs = {
      page: (siteKey) => sign(siteKey, innerWidth < 768),
      picture: () => sign(here(), `${innerWidth}x${innerHeight}`),
    };
    const sheets = [...document.styleSheets];
    window.CAP_FRAME = { ...page, signs, sheets, styled: !!styled };
    if (!build) return;

    const keep = (store, name, mine) => {
      const kept = JSON.parse(store.getItem(name));
      return kept?.sign === mine ? kept.html : null;
    };
    const picture = keep(sessionStorage, "cap_frame_picture", signs.picture());
    const put = (html) => {
      const frame = document.createElement("div");
      frame.id = "cap-frame";
      frame.inert = true;
      frame.ariaHidden = "true";
      frame.style.cssText =
        "position:fixed;inset:0;z-index:60;pointer-events:none";
      frame.innerHTML = html;
      document.body.append(frame);
      return frame;
    };
    let drawn = false;
    if (picture) {
      put(picture);
      return;
    }

    const drawShell = () => {
      if (!styled) return;
      const known =
        page && keep(localStorage, page.name, signs.page(page.siteKey));
      if (known) return put(known);
      const fits =
        page?.tab === "activity" &&
        innerWidth >= 768 &&
        localStorage.getItem("cap_sidebar") !== "0";
      if (!fits) return;
      const frame = put(document.getElementById("cap-shell").innerHTML);
      frame.dataset.first = "";
      const width = Number.parseFloat(
        localStorage.getItem("cap_sidebar_width"),
      );
      if (Number.isFinite(width))
        frame
          .querySelector("[data-slot=sidebar-wrapper]")
          .style.setProperty(
            "--sidebar-width",
            `min(${Math.min(360, Math.max(200, Math.round(width)))}px, max(200px, 40vw))`,
          );
      frame.querySelector(
        "[data-slot=sidebar-header] [aria-haspopup=menu]",
      ).style.visibility = "hidden";
      const nav = JSON.parse(localStorage.getItem("cap_nav"));
      const mine = nav?.keys.find((k) => k.siteKey === page.siteKey);
      const list = frame.querySelector("#sb-accounts");
      if (!mine)
        list.closest("[data-slot=sidebar-group]").style.visibility = "hidden";
      else if (!mine.accounts) {
        list.previousElementSibling.remove();
        list.remove();
      } else if (localStorage.getItem("cap_sidebar_accounts") === "0") {
        list.classList.remove("open");
        list.previousElementSibling
          .querySelector(".sb-caret")
          .classList.add("sb-caret-closed");
      }
    };
    const shell = () => {
      if (drawn || !("holding" in root.dataset)) return;
      drawn = true;
      try {
        drawShell();
      } catch {}
    };
    window.CAP_FRAME.show = (width) => {
      const live = document.getElementById("cap-live");
      live.remove();
      if (!("holding" in root.dataset) || innerWidth < 768 !== width < 768)
        return;
      drawn = true;
      document.getElementById("cap-frame")?.remove();
      put("").append(live.content);
    };
    setTimeout(shell, HOLD_MS);
    addEventListener("pagereveal", (e) => e.viewTransition && shell());
  } catch {
    clearTimeout(release);
    delete root.dataset.holding;
  }
})();
