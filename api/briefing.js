import { digitsOnly, getSettings } from "../lib/settings.js";
import { sendText } from "../lib/whatsapp.js";
import { isFromQStash } from "../lib/qstash.js";
import { addOwnerMessage, getAllChats, lastInbound, WINDOW_MS } from "../lib/memory.js";
import { answerOwner } from "../lib/ai.js";

export const maxDuration = 60;

// QStash calls this every day at 10:00 AM India time. Sends the owner (only) a morning summary.
export async function POST(request) {
  const raw = await request.text();
  if (!(await isFromQStash(request, raw))) return new Response("Forbidden", { status: 403 });

  const s = await getSettings();
  const owner = digitsOnly(s.ownerNumber);
  if (s.mode === "off" || s.dailyBriefing === false || owner.length < 11) {
    console.log("Daily briefing: skipped (bot off, briefing off, or no owner number)");
    return new Response("Skipped", { status: 200 });
  }
  // WhatsApp only allows the bot to message you within 24 hours of your last message to it.
  if (Date.now() - (await lastInbound(owner)) > WINDOW_MS) {
    console.log("Daily briefing: skipped, you haven't messaged the bot in the last 24 hours");
    return new Response("Window closed", { status: 200 });
  }

  const chats = await getAllChats({ sinceMs: Date.now() - 24 * 60 * 60 * 1000, exclude: [owner] });
  for (const c of chats) c.isFamily = s.contactMap.has(c.number);

  const text = chats.length
    ? await answerOwner(s, {
        question:
          "Good morning! Give me my daily briefing: a short summary of who messaged in the last 24 hours and what they said or wanted. Start with a one-line good morning, then one line per person, ⚠️ for anything that needs me.",
        chats,
      })
    : "Good morning ☀️ Last 24 hours-il aarum message cheythilla.";

  if (text) {
    await sendText(s, owner, text);
    await addOwnerMessage("assistant", text);
  }
  console.log(`Daily briefing sent (${chats.length} chat(s))`);
  return new Response("Sent", { status: 200 });
}
