import { Client, Receiver } from "@upstash/qstash";
import { redis } from "./redis.js";

// Upstash QStash calls our endpoints at an exact time (reminders, 10 AM briefing).
// Added from Vercel → Storage → Upstash QStash, which sets these environment variables.
export const hasQStash = Boolean(process.env.QSTASH_TOKEN);

function client() {
  return new Client({
    token: process.env.QSTASH_TOKEN,
    ...(process.env.QSTASH_URL ? { baseUrl: process.env.QSTASH_URL } : {}),
  });
}

// Public address of this bot (production domain), so QStash can call it.
export function baseUrl(request) {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (prod) return `https://${prod}`;
  return `https://${request.headers.get("host")}`;
}

// Ask QStash to POST `body` to `url` at time `atMs`.
export async function scheduleAt(url, body, atMs) {
  const res = await client().publishJSON({ url, body, notBefore: Math.floor(atMs / 1000) });
  return res?.messageId;
}

// Only QStash (with our signing keys) can trigger reminders and briefings.
export async function isFromQStash(request, rawBody) {
  const signature = request.headers.get("upstash-signature");
  if (!signature || !process.env.QSTASH_CURRENT_SIGNING_KEY) return false;
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY,
  });
  try {
    return await receiver.verify({ signature, body: rawBody });
  } catch {
    return false;
  }
}

// Keeps one QStash cron schedule (stored under a Redis key) matching `enabled`. Cheap to call often.
async function syncSchedule(key, destination, cron, enabled) {
  if (!hasQStash) return "QStash not set up";
  const saved = await redis.get(key);
  const current = typeof saved === "string" ? JSON.parse(saved) : saved;

  if (enabled && current?.destination === destination && current?.cron === cron) return "ok";
  if (current?.id) {
    await client().schedules.delete(current.id).catch(() => {});
    await redis.del(key);
  }
  if (!enabled) return "off";
  const res = await client().schedules.create({ destination, cron });
  await redis.set(key, JSON.stringify({ id: res.scheduleId, destination, cron }));
  return "created";
}

// Daily briefing every day at 10:00 AM India time (04:30 UTC; India has no daylight saving).
export function syncDailyBriefing(base, enabled) {
  return syncSchedule("briefing-schedule", `${base}/api/briefing`, "30 4 * * *", enabled);
}

// Good morning / good night: checked every half hour; /api/greet sends to whoever's time it is.
export function syncGreetings(base, enabled) {
  return syncSchedule("greetings-schedule", `${base}/api/greet`, "0,30 * * * *", enabled);
}
