import { isLoggedIn, isSameOriginJson, json } from "../lib/auth.js";
import { getSettings, normalizeNumber } from "../lib/settings.js";
import { getAllChats } from "../lib/memory.js";
import { answerOwner } from "../lib/ai.js";

export const maxDuration = 60;

// POST { question, days }: ask about everyone's chats from the admin page.
export async function POST(request) {
  if (!isLoggedIn(request)) return json({ error: "Not logged in" }, 401);
  if (!isSameOriginJson(request)) return json({ error: "Bad request" }, 400);
  const body = await request.json().catch(() => ({}));
  const s = await getSettings();

  const days = Math.min(Math.max(Number(body.days) || 1, 1), 30);
  const question = String(body.question || "").trim().slice(0, 500) || `Give me a summary of who messaged and what they said in the last ${days === 1 ? "24 hours" : `${days} days`}.`;

  const chats = await getAllChats({
    sinceMs: Date.now() - days * 24 * 60 * 60 * 1000,
    exclude: s.ownerNumber ? [normalizeNumber(s.ownerNumber)] : [],
  });
  for (const c of chats) c.isFamily = s.contactMap.has(c.number);
  if (!chats.length) return json({ ok: true, answer: "No one has messaged the bot in this time." });

  try {
    const answer = await answerOwner(s, { question, chats });
    return json({ ok: true, answer: answer || "(no answer)", people: chats.length });
  } catch (err) {
    return json({ ok: false, error: err.message });
  }
}
