import { mount } from "svelte";
import "./app.css";
import "./lib/ui.svelte.js";
import { tellView } from "./lib/view-cookie.js";
import Login from "./views/login/Login.svelte";

tellView();

const start = async () => {
  const people =
    window.CAP_PAGE?.signIn &&
    (window.CAP_PAGE.signIn.userMethods ||
      /\/(link|join)$/.test(location.pathname));
  const Methods = people
    ? (await import("./views/login/Methods.svelte")).default
    : null;
  const Blocked = window.CAP_PAGE?.signIn?.proxyOnly
    ? (await import("./views/login/Step.svelte")).default
    : null;
  mount(Login, {
    target: document.getElementById("app"),
    props: { Methods, Blocked },
  });
};

start();
