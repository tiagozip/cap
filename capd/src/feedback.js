import { db } from "#db";
import { runtime } from "#platform";
import pkg from "../package.json";
import { installId } from "./update-check.js";

const HOURLY = 30;

export async function sendFeedback({ message, about }, client) {
  const sent = Number(await db.send("INCR", ["feedback:hour"]));
  if (sent === 1) await db.send("EXPIRE", ["feedback:hour", "3600"]);
  if (sent > HOURLY) return "limited";
  try {
    const r = await fetch(
      process.env.CAP_FEEDBACK_URL || "https://updates.trycap.dev/v1/feedback",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: await installId(),
          version: pkg.version,
          runtime,
          client: String(client ?? "").slice(0, 120) || null,
          about: String(about ?? "").slice(0, 200) || null,
          message: String(message).slice(0, 4000),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    return r.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
