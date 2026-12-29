import { getQueries, getSettings, keepsEvents } from "../events/index.js";
import { botMarks, botName, namedBotId } from "./bots.js";

const DAY = 86_400_000;

export const HISTORY_DAYS = 90;

export const botOf = (event) => {
  const id =
    event.type === "redeem" ? namedBotId(event.flags, event.outcome) : null;
  return id && { id, name: botName(id), marks: botMarks(id) };
};

export async function firstSighting(event, bot) {
  if (!keepsEvents()) return null;
  const kept = getSettings().retentionDays;
  const days = kept > 0 ? Math.min(kept, HISTORY_DAYS) : HISTORY_DAYS;
  const { events } = await getQueries().list(
    {
      siteKey: event.site_key,
      from: event.ts - days * DAY,
      to: event.ts,
      filters: [{ field: "bot", value: bot.id }],
    },
    { limit: 1 },
  );
  return events.length
    ? null
    : {
        type: "cap.bot_new",
        site_key: event.site_key,
        bot,
        checked_days: days,
        event,
      };
}
