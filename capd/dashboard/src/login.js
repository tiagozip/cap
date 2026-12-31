import { mount } from "svelte";
import "./app.css";
import "./lib/ui.svelte.js";
import { tellView } from "./lib/view-cookie.js";
import Login from "./views/login/Login.svelte";

tellView();

const start = async () => {
  const people = window.CAP_PAGE?.signIn?.userMethods;
  const Methods = people
    ? (await import("./views/login/Methods.svelte")).default
    : null;
  mount(Login, { target: document.getElementById("app"), props: { Methods } });
};

start();
