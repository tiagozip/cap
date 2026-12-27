import { SvelteMap } from "svelte/reactivity";
import { rememberPeople } from "../../../lib/account-labels.svelte.js";
import { api, qs } from "../../../lib/api.js";
import { fetchRules, loadCatalog } from "../../../lib/catalog.svelte.js";
import { app } from "../../../lib/state.svelte.js";
import { accountsOn } from "../../keyTabs.js";
import { answersEra } from "../answers.js";

const FRESH = 60_000;
const MAX = 150;
const PEOPLE = new Set(["user", "device", "ip", "network"]);
const asked = new Map();
const found = new SvelteMap();

export const keyOf = (spec) => spec.siteKey ?? app.key?.siteKey;

const pathsOf = (spec) => {
  const sk = keyOf(spec);
  if (!sk || spec.full || (PEOPLE.has(spec.kind) && !accountsOn(sk))) return [];
  const id = encodeURIComponent(spec.value);
  const month = qs({ range: "30d", limit: 1 });
  return {
    user: [`/keys/${sk}/users/${id}${month}`],
    device: [`/keys/${sk}/devices/${id}${month}`],
    ip: [`/keys/${sk}/ips/${id}${month}`],
    network: [
      `/keys/${sk}/accounts/network${qs({ asn: spec.value, range: "30d" })}`,
    ],
    rule: [
      `/keys/${sk}/rules`,
      `/lists?project=${sk}`,
      `/keys/${sk}/rules/stats?range=7d`,
    ],
    list: [`/keys/${sk}/lists`],
    bot: [`/keys/${sk}/bots?range=7d`],
    agent: [`/keys/${sk}/analytics/checks?range=7d`],
  }[spec.kind];
};

const fetchOnce = (path) => {
  const last = asked.get(path);
  if (last && last.era === answersEra() && performance.now() - last.at < FRESH)
    return last.answer;
  const [, sk, stats] = path.match(/^\/keys\/([^/]+)\/rules(\/stats)?/) ?? [];
  const answer = (sk && !stats ? fetchRules(sk) : api("GET", path)).then(
    (data) => {
      const good = data && !data.error;
      if (good || !found.get(path)?.data)
        found.set(path, {
          data: good ? data : null,
          missing: / not found$/.test(data?.error ?? ""),
        });
      if (good && data.account && data.totals) rememberPeople([data]);
      if (found.size > MAX) {
        const oldest = found.keys().next().value;
        found.delete(oldest);
        asked.delete(oldest);
      }
    },
  );
  asked.set(path, { at: performance.now(), era: answersEra(), answer });
  return answer;
};

export const load = (spec) => {
  if (!spec) return Promise.resolve();
  if (spec.kind === "rule") loadCatalog();
  return Promise.all(pathsOf(spec).map(fetchOnce));
};

export const answersFor = (spec) => pathsOf(spec).map((p) => found.get(p));

const is = (x, { value, named }) => (named ? x.name : x.id) === value;

const itemOf = (spec, [first]) =>
  ({
    rule: () => first?.data?.find((r) => is(r, spec)),
    list: () => first?.data?.lists.find((l) => is(l, spec)),
    bot: () => first?.data?.bots.find((b) => b.id === spec.value),
    agent: () => first?.data?.agents?.[spec.value],
  })[spec.kind]?.();

export const itemFor = (spec) => itemOf(spec, answersFor(spec));

export const ready = async (spec) => {
  const paths = pathsOf(spec);
  if (PEOPLE.has(spec.kind)) {
    if (!paths.length)
      return !!spec.full || (spec.kind === "ip" && !!spec.known?.asn);
    const loading = load(spec);
    if (spec.kind !== "network") return true;
    await loading;
    return !!answersFor(spec)[0]?.data?.totals.events;
  }
  if (!itemFor(spec)) {
    if (spec.kind === "rule") {
      load(spec);
      await Promise.all([loadCatalog(), ...paths.slice(0, 2).map(fetchOnce)]);
    } else await load(spec);
  } else load(spec);
  return !!itemFor(spec);
};
