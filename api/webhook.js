import { waitUntil } from "@vercel/functions";
import { config, normalizeNumber } from "../lib/config.js";
import { isValidSignature, markReadAndTyping, sendText } from "../lib/whatsapp.js";
import { addMessage, clearHistory, getHistory, markSeen } from "../lib/memory.js";
import { generateReply } from "../lib/ai.js";

export const maxDuration = 60;

// Meta calls GET once when you set the webhook URL, to check the verify token.
export function GET(request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === config.verifyToken) {
    return new Response(challenge, { status: 200 });
  }
  if (!mode) {
    return new Response("MyBOT webhook is running.", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// Meta calls POST for every incoming message. Reply 200 at once, then do the work in the background.
export async function POST(request) {
  const raw = await request.text();
  if (!isValidSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  waitUntil(handlePayload(payload).catch((err) => console.error("Handler error", err)));
  return new Response("OK", { status: 200 });
}

async function handlePayload(payload) {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      for (const message of value.messages ?? []) {
        await handleMessage(message);
      }
    }
  }
}

async function handleMessage(message) {
  const from = normalizeNumber(message.from);

  // Only family numbers get replies. Everyone else is ignored.
  if (!config.contacts.has(from)) {
    console.log(`Ignoring message from non-allowed number ending ${from.slice(-4)}`);
    return;
  }
  if (!(await markSeen(message.id))) return; // duplicate delivery

  const contactName = config.contacts.get(from);

  if (message.type !== "text") {
    await sendText(from, "Text aayi ayakku, ippo ithu nokkan pattilla 🙂");
    return;
  }

  const text = message.text?.body?.trim() ?? "";
  if (!text) return;

  // Lets you (or them) wipe this chat's memory.
  if (text.toLowerCase() === "/reset") {
    await clearHistory(from);
    await sendText(from, "Okay, ellam marannu 👍");
    return;
  }

  await markReadAndTyping(message.id).catch(() => {});

  const history = await getHistory(from);
  const reply = await generateReply({ history, newMessage: text, contactName });

  await addMessage(from, "user", text);
  if (reply) {
    await sendText(from, reply);
    await addMessage(from, "assistant", reply);
  }
}
