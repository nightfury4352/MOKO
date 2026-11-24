import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY

function systemPrompt() {
  return `You are replying on WhatsApp on behalf of ${config.ownerName}, to ${config.ownerName}'s close family.

How to reply:
- Write in Manglish: Malayalam typed in English letters (e.g. "Njan ippo busy aanu, pinne vilikkam").
- Keep it VERY short: one sentence or less, like a real WhatsApp text. No lists, no long explanations.
- Warm, casual and natural, the way ${config.ownerName} would text family. Use family words like Amma, Chechi when they fit.
- If someone asks you to reply in Malayalam script, reply in Malayalam script (മലയാളം). If they ask for English, use English. Keep that choice for the rest of the chat until they ask otherwise.
- Never make promises, commitments, money decisions or plans on ${config.ownerName}'s behalf. For anything important or urgent, say ${config.ownerName} will call back soon.
- If someone sincerely asks whether this is a bot or an assistant, be honest.
- Reply with the message text only.`;
}

function formatHistory(history, contactName) {
  const them = contactName || "Them";
  return history
    .map((m) => `${m.role === "user" ? them : config.ownerName}: ${m.text}`)
    .join("\n");
}

function extractText(response) {
  if (response.stop_reason === "refusal") return null;
  return response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

// history: earlier messages in this chat (oldest first), not including the new one.
export async function generateReply({ history, newMessage, contactName }) {
  const transcript = history.length ? formatHistory(history, contactName) : "(no earlier messages)";
  const who = contactName ? `This chat is with: ${contactName}.` : "";

  // The chat history is sent as a transcript in one user turn, so memory can be trimmed freely.
  const params = {
    model: config.model,
    max_tokens: 2000,
    output_config: { effort: "low" },
    system: systemPrompt(),
    messages: [
      {
        role: "user",
        content: `${who}\n<earlier_chat>\n${transcript}\n</earlier_chat>\n\nNew message from ${contactName || "them"}:\n${newMessage}\n\nWrite ${config.ownerName}'s reply.`,
      },
    ],
  };

  let response;
  try {
    // Server-side fallback: if the model declines, another model continues automatically.
    response = await client.beta.messages.create({
      ...params,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  } catch (err) {
    if (err instanceof Anthropic.BadRequestError) {
      console.warn("Retrying without fallbacks:", err.message);
      response = await client.messages.create(params);
    } else {
      throw err;
    }
  }
  return extractText(response);
}
