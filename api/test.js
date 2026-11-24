import Anthropic from "@anthropic-ai/sdk";
import { isLoggedIn, isSameOriginJson, json } from "../lib/auth.js";
import { getSettings } from "../lib/settings.js";
import { generateReply } from "../lib/ai.js";

export const maxDuration = 60;

// POST { message, contactName, check }: preview the bot's reply, or check the WhatsApp token.
export async function POST(request) {
  if (!isLoggedIn(request)) return json({ error: "Not logged in" }, 401);
  if (!isSameOriginJson(request)) return json({ error: "Bad request" }, 400);
  const body = await request.json().catch(() => ({}));
  const s = await getSettings();

  if (body.check === "whatsapp") {
    if (!s.whatsappToken || !s.phoneNumberId) return json({ ok: false, error: "WhatsApp token or Phone number ID missing" });
    const res = await fetch(
      `https://graph.facebook.com/${s.graphVersion}/${encodeURIComponent(s.phoneNumberId)}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${s.whatsappToken}` } },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return json({ ok: false, error: data?.error?.message || `Meta said ${res.status}` });
    return json({ ok: true, info: `${data.verified_name || "Number"} ${data.display_phone_number || ""}`.trim() });
  }

  const message = String(body.message || "").slice(0, 1000);
  if (!message) return json({ ok: false, error: "Type a message to test" });
  try {
    const isFamily = body.contactName !== "__stranger__";
    const reply = await generateReply(s, {
      history: [],
      newMessage: message,
      contactName: isFamily ? body.contactName || null : null,
      isFamily,
    });
    return json({ ok: true, reply: reply || "(no reply)" });
  } catch (err) {
    const msg = err instanceof Anthropic.AuthenticationError ? "Claude API key is wrong" : err.message;
    return json({ ok: false, error: msg });
  }
}
