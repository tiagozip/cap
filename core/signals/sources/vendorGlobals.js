const NAMES = [
  "__crWeb",
  "__firefox__",
  "__gCrWeb",
  "chrome",
  "opr",
  "safari",
  "webkit",
  "yandex",
];

export default () =>
  NAMES.filter(
    (name) => window[name] !== null && typeof window[name] === "object",
  );
