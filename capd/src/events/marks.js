import { BOT_MARKS } from "../policy/bots.js";
import { partsOf } from "../policy/split-signals.js";

export const hasMark = (d, mark) =>
  `(${partsOf(mark)
    .map((id) => d.flagHas(`'${id}'`))
    .join(" OR ")})`;

export const marksOf = (d) =>
  `(${BOT_MARKS.map((mark, i) => `CASE WHEN ${hasMark(d, mark)} THEN ${2 ** i} ELSE 0 END`).join(" + ")})`;
