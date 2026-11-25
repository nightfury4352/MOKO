import { getSettings, modeAllows } from "../lib/settings.js";
import { sendText } from "../lib/whatsapp.js";
import { isFromQStash } from "../lib/qstash.js";
import { addMessage, getReminders, lastInbound, removeReminder, WINDOW_MS } from "../lib/memory.js";

export const maxDuration = 30;

// QStash calls this at the reminder time with { number, id }. Nobody else can (signature check).
export async function POST(request) {
  const raw = await request.text();
  if (!(await isFromQStash(request, raw))) return new Response("Forbidden", { status: 403 });

  let number, id;
  try {
    ({ number, id } = JSON.parse(raw));
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  number = String(number || "").replace(/\D/g, "");
  if (!number || !id) return new Response("Missing fields", { status: 400 });

  // Only send reminders that are still saved (cancelled ones are gone).
  const reminder = (await getReminders(number)).find((r) => r.id === id);
  if (!reminder) return new Response("Already sent or cancelled", { status: 200 });
  await removeReminder(number, id);

  const s = await getSettings();
  if (!modeAllows(s, number)) {
    console.log(`Reminder ${id}: skipped, current mode (${s.mode}) doesn't allow ...${number.slice(-4)}`);
    return new Response("Skipped by mode", { status: 200 });
  }
  if (Date.now() - (await lastInbound(number)) > WINDOW_MS) {
    console.log(`Reminder ${id}: skipped, 24-hour WhatsApp window closed for ...${number.slice(-4)}`);
    return new Response("Window closed", { status: 200 });
  }

  const text = `⏰ ${reminder.text}`;
  await sendText(s, number, text);
  await addMessage(number, "assistant", text);
  console.log(`Reminder ${id} sent to ...${number.slice(-4)}`);
  return new Response("Sent", { status: 200 });
}
