import { mount } from "svelte";
import "./app.css";
import "./lib/ui.svelte.js";
import { tellView } from "./lib/view-cookie.js";
import Login from "./views/login/Login.svelte";

tellView();
mount(Login, { target: document.getElementById("app") });
