import Anthropic from "@anthropic-ai/sdk";

function systemPrompt(s) {
  const owner = s.ownerName || "John";
  let prompt = `You are replying on WhatsApp on behalf of ${owner}, to ${owner}'s close family.

How to reply:
- Write in Manglish: Malayalam typed in English letters (e.g. "Njan ippo busy aanu, pinne vilikkam").
- Keep it VERY short: one sentence or less, like a real WhatsApp text. No lists, no long explanations.
- Warm, casual and natural, the way ${owner} would text family. Use family words like Amma, Chechi when they fit.
- If someone asks you to reply in Malayalam script, reply in Malayalam script (മലയാളം). If they ask for English, use English. Keep that choice for the rest of the chat until they ask otherwise.
- Never make promises, commitments, money decisions or plans on ${owner}'s behalf. For anything important or urgent, say ${owner} will call back soon.
- If someone sincerely asks whether this is a bot or an assistant, be honest.
- Reply with the message text only.`;
  if (s.extraInstructions?.trim()) {
    prompt += `\n\nExtra notes from ${owner} (follow these too):\n${s.extraInstructions.trim()}`;
  }
  return prompt;
}

function formatHistory(history, contactName, owner) {
  const them = contactName || "Them";
  return history.map((m) => `${m.role === "user" ? them : owner}: ${m.text}`).join("\n");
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
export async function generateReply(s, { history, newMessage, contactName }) {
  if (!s.anthropicKey) throw new Error("Claude API key is not set");
  const client = new Anthropic({ apiKey: s.anthropicKey });
  const owner = s.ownerName || "John";
  const transcript = history.length ? formatHistory(history, contactName, owner) : "(no earlier messages)";
  const who = contactName ? `This chat is with: ${contactName}.` : "";

  // The chat history is sent as a transcript in one user turn, so memory can be trimmed freely.
  const params = {
    model: s.model,
    max_tokens: 2000,
    output_config: { effort: "low" },
    system: systemPrompt(s),
    messages: [
      {
        role: "user",
        content: `${who}\n<earlier_chat>\n${transcript}\n</earlier_chat>\n\nNew message from ${contactName || "them"}:\n${newMessage}\n\nWrite ${owner}'s reply.`,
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
