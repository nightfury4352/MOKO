import crypto from "node:crypto";

async function callGraph(s, body) {
  const res = await fetch(`https://graph.facebook.com/${s.graphVersion}/${s.phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${s.whatsappToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  if (!res.ok) {
    console.error("WhatsApp API error", res.status, await res.text());
  }
  return res.ok;
}

// WhatsApp allows 4096 characters per message, so long texts (like summaries) go out in parts.
export async function sendText(s, to, text) {
  const parts = [];
  let rest = String(text);
  while (rest.length > 4000) {
    let cut = rest.lastIndexOf("\n", 4000);
    if (cut < 2000) cut = 4000;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  parts.push(rest);
  let ok = true;
  for (const body of parts) ok = (await callGraph(s, { to, type: "text", text: { body } })) && ok;
  return ok;
}

// Puts an emoji reaction on one of their messages (like long-pressing a message in WhatsApp).
export function sendReaction(s, to, messageId, emoji) {
  return callGraph(s, { recipient_type: "individual", to, type: "reaction", reaction: { message_id: messageId, emoji } });
}

// Shows blue ticks plus a "typing…" bubble while Claude thinks.
export function markReadAndTyping(s, messageId) {
  return callGraph(s, {
    status: "read",
    message_id: messageId,
    typing_indicator: { type: "text" },
  });
}

// Checks the X-Hub-Signature-256 header so only Meta can trigger the bot.
export function isValidSignature(appSecret, rawBody, signatureHeader) {
  if (!appSecret) return true; // check skipped when no App Secret is configured
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const given = signatureHeader.slice("sha256=".length);
  return (
    expected.length === given.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given))
  );
}
