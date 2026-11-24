import crypto from "node:crypto";
import { config } from "./config.js";

const graphUrl = (path) => `https://graph.facebook.com/${config.graphVersion}/${path}`;

async function callGraph(body) {
  const res = await fetch(graphUrl(`${config.phoneNumberId}/messages`), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.whatsappToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  if (!res.ok) {
    console.error("WhatsApp API error", res.status, await res.text());
  }
  return res.ok;
}

export function sendText(to, text) {
  return callGraph({ to, type: "text", text: { body: text } });
}

// Shows blue ticks plus a "typing…" bubble while Claude thinks.
export function markReadAndTyping(messageId) {
  return callGraph({
    status: "read",
    message_id: messageId,
    typing_indicator: { type: "text" },
  });
}

// Checks the X-Hub-Signature-256 header so only Meta can trigger the bot.
export function isValidSignature(rawBody, signatureHeader) {
  if (!config.appSecret) return true; // signature check skipped when no secret is configured
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", config.appSecret).update(rawBody).digest("hex");
  const given = signatureHeader.slice("sha256=".length);
  return (
    expected.length === given.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given))
  );
}
