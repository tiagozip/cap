import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";
import { reloadAfterUpgrade } from "./lib/upgraded.js";
import { tellView } from "./lib/view-cookie.js";

await window.CAP_FIRST?.drawn;
reloadAfterUpgrade(import.meta.url);
tellView();
mount(App, { target: document.getElementById("app") });
