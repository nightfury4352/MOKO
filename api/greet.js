import { digitsOnly, getSettings, modeAllows } from "../lib/settings.js";
import { sendText } from "../lib/whatsapp.js";
import { isFromQStash } from "../lib/qstash.js";
import { redis } from "../lib/redis.js";
import { addMessage, getFacts, getHistory, lastInbound, WINDOW_MS } from "../lib/memory.js";
import { generateGreeting } from "../lib/ai.js";

export const maxDuration = 60;

// Current India time rounded to the nearest half hour, e.g. "07:00", "23:30".
function indiaSlot() {
  const mins = Math.round((Date.now() / 60000 + 330) / 30) * 30;
  const day = Math.floor(mins / 1440);
  const m = mins % 1440;
  const hhmm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { hhmm, day };
}

// QStash calls this every half hour. Sends good morning / good night to family whose time it is.
export async function POST(request) {
  const raw = await request.text();
  if (!(await isFromQStash(request, raw))) return new Response("Forbidden", { status: 403 });

  const s = await getSettings();
  if (s.mode === "off") return new Response("Bot is off", { status: 200 });

  const { hhmm, day } = indiaSlot();
  const due = [];
  for (const c of s.contacts) {
    if (c.morning === hhmm) due.push({ ...c, kind: "morning" });
    if (c.night === hhmm) due.push({ ...c, kind: "night" });
  }
  if (!due.length) return new Response(`Nothing at ${hhmm}`, { status: 200 });

  await Promise.all(
    due.map(async (c) => {
      const tag = `${c.kind} for ...${c.number.slice(-4)} at ${hhmm}`;
      try {
        if (!modeAllows(s, c.number)) return console.log(`Greeting ${tag}: skipped by mode (${s.mode})`);
        if (Date.now() - (await lastInbound(c.number)) > WINDOW_MS) {
          return console.log(`Greeting ${tag}: skipped, they haven't messaged in 24 hours (WhatsApp rule)`);
        }
        // Once per person per slot per day, even if QStash retries.
        const first = await redis.set(`greet:${day}:${hhmm}:${c.kind}:${c.number}`, 1, { nx: true, ex: 60 * 60 * 26 });
        if (first !== "OK") return;

        const [facts, history] = await Promise.all([getFacts(c.number), getHistory(c.number)]);
        const name = String(c.name || "").replace(/\(.*?\)/g, "").trim() || "dear";
        const toOwner = c.number === digitsOnly(s.ownerNumber);
        const text = await generateGreeting(s, { name, kind: c.kind, facts, history, toOwner });
        if (!text) return;
        await sendText(s, c.number, text);
        await addMessage(c.number, "assistant", text);
        console.log(`Greeting ${tag}: sent`);
      } catch (err) {
        console.error(`Greeting ${tag} failed`, err);
      }
    }),
  );
  return new Response(`Done ${hhmm}`, { status: 200 });
}
