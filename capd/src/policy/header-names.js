export const headerNames = (names) =>
  (Array.isArray(names) ? names : [])
    .map((name) => String(name).trim())
    .filter((name) => /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name));
