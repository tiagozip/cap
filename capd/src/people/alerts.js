import { db } from "#db";
import { mailReady, sendMail } from "../mail/index.js";
import { tokenId } from "../secret-hash.js";

const browsersKey = (id) => `person-browsers:${id}`;
const browserId = ({ browser, os, country }) =>
  tokenId(JSON.stringify([browser ?? "", os ?? "", country ?? ""]));

export async function rememberBrowsers(id) {
  const hashes = await db.smembers(`person-sessions:${id}`);
  const sessions = await Promise.all(
    hashes.map((hash) => db.get(`session:${hash}`)),
  );
  const seen = sessions.filter(Boolean).map((s) => browserId(JSON.parse(s)));
  await db.del(browsersKey(id));
  if (seen.length) await db.sadd(browsersKey(id), ...new Set(seen));
}

export async function mailNewBrowser(person, from) {
  try {
    const key = browsersKey(person.id);
    const id = browserId(from);
    if ((await db.smembers(key)).includes(id) || !(await mailReady())) return;
    const where = [from.city, from.country].filter(Boolean).join(", ");
    const device = [from.browser, from.os].filter(Boolean).join(" on ");
    await sendMail({
      to: person.email,
      subject: "New sign-in to your Cap account",
      lines: [
        `Someone signed in to your Cap account${device ? ` with ${device}` : ""}${where ? ` from ${where}` : ""}.`,
        ...(from.ip ? [`The IP address was ${from.ip}.`] : []),
      ],
      footer:
        "If this was you, you don't need to do anything. If it wasn't, sign that browser out in your account settings and change your password.",
    });
    await db.sadd(key, id);
  } catch (e) {
    console.warn("[cap] sending a new sign-in email:", e.message);
  }
}
