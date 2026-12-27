const clock = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
}).resolvedOptions().hourCycle;

export const locale =
  globalThis.navigator?.languages?.find((tag) => /^en(-|$)/i.test(tag)) ??
  `en-u-hc-${clock}`;

export const nf = new Intl.NumberFormat(locale);
