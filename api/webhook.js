import { waitUntil } from "@vercel/functions";
import { digitsOnly, getSettings, STRANGER_DAILY_LIMIT } from "../lib/settings.js";
import { baseUrl, hasQStash, scheduleAt } from "../lib/qstash.js";
import { isValidSignature, markReadAndTyping, sendReaction, sendText } from "../lib/whatsapp.js";
import {
  addFact,
  clearFacts,
  getFacts,
  removeFact,
  addMessage,
  addOwnerMessage,
  clearHistory,
  clearOwnerHistory,
  getAllChats,
  getHistory,
  getOwnerHistory,
  markSeen,
  markInbound,
  overDailyLimit,
  getReminders,
  addReminder,
  removeReminder,
  MAX_REMINDERS,
  saveName,
} from "../lib/memory.js";
import { answerOwner, generateReply } from "../lib/ai.js";

export const maxDuration = 60;

// Meta calls GET once when you set the webhook URL, to check the verify token.
export async function GET(request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (!mode) return new Response("MyBOT webhook is running.", { status: 200 });

  const s = await getSettings();
  if (mode === "subscribe" && s.verifyToken && token === s.verifyToken) {
    return new Response(challenge, { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// Meta calls POST for every incoming message. Reply 200 at once, then do the work in the background.
export async function POST(request) {
  const raw = await request.text();
  const s = await getSettings();
  if (!isValidSignature(s.appSecret, raw, request.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const base = baseUrl(request);
  waitUntil(handlePayload(s, payload, base).catch((err) => console.error("Handler error", err)));
  return new Response("OK", { status: 200 });
}

async function handlePayload(s, payload, base) {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const profiles = new Map(
        (change.value?.contacts ?? []).map((c) => [digitsOnly(c.wa_id), c.profile?.name || null]),
      );
      for (const message of change.value?.messages ?? []) {
        await handleMessage(s, message, profiles, base);
      }
    }
  }
}

async function handleMessage(s, message, profiles, base) {
  // Exact number from WhatsApp (country code included). Each number has its own separate memory.
  const from = digitsOnly(message.from);
  if (from.length < 8) return;
  const ownerNumber = digitsOnly(s.ownerNumber);
  const ownerSet = ownerNumber.length >= 11;
  // Strict: only an exact, full match with your number unlocks other people's chats.
  const isOwner = ownerSet && from === ownerNumber;
  console.log(
    `Message from ...${from.slice(-4)}: ${isOwner ? "OWNER (summary mode)" : s.contactMap.has(from) ? "family" : "not family"}` +
      (ownerSet ? `, owner number ends ...${ownerNumber.slice(-4)}` : ", owner number NOT set"),
  );

  // Remember when they last wrote: WhatsApp lets the bot message them for 24 hours after that
  // (needed for reminders and your morning briefing).
  await markInbound(from);

  // Mode "off": nobody gets any reply, not even you.
  if (s.mode === "off") {
    console.log("Mode OFF: not replying");
    return;
  }

  // Messages from your own number are questions for the assistant ("summary", "what did Amma say?").
  if (isOwner) {
    if (await markSeen(message.id)) await handleOwner(s, message, base);
    return;
  }

  // Mode "me": only you get replies.
  if (s.mode === "me") {
    console.log(`Mode ONLY ME: ignoring ...${from.slice(-4)}`);
    return;
  }

  const isFamily = s.contactMap.has(from);

  // Mode "family": you + family only.
  if (!isFamily && s.mode === "family") {
    console.log(`Mode FAMILY: ignoring non-family number ending ${from.slice(-4)}`);
    return;
  }
  if (!(await markSeen(message.id))) return; // duplicate delivery

  // Protects your Claude credits: strangers get a limited number of replies per day.
  if (!isFamily && (await overDailyLimit(from, STRANGER_DAILY_LIMIT))) {
    console.log(`Daily limit reached for number ending ${from.slice(-4)}`);
    return;
  }

  // Family: the name you saved. Others: their WhatsApp profile name, if any.
  const contactName = isFamily ? s.contactMap.get(from) : profiles.get(from) || null;
  await saveName(from, contactName);

  if (message.type !== "text") {
    // Logged so it shows up in summaries.
    await addMessage(from, "user", `[sent a ${message.type}]`);
    await sendText(s, from, "Text aayi ayakku, ippo ithu nokkan pattilla 🙂");
    return;
  }

  const text = message.text?.body?.trim() ?? "";
  if (!text) return;

  // Lets them wipe this chat's memory.
  if (text.toLowerCase() === "/reset") {
    await Promise.all([clearHistory(from), clearFacts(from)]);
    await sendText(s, from, "Okay, ellam marannu 👍");
    return;
  }

  await markReadAndTyping(s, message.id).catch(() => {});

  const [history, facts, reminders] = await Promise.all([getHistory(from), getFacts(from), getReminders(from)]);
  // This person's own long-term memory. `from` is fixed here, so the tools can only ever
  // read or change the sender's memory, never anyone else's.
  const memory = {
    facts,
    remember: (fact) => addFact(from, fact),
    forget: (fact) => removeFact(from, fact),
    reminders,
    setReminder: (timeIso, text) => setReminder(from, base, timeIso, text),
    cancelReminder: async (id) => ((await removeReminder(from, id)) ? "Cancelled." : "No reminder with that id."),
    // Reacts only to the message that just came in, in this same chat.
    react: async (emoji) => {
      const e = String(emoji).trim();
      if (!e || e.length > 8 || /[\p{L}\p{N}]/u.test(e)) return "Failed: give exactly one emoji.";
      return (await sendReaction(s, from, message.id, e)) ? "Reacted." : "Failed to react.";
    },
  };
  const reply = await generateReply(s, { history, newMessage: text, contactName, isFamily, memory });

  await addMessage(from, "user", text);
  if (reply) {
    await sendText(s, from, reply);
    await addMessage(from, "assistant", reply);
  }
}

// Saves a reminder for this person and asks QStash to call /api/reminder at that time.
async function setReminder(number, base, timeIso, text) {
  if (!hasQStash) return "Failed: reminders are not set up yet.";
  const at = Date.parse(timeIso);
  if (!Number.isFinite(at)) return "Failed: could not read that time. Use ISO like 2026-11-26T07:00:00+05:30.";
  const now = Date.now();
  if (at < now + 60 * 1000) return "Failed: that time is already past or too soon.";
  // Must arrive while the 24-hour window from their message (just now) is still open.
  if (at > now + 23.9 * 60 * 60 * 1000) return "Failed: reminders can only be set within the next 24 hours.";
  if (!String(text || "").trim()) return "Failed: reminder text is empty.";
  if ((await getReminders(number)).length >= MAX_REMINDERS) return `Failed: already ${MAX_REMINDERS} reminders pending; cancel one first.`;

  const id = await addReminder(number, at, text);
  try {
    await scheduleAt(`${base}/api/reminder`, { number, id }, at);
  } catch (err) {
    await removeReminder(number, id);
    throw err;
  }
  console.log(`Reminder ${id} set for ...${number.slice(-4)} at ${new Date(at).toISOString()}`);
  return `Reminder set (id ${id}).`;
}

// You message the bot from your own number and ask about the chats.
async function handleOwner(s, message, base) {
  const owner = digitsOnly(s.ownerNumber);
  if (message.type !== "text") return;
  const text = message.text?.body?.trim() ?? "";
  if (!text) return;

  if (text.toLowerCase() === "/reset") {
    await clearOwnerHistory();
    await sendText(s, owner, "Okay, our chat is cleared 👍");
    return;
  }

  await markReadAndTyping(s, message.id).catch(() => {});

  const [chats, ownerHistory] = await Promise.all([
    getAllChats({ sinceMs: Date.now() - 7 * 24 * 60 * 60 * 1000, exclude: [owner] }),
    getOwnerHistory(),
  ]);
  for (const c of chats) c.isFamily = s.contactMap.has(c.number);
  console.log(`Owner message: ${chats.length} other chat(s) from the last 7 days available for briefing`);

  // The owner can set reminders for themselves too (bound to the owner's own number).
  const reminders = {
    reminders: await getReminders(owner),
    setReminder: (timeIso, rText) => setReminder(owner, base, timeIso, rText),
    cancelReminder: async (id) => ((await removeReminder(owner, id)) ? "Cancelled." : "No reminder with that id."),
  };
  const answer = await answerOwner(s, { question: text, chats, ownerHistory, reminders });
  await addOwnerMessage("user", text);
  if (answer) {
    await sendText(s, owner, answer);
    await addOwnerMessage("assistant", answer);
  }
}
