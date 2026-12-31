const STYLE = `
:root{color-scheme:light dark;--bg:#fafafa;--card:#fff;--ink:#0a0a0a;--soft:#737373;--line:#e5e5e5}
@media (prefers-color-scheme:dark){:root{--bg:#18181b;--card:#0a0a0a;--ink:#fafafa;--soft:#a1a1a1;--line:#ffffff1a}}
*{box-sizing:border-box;margin:0}
body{display:grid;min-height:100dvh;place-items:center;padding:3rem 1rem;background:var(--bg);color:var(--ink);font:14px/1.5 "IBM Plex Sans",system-ui,sans-serif;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
main{width:100%;max-width:24rem;padding:2rem 1.5rem 1.75rem;border:1px solid var(--line);border-radius:24px;background:var(--card);text-align:center}
img{display:block;margin:0 auto 1rem}
h1{font-size:18px;font-weight:600;line-height:1.4;text-wrap:balance}
p{margin-top:.25rem;color:var(--soft);text-wrap:pretty}
a{display:inline-block;margin-top:1.25rem;padding:.375rem .875rem;border:1px solid var(--line);border-radius:10px;color:inherit;font-weight:500;text-decoration:none}
a:focus-visible{outline:2px solid #3b82f6;outline-offset:2px}
@media (hover:hover){a:hover{background:var(--bg)}}
`;

const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

export const noticePage = (set, { title, text, path, home = false }) => {
  const root = "../".repeat(Math.max(0, path.split("/").length - 2)) || "./";
  set.headers["content-type"] = "text/html; charset=utf-8";
  set.headers["content-security-policy"] =
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  set.headers["x-robots-tag"] = "noindex";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} – Cap</title><style>${STYLE}</style></head><body><main><img src="${root}public/logo-small.webp" alt="Cap" width="40" height="40"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${home ? `<a href="${root}">Open the dashboard</a>` : ""}</main></body></html>`;
};
