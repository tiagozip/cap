import DefaultTheme from "vitepress/theme";
import { h } from "vue";
import Benchmark from "./components/Benchmark.vue";
import Compliance from "./components/Compliance.vue";
import DashboardDemo from "./components/DashboardDemo.vue";
import DocShot from "./components/DocShot.vue";
import PolicyBuilder from "./components/PolicyBuilder.vue";
import InstrumentationFlow from "./components/InstrumentationFlow.vue";
import Demo from "./components/Demo.vue";
import DemoReply from "./components/DemoReply.vue";
import DemoTabs from "./components/DemoTabs.vue";
import DemoVerdict from "./components/DemoVerdict.vue";
import GithubStars from "./components/GithubStars.vue";
import HomeV2 from "./components/HomeV2.vue";
import SidebarLinks from "./components/SidebarLinks.vue";
import Tabs from "./components/Tabs.vue";
import { placeAll, watchCodeGroups } from "./codeGroups.js";
import TroubleshootCheck from "./components/TroubleshootCheck.vue";
import { revealEntry, watchHeadingLinks } from "./headingLinks.js";
import { morphSearch } from "./searchMorph.js";
import { watchSidebarMotion } from "./sidebarMotion.js";
import "./style.css";

/** @type {import('vitepress').Theme} */
export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      "nav-bar-content-after": () => h(GithubStars),
      "layout-bottom": () => h(DemoVerdict),
      "sidebar-nav-after": () => h(SidebarLinks),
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
      router.onAfterRouteChange = (href) => {
        remember(new URL(href, location.origin).pathname);
        placeAll();
        requestAnimationFrame(revealEntry);
      };
      watchCodeGroups();
      morphSearch();
      watchHeadingLinks();
      watchSidebarMotion();
    }

    app.component("Benchmark", Benchmark);
    app.component("Tabs", Tabs);
    app.component("Compliance", Compliance);
    app.component("DashboardDemo", DashboardDemo);
    app.component("DocShot", DocShot);
    app.component("PolicyBuilder", PolicyBuilder);
    app.component("InstrumentationFlow", InstrumentationFlow);
    app.component("Demo", Demo);
    app.component("DemoReply", DemoReply);
    app.component("DemoTabs", DemoTabs);
    app.component("HomeV2", HomeV2);
    app.component("TroubleshootCheck", TroubleshootCheck);
  },
};
