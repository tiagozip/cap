export const UNITS = [
  ["minutes", 60],
  ["hours", 3600],
  ["days", 86_400],
];

export const LONGEST = 315_360_000;

export const splitDuration = (seconds, units = UNITS) => {
  const [unit, size] =
    [...units].reverse().find(([, n]) => seconds % n === 0) ?? units[0];
  return { unit, count: seconds / size };
};

export const durationText = (seconds) => {
  const { unit, count } = splitDuration(Number(seconds));
  const n = Math.round(count);
  return `${n} ${n === 1 ? unit.slice(0, -1) : unit}`;
};

export const unitsFrom = (seconds) => UNITS.filter(([, n]) => n >= seconds);

export const windowSeconds = (id) => {
  const [, count, unit] = /^(\d+)([hd])$/.exec(id) ?? [];
  return Number(count) * (unit === "d" ? 86_400 : 3600);
};

export const windowId = (seconds) =>
  Number(seconds) === 86_400 || seconds % 86_400
    ? `${seconds / 3600}h`
    : `${seconds / 86_400}d`;
