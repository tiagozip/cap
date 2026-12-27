const MAX_BATCH = 1000;
const INTERVAL = 5000;

export const publicAddress = (endpoint) =>
  endpoint
    .replace(/^([a-z][a-z\d+.-]*:\/\/)?.*@/i, "$1")
    .replace(/[?#].*$/, "");

export const createReporter = ({ endpoint, secret, log, fetch: send }) => {
  const address = publicAddress(endpoint);
  const post = send ?? ((...args) => fetch(...args));
  let events = [];
  let counts = {};
  let timer = null;
  let last = Date.now();
  let failing = false;
  let hello = true;

  const flush = async () => {
    clearTimeout(timer);
    timer = null;
    last = Date.now();
    if (!hello && !events.length && !Object.keys(counts).length) return;
    const greeting = hello;
    hello = false;
    const body = JSON.stringify({ secret, events, counts });
    events = [];
    counts = {};
    try {
      const r = await post(`${endpoint}gate/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      if ([403, 404].includes(r.status))
        throw new Error(
          "capd didn't accept the site key and secret in CAP_ENDPOINT and CAP_SECRET",
        );
      if (!r.ok) throw new Error(`capd answered ${r.status}`);
      if (greeting) log("info", `connected to capd at ${address}`);
      else if (failing) log("info", "capd is taking gate events again");
      failing = false;
    } catch (e) {
      if (!failing)
        log(
          "warn",
          `couldn't send gate events to capd at ${address}: ${e.message.replaceAll(endpoint, address)}`,
        );
      failing = true;
    }
  };

  const schedule = (ms = INTERVAL) => {
    if (timer) return;
    timer = setTimeout(flush, ms);
    timer.unref?.();
  };

  const count = (action) => {
    counts[action] = (counts[action] ?? 0) + 1;
    schedule();
  };

  const record = (event, keep = event.action !== "allow") => {
    if (!keep || events.length >= MAX_BATCH) return count(event.action);
    events.push({ ts: Date.now(), ...event });
    schedule();
  };

  const due = () =>
    hello ||
    (events.length || Object.keys(counts).length
      ? Date.now() - last >= INTERVAL || events.length >= MAX_BATCH
      : false);

  schedule(0);

  return { record, flush, due };
};
