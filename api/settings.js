import { isLoggedIn, isSameOriginJson, json } from "../lib/auth.js";
import { getSettings, publicView, saveSettings } from "../lib/settings.js";

export async function GET(request) {
  if (!isLoggedIn(request)) return json({ error: "Not logged in" }, 401);
  const s = await getSettings();
  const host = request.headers.get("host");
  return json({ ...publicView(s), webhookUrl: `https://${host}/api/webhook` });
}

export async function POST(request) {
  if (!isLoggedIn(request)) return json({ error: "Not logged in" }, 401);
  if (!isSameOriginJson(request)) return json({ error: "Bad request" }, 400);
  const patch = await request.json().catch(() => null);
  if (!patch || typeof patch !== "object") return json({ error: "Bad data" }, 400);
  await saveSettings(patch);
  return json(publicView(await getSettings()));
}
