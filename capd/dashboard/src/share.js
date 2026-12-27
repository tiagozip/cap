import { mount } from "svelte";
import "./app.css";
import "./lib/ui.svelte.js";
import { reloadAfterUpgrade } from "./lib/upgraded.js";
import Share from "./views/share/Share.svelte";

reloadAfterUpgrade(import.meta.url);
mount(Share, { target: document.getElementById("app") });
