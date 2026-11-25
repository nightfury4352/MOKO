import { isLoggedIn, isSameOriginJson, json } from "../lib/auth.js";
import { getSettings, publicView, saveSettings } from "../lib/settings.js";
import { baseUrl, hasQStash, syncDailyBriefing, syncGreetings } from "../lib/qstash.js";

// Keeps the 10 AM schedule in QStash matching the setting. Never blocks the admin page.
async function briefingStatus(request, s) {
  try {
    const base = baseUrl(request);
    const wantsGreetings = s.contacts.some((c) => c.morning || c.night);
    await syncGreetings(base, wantsGreetings).catch((err) => console.error("Greetings schedule failed", err));
    return await syncDailyBriefing(base, s.dailyBriefing !== false);
  } catch (err) {
    console.error("Daily briefing schedule failed", err);
    return "error";
  }
}

export async function GET(request) {
  if (!isLoggedIn(request)) return json({ error: "Not logged in" }, 401);
  const s = await getSettings();
  const host = request.headers.get("host");
  return json({
    ...publicView(s),
    webhookUrl: `https://${host}/api/webhook`,
    hasQStash,
    briefingSchedule: await briefingStatus(request, s),
  });
}

export async function POST(request) {
  if (!isLoggedIn(request)) return json({ error: "Not logged in" }, 401);
  if (!isSameOriginJson(request)) return json({ error: "Bad request" }, 400);
  const patch = await request.json().catch(() => null);
  if (!patch || typeof patch !== "object") return json({ error: "Bad data" }, 400);
  await saveSettings(patch);
  const s = await getSettings();
  return json({ ...publicView(s), hasQStash, briefingSchedule: await briefingStatus(request, s) });
}
