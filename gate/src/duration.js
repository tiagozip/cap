const units = {
  ns: 1e-6,
  us: 1e-3,
  µs: 1e-3,
  ms: 1,
  s: 1e3,
  m: 6e4,
  h: 36e5,
  d: 864e5,
};

export const parseDuration = (value, fallback) => {
  if (value == null || value === "") return fallback;
  if (typeof value === "number") return value;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const parts = [...text.matchAll(/(\d+(?:\.\d+)?)(ns|us|µs|ms|s|m|h|d)/g)];
  if (!parts.length || parts.map((p) => p[0]).join("") !== text)
    throw new Error(`invalid duration "${value}"`);
  return parts.reduce(
    (total, [, n, unit]) => total + Number(n) * units[unit],
    0,
  );
};
