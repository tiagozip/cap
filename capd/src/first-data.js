import { constants, createGzip } from "node:zlib";
import { db } from "#db";
import { liveFrame, viewOf } from "#live-frame";
import { runtime } from "#platform";
import { getClientIp, sentFrom } from "./events/context.js";
import { firstVisit, pageAt, startOf } from "./first-visit.js";
import { personScope } from "./people/access.js";
import { getPerson } from "./people/store.js";
import { tokenId } from "./secret-hash.js";

const TOKEN = /^[0-9a-f]{60}$/;
const LONGEST = 2_000_000;

const inScript = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");

const sessionOf = async (token) => {
  if (!TOKEN.test(token ?? "")) return null;
  const hash = tokenId(token);
  try {
    const session = JSON.parse(await db.get(`session:${hash}`));
    return session?.expires > Date.now()
      ? { token, hash, person: session.person }
      : null;
  } catch {
    return null;
  }
};

const announce = (paths, hash, home) =>
  `(()=>{const answers=new Map();for(const path of ${inScript(paths)}){let give;const answer=new Promise((done)=>{give=done});answers.set(path,{answer,give})}let draw;const drawn=new Promise((done)=>{draw=done});window.CAP_FIRST={hash:${inScript(hash)},home:${inScript(home)},answers,drawn,draw,give:(path,text)=>answers.get(path).give(text)};addEventListener("DOMContentLoaded",()=>{for(const{give}of answers.values())give(null)})})()`;

const ask = async (app, request, server, session, path) => {
  try {
    const headers = new Headers(request.headers);
    for (const name of ["accept-encoding", "cookie", "if-none-match", "range"])
      headers.delete(name);
    headers.set(
      "authorization",
      `Bearer ${btoa(JSON.stringify({ token: session.token, hash: session.hash }))}`,
    );
    const inner = new Request(new URL(`/server${path}`, request.url), {
      headers,
    });
    sentFrom(inner, getClientIp(request, server));
    const res = await app.handle(inner);
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > LONGEST ? null : text;
  } catch {
    return null;
  }
};

const packed = (request) =>
  runtime === "bun" &&
  !!request.headers.get("accept-encoding")?.includes("gzip");

const openKeys = async (id) => {
  const person = id && (await getPerson(id));
  const scope = person && (await personScope(person));
  if (!scope) return db.smembers("keys");
  return scope.siteKeys.filter((sk) => scope.keyAccess.get(sk).events);
};

const homeKey = async (last, person) => {
  const keys = await openKeys(person);
  if (keys.includes(last)) return last;
  const made = await Promise.all(
    keys.map((sk) => db.hget(`key:${sk}`, "created")),
  );
  let newest = 0;
  for (const i of keys.keys())
    if (Number(made[i]) > Number(made[newest])) newest = i;
  return keys[newest] ?? null;
};

const firstPaths = async (request, cookie, view, person) => {
  const url = new URL(request.url);
  const home =
    url.pathname === "/" && !url.search
      ? await homeKey(cookie.cap_last?.value, person).catch(() => null)
      : null;
  const page = pageAt(
    home ? `/keys/${home}/activity` : url.pathname,
    url.search,
  );
  const tab = page?.name.slice(4);
  const overview = view && tab === "activity";
  const own = String(cookie.cap_own?.value ?? "").split(".");
  const start = startOf(page);
  const known = new Set(start);
  const rest =
    page && (overview || !own.includes(page.name))
      ? [
          ...firstVisit(page, request.headers.get("host") ?? url.host),
          ...(tab === "review"
            ? []
            : [`/keys/${page.siteKey}/review?range=all&limit=0`]),
        ]
      : [];
  const wanted = overview
    ? rest.map((path) => path.replace("range=7d", `range=${view.range}`))
    : rest;
  return {
    home,
    start,
    rest: [...new Set(wanted)].filter((path) => !known.has(path)),
    drawn: view && rest.length ? { siteKey: page.siteKey, tab } : null,
  };
};

export const withFirstData = async (
  html,
  { app, request, server, cookie, set, nonce },
) => {
  const session = await sessionOf(cookie.cap_session?.value);
  if (!session) return html;
  const view = viewOf(cookie.cap_view?.value);
  const { home, start, rest, drawn } = await firstPaths(
    request,
    cookie,
    view,
    session.person,
  );
  const paths = [...start, ...rest];
  const script = (code) => `<script nonce="${nonce}">${code}</script>`;
  const end = html.lastIndexOf("</body>");
  const top = html
    .slice(0, end)
    .replace(
      "<head>",
      () => `<head>${script(announce(paths, session.hash, home))}`,
    )
    .replace(
      /<script ([^>]*)type="module"/,
      (_, rest) => `<script async ${rest}type="module"`,
    );
  set.headers["cache-control"] = "private, no-store";
  set.headers.vary = "Cookie, Accept-Encoding";

  let gone = false;
  const encoder = new TextEncoder();
  const zip = packed(request) ? createGzip({ level: 1 }) : null;
  if (zip) set.headers["content-encoding"] = "gzip";
  const body = new ReadableStream({
    async start(controller) {
      const push = (bytes) => {
        if (!gone) controller.enqueue(bytes);
      };
      zip?.on("data", push);
      const send = (text) => {
        if (gone) return;
        if (!zip) return push(encoder.encode(text));
        zip.write(text);
        zip.flush(constants.Z_SYNC_FLUSH);
      };
      send(`${top}${script("CAP_FIRST.draw()")}`);
      const asked = new Map(
        paths.map((path) => [path, ask(app, request, server, session, path)]),
      );
      const answers = paths.map(async (path) => {
        const text = await asked.get(path);
        send(script(`CAP_FIRST.give(${inScript(path)},${inScript(text)})`));
      });
      const picture =
        drawn &&
        liveFrame(drawn, view, paths, (path) => asked.get(path)).then(
          (frame) => {
            if (!frame) return;
            const logo = html.match(
              /<link rel="icon"[^>]* href="([^"]+)"/,
            )?.[1];
            send(
              `<template id="cap-live">${frame.replace(/src="[^"]*logo-small[^"]*"/g, `src="${logo}"`).replaceAll('src="/assets/', 'src="./public/dist/assets/')}</template>${script(`window.CAP_FRAME?.show?.(${view.width})`)}`,
            );
          },
        );
      await Promise.all([picture, ...answers]);
      const close = () => {
        if (!gone) controller.close();
      };
      if (!zip) {
        send(html.slice(end));
        return close();
      }
      zip.on("end", close);
      zip.end(html.slice(end));
    },
    cancel() {
      gone = true;
      zip?.destroy();
    },
  });
  return new Response(body, { headers: set.headers });
};
