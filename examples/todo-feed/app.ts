import "cap-widget";
import type { CapWidget } from "cap-widget";

type State = {
  email: string | null;
  todos: { id: string; text: string; done: boolean }[];
  users: { email: string; id: string; banned: boolean }[];
  fetches: { at: number; result: string; from: string }[];
  feedUrl: string;
};

const root = document.getElementById("root") as HTMLElement;
const { endpoint } = await fetch("/api/config").then((r) => r.json());

const call = async (method: string, path: string, body?: object) =>
  fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body && JSON.stringify(body),
  }).then((r) => r.json());

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

let state: State = await call("GET", "/api/state");
let verdict = "";

function renderAuth() {
  root.innerHTML = `
    <section>
      <h1>Todos</h1>
      <p class="muted">Sign in as alice@example.com or bob@example.com with password123, or create an account.</p>
      <form>
        <label>Email<input name="email" type="email" autocomplete="username" required /></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" minlength="8" required /></label>
        <cap-widget data-cap-api-endpoint="${esc(endpoint)}"></cap-widget>
        <p class="error" role="alert" hidden></p>
        <div class="row">
          <button type="submit" value="login">Sign in</button>
          <button type="submit" value="signup" class="secondary">Create account</button>
        </div>
      </form>
    </section>`;
  const form = root.querySelector("form") as HTMLFormElement;
  const widget = root.querySelector("cap-widget") as CapWidget;
  const error = root.querySelector(".error") as HTMLElement;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const path = (e.submitter as HTMLButtonElement).value;
    const data = Object.fromEntries(new FormData(form)) as Record<
      string,
      string
    >;
    for (const b of form.querySelectorAll("button")) b.disabled = true;
    try {
      const { token } = await widget.solve();
      const answer = await call("POST", `/api/${path}`, { ...data, token });
      if (answer.error) {
        error.textContent = answer.error;
        error.hidden = false;
        return;
      }
      verdict = answer.verdict;
      state = await call("GET", "/api/state");
      render();
    } catch {
      error.textContent = "The captcha couldn't finish, try again";
      error.hidden = false;
    } finally {
      widget.reset();
      for (const b of form.querySelectorAll("button")) b.disabled = false;
    }
  });
}

function renderApp() {
  root.innerHTML = `
    <section>
      <div class="row spread">
        <h1>Todos</h1>
        <button class="secondary" data-action="logout">Sign out</button>
      </div>
      <p class="muted">Signed in as ${esc(state.email ?? "")}. Cap answered ${esc(verdict || "allow")}.</p>
      <form class="row" data-form="todo">
        <label class="grow"><span class="sr-only">New todo</span><input name="text" placeholder="Add a todo" required /></label>
        <button type="submit">Add</button>
      </form>
      <ul class="list">
        ${
          state.todos
            .map(
              (t) => `<li class="item">
              <label class="check"><input type="checkbox" data-toggle="${t.id}" ${t.done ? "checked" : ""} /><span class="${t.done ? "done" : ""}">${esc(t.text)}</span></label>
              <button class="ghost" data-remove="${t.id}" aria-label="Delete ${esc(t.text)}">Delete</button>
            </li>`,
            )
            .join("") || `<li class="muted">Nothing to do yet.</li>`
        }
      </ul>
    </section>
    <section>
      <h2>Banned accounts</h2>
      <p class="muted">Banned IDs go into <a href="${esc(state.feedUrl)}">${esc(state.feedUrl)}</a>, which Cap pulls and blocks.</p>
      <ul class="list">
        ${state.users
          .map(
            (u) => `<li class="item">
              <span>${esc(u.email)}</span>
              <button class="${u.banned ? "secondary" : "danger"}" data-ban="${esc(u.email)}" data-banned="${u.banned ? "" : "1"}">${u.banned ? "Unban" : "Ban"}</button>
            </li>`,
          )
          .join("")}
      </ul>
    </section>
    <section>
      <div class="row spread">
        <h2>Feed requests</h2>
        <button class="ghost" data-action="refresh">Refresh</button>
      </div>
      <div class="row wrap">
        <button class="secondary" data-probe="none">Fetch without a signature</button>
        <button class="secondary" data-probe="forged">Fetch with a forged one</button>
        <button class="secondary" data-probe="replayed">Replay an old one</button>
      </div>
      <ul class="list">
        ${
          state.fetches
            .map(
              (f) => `<li class="item">
              <span class="${f.result === "ok" ? "ok" : "bad"}">${f.result === "ok" ? "Served" : `Refused, ${esc(f.result.toLowerCase())}`}</span>
              <span class="muted">${esc(f.from)} at ${time(f.at)}</span>
            </li>`,
            )
            .join("") ||
          `<li class="muted">No requests yet. Press Run now on the feed in Cap.</li>`
        }
      </ul>
    </section>`;
}

const render = () => (state.email ? renderApp() : renderAuth());

root.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest(
    "button, input[type=checkbox]",
  ) as HTMLElement | null;
  if (!el) return;
  const { action, remove, toggle, ban, banned, probe } = el.dataset;
  if (action === "logout") {
    await call("POST", "/api/logout");
    verdict = "";
    state = await call("GET", "/api/state");
  } else if (action === "refresh") state = await call("GET", "/api/state");
  else if (remove) state = await call("DELETE", `/api/todos/${remove}`);
  else if (toggle) state = await call("PATCH", `/api/todos/${toggle}`);
  else if (ban)
    state = await call("POST", "/api/ban", { email: ban, banned: !!banned });
  else if (probe) state = await call("POST", "/api/probe", { kind: probe });
  else return;
  render();
});

root.addEventListener("submit", async (e) => {
  const form = e.target as HTMLFormElement;
  if (form.dataset.form !== "todo") return;
  e.preventDefault();
  state = await call("POST", "/api/todos", {
    text: new FormData(form).get("text"),
  });
  render();
  (root.querySelector("input[name=text]") as HTMLInputElement)?.focus();
});

render();
