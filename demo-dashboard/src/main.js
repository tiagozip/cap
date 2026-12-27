import { mount } from "svelte";
import "./main.css";
import App from "../../capd/dashboard/src/App.svelte";

if (!location.hash && !new URLSearchParams(location.search).has("empty"))
  history.replaceState(null, "", "#/keys/c4f1a9e27b/activity");

localStorage.setItem(
  "cap_auth",
  JSON.stringify({ token: "demo", hash: "7be1f04c92da63" }),
);

mount(App, { target: document.getElementById("app") });
