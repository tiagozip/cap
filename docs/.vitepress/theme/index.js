import DefaultTheme from "vitepress/theme";
import { h } from "vue";
import DashboardDemo from "./components/DashboardDemo.vue";
import DocShot from "./components/DocShot.vue";
import DemoVerdict from "./components/DemoVerdict.vue";
import DocRail from "./components/DocRail.vue";
import GithubStars from "./components/GithubStars.vue";
import NotFound from "./components/NotFound.vue";
import SidebarLinks from "./components/SidebarLinks.vue";
import Tabs from "./components/Tabs.vue";
import { placeAll, watchCodeGroups } from "./codeGroups.js";
import { holdTarget, revealEntry, watchHeadingLinks } from "./headingLinks.js";
import { morphSearch } from "./searchMorph.js";
import { watchSidebarMotion } from "./sidebarMotion.js";
import { loadChosen } from "./tabMemory.js";
import "./style.css";

/** @type {import('vitepress').Theme} */
export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      "not-found": () => h(NotFound),
      "nav-bar-content-after": () => h(GithubStars),
      "layout-bottom": () => h(DemoVerdict),
      "sidebar-nav-after": () => h(SidebarLinks),
      "aside-outline-after": () => h(DocRail),
    }),
  enhanceApp({ app, router, siteData }) {
    if (typeof window !== "undefined") {
      const known = Object.keys(siteData.value.locales).filter((k) => k !== "root");
      const remember = (path) => {
        const seg = path.split("/")[1];
        try {
          localStorage.setItem("cap-locale", known.includes(seg) ? seg : "root");
        } catch {}
      };
      remember(location.pathname);
      let returning = false;
      window.addEventListener("popstate", ({ state }) => {
        if (state) returning = true;
      });
      router.onAfterRouteChange = (href) => {
        remember(new URL(href, location.origin).pathname);
        placeAll();
        requestAnimationFrame(() => {
          revealEntry();
          if (!returning) holdTarget();
          returning = false;
        });
      };
      loadChosen();
      watchCodeGroups();
      morphSearch();
      watchHeadingLinks();
      watchSidebarMotion();
    }

    app.component("Tabs", Tabs);
    app.component("DashboardDemo", DashboardDemo);
    app.component("DocShot", DocShot);
  },
};
