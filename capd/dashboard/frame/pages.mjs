const A = "views/accounts";
const VIEWS = {
  activity: "views/activity/Activity",
  events: "views/events/Events",
  bots: "views/bots/Bots",
  gate: "views/gate/Gate",
  accounts: `${A}/Accounts`,
  users: `${A}/Directory`,
  devices: `${A}/Directory`,
  ips: `${A}/Directory`,
  networks: `${A}/Groups`,
  countries: `${A}/Groups`,
  browsers: `${A}/Groups`,
  systems: `${A}/Groups`,
  domains: `${A}/Groups`,
  endings: `${A}/Groups`,
  clusters: `${A}/Clusters`,
  review: `${A}/Review`,
  lists: `${A}/ListsIndex`,
  protection: "views/protection/Protection",
  configuration: "views/config/Configuration",
  project: "views/config/Configuration",
  "account-settings": "views/config/AccountSettings",
  signals: "views/config/AccountSettings",
  audit: "views/audit/Audit",
  settings: "views/settings/Settings",
  "users/": `${A}/UserProfile`,
  "devices/": `${A}/DeviceProfile`,
  "ips/": `${A}/IpProfile`,
  "clusters/": `${A}/ClusterDetail`,
  "signals/": `${A}/SignalDetail`,
  "lists/": `${A}/ListDetail`,
};

const closure = (bundle, start) => {
  const files = new Set();
  const visit = (name) => {
    const chunk = bundle[name];
    if (!chunk || files.has(name)) return;
    files.add(name);
    for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
    for (const next of chunk.imports ?? []) visit(next);
  };
  visit(start);
  return files;
};

export const pageFiles = (bundle) => {
  const chunks = Object.values(bundle).filter((c) => c.type === "chunk");
  const entry = chunks.find((c) => c.isEntry && c.name === "index");
  const shared = closure(bundle, entry.fileName);
  const names = [];
  const pages = {};
  for (const [page, view] of Object.entries(VIEWS)) {
    const chunk = chunks.find((c) =>
      c.facadeModuleId?.endsWith(`/dashboard/src/${view}.svelte`),
    );
    if (!chunk) throw new Error(`No chunk for ${view}`);
    pages[page] = [...closure(bundle, chunk.fileName)]
      .filter((file) => !shared.has(file))
      .map((file) => {
        const name = file.replace("assets/", "");
        if (!names.includes(name)) names.push(name);
        return names.indexOf(name);
      });
  }
  return { names, pages };
};

export const loadPage = ({ names, pages }) =>
  `(()=>{const folder="./assets/",names=${JSON.stringify(names)},pages=${JSON.stringify(pages)};const at=location.hash.startsWith("#/")?location.hash.slice(2):location.pathname.slice(new URL(document.baseURI).pathname.length);const[view,,tab,id]=at.split("?")[0].split("/");const page=!view?"activity":view==="keys"?(tab||"activity")+(id?"/":""):view;for(const i of pages[page]??[]){const link=document.createElement("link");const style=names[i].endsWith(".css");link.rel=style?"stylesheet":"modulepreload";if(style)link.setAttribute("blocking","render");link.href=folder+names[i];document.head.append(link)}})()`;
