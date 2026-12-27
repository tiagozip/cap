const PARTS = {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
};

const clockOf = (zone) => {
  const format = new Intl.DateTimeFormat("en-US", { ...PARTS, timeZone: zone });
  const shift = (at) => {
    const whole = Math.floor(at / 1000) * 1000;
    const p = {};
    for (const { type, value } of format.formatToParts(whole))
      p[type] = Number(value);
    return (
      Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - whole
    );
  };
  const local = (date) => new Date(date.getTime() + shift(date.getTime()));
  return class extends Date {
    constructor(...given) {
      if (given.length < 2) {
        super(...given);
        return;
      }
      const wanted = Date.UTC(...given);
      const near = wanted - shift(wanted);
      super(wanted - shift(near));
    }
    getFullYear() {
      return local(this).getUTCFullYear();
    }
    getMonth() {
      return local(this).getUTCMonth();
    }
    getDate() {
      return local(this).getUTCDate();
    }
    getDay() {
      return local(this).getUTCDay();
    }
    getHours() {
      return local(this).getUTCHours();
    }
    getMinutes() {
      return local(this).getUTCMinutes();
    }
    getTimezoneOffset() {
      return -shift(this.getTime()) / 60_000;
    }
    toDateString() {
      return local(this).toUTCString().slice(0, 16);
    }
  };
};

const blank = () =>
  new Proxy(() => {}, {
    get: (_, name) => {
      if (name === Symbol.toPrimitive) return () => "";
      return name === "then" ? undefined : blank();
    },
    apply: () => blank(),
    construct: () => blank(),
  });

const nothing = () => {};

let guarding = false;
class Guarded extends Promise {
  constructor(run) {
    super(run);
    if (guarding) return;
    guarding = true;
    super.then(undefined, nothing);
    guarding = false;
  }
}

class Still {
  observe() {}
  unobserve() {}
  disconnect() {}
  close() {}
  takeRecords() {
    return [];
  }
}

const pixels = (value, unit) => Number(value) * (unit === "rem" ? 16 : 1);

const fits = (query, width) => {
  const least = /(?:min-width: ?|width >= ?)([\d.]+)(px|rem)/.exec(query);
  const most = /max-width: ?([\d.]+)(px|rem)/.exec(query);
  const under = /width < ?([\d.]+)(px|rem)/.exec(query);
  if (!least && !most && !under) return false;
  return (
    (!least || width >= pixels(least[1], least[2])) &&
    (!most || width <= pixels(most[1], most[2])) &&
    (!under || width < pixels(under[1], under[2]))
  );
};

export const browser = ({ zone, languages }) => {
  const stored = new Map();
  const answers = new Map();
  const size = { width: 1440 };
  const store = {
    getItem: (name) => stored.get(name) ?? null,
    setItem: nothing,
    removeItem: nothing,
  };
  const own = (Format) =>
    class extends Format {
      constructor(locales, options) {
        super(locales ?? languages, options);
      }
    };
  const LocalDate = clockOf(zone);
  const window = {
    localStorage: store,
    sessionStorage: store,
    location: Object.assign(new URL("http://localhost/"), { reload: nothing }),
    history: { state: null, replaceState: nothing, pushState: nothing },
    navigator: { languages, language: languages[0], userAgent: "" },
    Date: LocalDate,
    Intl: {
      DateTimeFormat: class extends Intl.DateTimeFormat {
        constructor(locales, options) {
          super(locales ?? languages, { timeZone: zone, ...options });
        }
      },
      NumberFormat: own(Intl.NumberFormat),
      RelativeTimeFormat: own(Intl.RelativeTimeFormat),
      DisplayNames: own(Intl.DisplayNames),
      ListFormat: own(Intl.ListFormat),
      PluralRules: own(Intl.PluralRules),
      Collator: own(Intl.Collator),
    },
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    addEventListener: nothing,
    removeEventListener: nothing,
    matchMedia: (query) => ({
      matches: fits(query, size.width),
      addEventListener: nothing,
      removeEventListener: nothing,
    }),
    fetch: (target) => {
      const { pathname, search } = new URL(target);
      const text = answers.get(`${pathname.slice(7)}${search}`);
      if (!text) return new Guarded(nothing);
      return Guarded.resolve({
        ok: true,
        status: 200,
        text: () => Guarded.resolve(text),
        json: () => Guarded.resolve(JSON.parse(text)),
      });
    },
    setTimeout: nothing,
    clearTimeout: nothing,
    setInterval: nothing,
    clearInterval: nothing,
    requestAnimationFrame: nothing,
    cancelAnimationFrame: nothing,
    queueMicrotask: nothing,
    WebSocket: Still,
    Image: Still,
    ResizeObserver: Still,
    MutationObserver: Still,
    IntersectionObserver: Still,
    document: {
      baseURI: "http://localhost/",
      cookie: "",
      hidden: true,
      documentElement: blank(),
      head: blank(),
      body: blank(),
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => blank(),
      addEventListener: nothing,
      removeEventListener: nothing,
    },
    Object,
    Array,
    Map,
    Set,
    Symbol,
    Promise: Guarded,
    Math,
    JSON,
    Number,
    String,
    URL,
    performance,
  };
  window.window = window;
  window.self = window;
  return { window, stored, size, answers };
};
