import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setIpLists } from "./ipintel.js";
import { narrowRange } from "./policy/ip.js";
import { fetchOwnList } from "./policy/lists.js";
import { getServerSettings } from "./server-settings.js";

const X4B = "https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output";
const HOUR = 3_600_000;
const MAX_BYTES = 20_000_000;

export const IP_LISTS = [
  {
    id: "vpn-ipv4",
    kind: "vpn",
    url: `${X4B}/vpn/ipv4.txt`,
    least: 1000,
  },
  {
    id: "vpn-ipv6",
    kind: "vpn",
    url: `${X4B}/vpn/ipv6.txt`,
    least: 50,
  },
  {
    id: "datacenter-ipv4",
    kind: "datacenter",
    url: `${X4B}/datacenter/ipv4.txt`,
    least: 5000,
  },
  {
    id: "datacenter-ipv6",
    kind: "datacenter",
    url: `${X4B}/datacenter/ipv6.txt`,
    least: 500,
  },
  {
    id: "tor",
    kind: "tor",
    url: "https://check.torproject.org/torbulkexitlist",
    least: 100,
  },
];

const OWN = {
  vpn: "vpnListUrl",
  datacenter: "datacenterListUrl",
  tor: "torListUrl",
};
const OWN_FILE = /^(vpn|datacenter|tor)-own-[0-9a-f]{16}\.txt$/;
export const IP_LIST_URLS = Object.values(OWN);

const ownList = (kind, url) => ({
  id: `${kind}-own-${createHash("sha256").update(url).digest("hex").slice(0, 16)}`,
  kind,
  url,
  own: true,
  least: 1,
});

const currentLists = () => {
  const settings = getServerSettings();
  return [
    ...IP_LISTS.filter(({ kind }) => !settings[OWN[kind]]),
    ...Object.entries(OWN)
      .filter(([, field]) => settings[field])
      .map(([kind, field]) => ownList(kind, settings[field])),
  ];
};

const held = new Map();
let loaded = "";
let running = Promise.resolve();

const linesOf = (text) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && narrowRange(l));

const apply = () =>
  setIpLists(
    currentLists().flatMap(({ id, kind }) =>
      (held.get(id)?.lines ?? []).map((line) => [kind, line]),
    ),
  );

const readSaved = ({ id, least }, path) => {
  if (!existsSync(path)) return null;
  const at = statSync(path).mtimeMs;
  if (held.get(id)?.at >= at) return null;
  const lines = linesOf(readFileSync(path, "utf8"));
  return lines.length >= least ? { at, lines } : null;
};

const download = async ({ url, least, own }) => {
  const { host } = new URL(url);
  const res = await (own
    ? fetchOwnList(url)
    : fetch(url, { signal: AbortSignal.timeout(30_000) }));
  if (!res.ok) throw new Error(`${host} answered ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error(`${host} sent too much`);
  const lines = linesOf(text);
  if (lines.length < least)
    throw new Error(
      own
        ? `${host} sent no IP addresses or ranges`
        : `the list from ${host} looks truncated`,
    );
  return { at: Date.now(), lines };
};

const save = (path, lines) => {
  try {
    const part = `${path}.part`;
    writeFileSync(part, `${lines.join("\n")}\n`);
    renameSync(part, path);
  } catch {}
};

const dropUnused = (dir, lists) => {
  const used = new Set(lists.map((l) => l.id));
  for (const id of held.keys()) if (!used.has(id)) held.delete(id);
  for (const file of readdirSync(dir))
    if (OWN_FILE.test(file) && !used.has(file.slice(0, -4)))
      rmSync(join(dir, file), { force: true });
};

export const checkIpList = async (field, url) => {
  const kind = Object.keys(OWN).find((k) => OWN[k] === field);
  await download(ownList(kind, url));
};

async function refresh(dir) {
  if (!getServerSettings().ipListUpdates) {
    if (held.size) {
      held.clear();
      apply();
    }
    return 0;
  }
  const lists = currentLists();
  const before = loaded;
  loaded = lists.map((l) => l.id).join();
  try {
    mkdirSync(dir, { recursive: true });
    dropUnused(dir, lists);
  } catch {}
  const maxAge = getServerSettings().ipListHours * HOUR;
  const results = await Promise.all(
    lists.map(async (list) => {
      const path = join(dir, `${list.id}.txt`);
      const saved = readSaved(list, path);
      if (saved) held.set(list.id, saved);
      const at = held.get(list.id)?.at;
      if (at && Date.now() - at < maxAge) return !!saved;
      try {
        const fresh = await download(list);
        held.set(list.id, fresh);
        save(path, fresh.lines);
        return true;
      } catch (e) {
        console.warn(`[ipdb] IP list ${list.id}:`, e.message);
        return !!saved;
      }
    }),
  );
  if (!getServerSettings().ipListUpdates) {
    held.clear();
    return apply();
  }
  return results.some(Boolean) || before !== loaded ? apply() : 0;
}

export function refreshIpLists(dir) {
  running = running.catch(() => {}).then(() => refresh(dir));
  return running;
}
