import { BOT_MARKS } from "../policy/bots.js";

export const marksOf = (d) =>
  `(${BOT_MARKS.map((mark, i) => `CASE WHEN ${d.flagHas(`'${mark}'`)} THEN ${2 ** i} ELSE 0 END`).join(" + ")})`;
